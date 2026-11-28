"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
const VALID_STATUSES = [
    "present",
    "absent",
    "leave",
    "half_day",
];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isValidStatus(value) {
    return (typeof value === "string" &&
        VALID_STATUSES.includes(value));
}
function isValidDate(value) {
    if (typeof value !== "string")
        return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
        return false;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day);
}
function isValidTimestamp(value) {
    return (value === null ||
        (typeof value === "string" &&
            value.trim() !== "" &&
            !Number.isNaN(Date.parse(value))));
}
function isValidUUID(value) {
    return (typeof value === "string" &&
        UUID_REGEX.test(value));
}
// All attendance routes require authentication.
router.use(authMiddleware_1.authenticateToken);
// Helper: notify all active admin accounts.
async function notifyAdmins(client, employeeId, title, message, notificationType) {
    await client.query(`
      INSERT INTO public.notifications (
        user_id,
        title,
        message,
        notification_type
      )
      SELECT
        id,
        $1,
        $2,
        $3
      FROM public.app_users
      WHERE role = 'admin'
        AND is_active = TRUE
    `, [title, message, notificationType]);
}
// Helper: notify an employee when their attendance is marked absent.
async function notifyEmployeeAbsent(client, employeeId, attendanceDate) {
    await client.query(`
      INSERT INTO public.notifications (
        user_id,
        title,
        message,
        notification_type
      )
      SELECT
        id,
        'Attendance Marked Absent',
        $1,
        'attendance_absent'
      FROM public.app_users
      WHERE employee_id = $2
        AND role = 'employee'
        AND is_active = TRUE
    `, [
        `Your attendance has been marked absent for ${attendanceDate}. Please contact your admin if you believe this is incorrect.`,
        employeeId,
    ]);
}
// Normalize completed days on read; this also catches missed check-outs after midnight.
// Only existing attendance rows are normalized here. A scheduled daily reconciliation
// should create absent rows for employees who never checked in.
async function reconcileIncompleteAttendance() {
    // Generate absent records for missed working days within the last 45 days.
    // Do not create absences before the employee's joining date, on Sundays,
    // or on registered company holidays.
    await db_1.pool.query(`INSERT INTO public.attendance(employee_id, attendance_date, status)
    SELECT e.id, days.day::date, 'absent'
    FROM public.employees e
    CROSS JOIN generate_series(
      (NOW() AT TIME ZONE 'Asia/Kolkata')::date - 45,
      (NOW() AT TIME ZONE 'Asia/Kolkata')::date - 1,
      INTERVAL '1 day'
    ) AS days(day)
    WHERE e.employment_status = 'active'
      AND days.day::date >= e.date_of_joining::date
      AND EXTRACT(DOW FROM days.day) <> 0
      AND NOT EXISTS (SELECT 1 FROM public.company_holidays h WHERE h.holiday_date = days.day::date)
    ON CONFLICT(employee_id, attendance_date) DO NOTHING`);
    await db_1.pool.query(`UPDATE public.attendance
    SET status = 'absent', updated_at = NOW()
    WHERE attendance_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date
      AND status = 'present'
      AND (check_in IS NULL OR check_out IS NULL)
      AND NOT EXISTS (
        SELECT 1 FROM public.attendance_regularizations r
        WHERE r.employee_id = attendance.employee_id
          AND r.attendance_date = attendance.attendance_date
          AND r.status = 'approved'
      )`);
}
// Regularization requests: employees can correct missed attendance within 10 days.
router.get('/regularizations', async (req, res) => {
    try {
        const employeeFilter = req.user?.role === 'employee' ? 'WHERE r.employee_id = $1' : '';
        const result = await db_1.pool.query(`SELECT r.id, r.employee_id,
      TO_CHAR(r.attendance_date, 'YYYY-MM-DD') AS attendance_date,
      r.reason, r.status, r.review_comment, r.created_at, r.reviewed_at,
      e.first_name, e.last_name, e.employee_code
      FROM public.attendance_regularizations r
      JOIN public.employees e ON e.id = r.employee_id
      ${employeeFilter} ORDER BY r.created_at DESC`, req.user?.role === 'employee' ? [req.user.employeeId] : []);
        return res.json({ success: true, requests: result.rows });
    }
    catch (error) {
        console.error('Regularization list failed', error);
        return res.status(500).json({ success: false, message: 'Unable to load regularizations. Run the database migration first.' });
    }
});
router.post('/regularizations', (0, authMiddleware_1.requireRole)('employee'), async (req, res) => {
    const { attendance_date, reason } = req.body;
    if (!isValidDate(attendance_date) || typeof reason !== 'string' || reason.trim().length < 5 || reason.length > 1000) {
        return res.status(400).json({ success: false, message: 'Enter a valid date and a reason of 5–1000 characters.' });
    }
    if (!isValidUUID(req.user?.employeeId))
        return res.status(403).json({ success: false, message: 'Employee account is not linked.' });
    const client = await db_1.pool.connect();
    try {
        await client.query('BEGIN');
        const window = await client.query(`SELECT ($1::date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date
      AND $1::date >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - 10) AS eligible`, [attendance_date]);
        if (!window.rows[0].eligible) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, message: 'Regularization is available for the previous 10 calendar days only.' });
        }
        const existing = await client.query(`SELECT status FROM public.attendance WHERE employee_id=$1 AND attendance_date=$2::date FOR UPDATE`, [req.user.employeeId, attendance_date]);
        if (existing.rows[0] && ['leave', 'half_day'].includes(existing.rows[0].status)) {
            await client.query('ROLLBACK');
            return res.status(409).json({ success: false, message: 'This day is already recorded as leave or half day.' });
        }
        if (existing.rows[0]?.status === 'present') {
            const complete = await client.query(`SELECT check_in IS NOT NULL AND check_out IS NOT NULL AS complete FROM public.attendance WHERE employee_id=$1 AND attendance_date=$2::date`, [req.user.employeeId, attendance_date]);
            if (complete.rows[0].complete) {
                await client.query('ROLLBACK');
                return res.status(409).json({ success: false, message: 'This day is already present with complete check-in and check-out.' });
            }
        }
        const result = await client.query(`INSERT INTO public.attendance_regularizations (employee_id, attendance_date, reason)
      VALUES ($1,$2::date,$3) RETURNING id`, [req.user.employeeId, attendance_date, reason.trim()]);
        await notifyAdmins(client, req.user.employeeId, 'Attendance Regularization', `An employee requested regularization for ${attendance_date}.`, 'attendance_regularization');
        await client.query('COMMIT');
        return res.status(201).json({ success: true, message: 'Regularization request submitted.', id: result.rows[0].id });
    }
    catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23505')
            return res.status(409).json({ success: false, message: 'A request already exists for this date.' });
        console.error('Regularization submission failed', error);
        return res.status(500).json({ success: false, message: 'Unable to submit regularization.' });
    }
    finally {
        client.release();
    }
});
router.patch('/regularizations/:id', (0, authMiddleware_1.requireRole)('admin'), async (req, res) => {
    const { status, review_comment } = req.body;
    if (!isValidUUID(req.params.id) || !['approved', 'rejected'].includes(status) || (review_comment != null && (typeof review_comment !== 'string' || review_comment.length > 1000))) {
        return res.status(400).json({ success: false, message: 'Invalid review details.' });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query('BEGIN');
        const pending = await client.query(`SELECT employee_id, TO_CHAR(attendance_date,'YYYY-MM-DD') AS day
      FROM public.attendance_regularizations WHERE id=$1 AND status='pending' FOR UPDATE`, [req.params.id]);
        if (!pending.rows.length) {
            await client.query('ROLLBACK');
            return res.status(409).json({ success: false, message: 'Request not found or already reviewed.' });
        }
        const { employee_id, day } = pending.rows[0];
        if (status === 'approved') {
            await client.query(`INSERT INTO public.attendance(employee_id,attendance_date,status,notes)
        VALUES($1,$2::date,'present','Approved attendance regularization')
        ON CONFLICT(employee_id,attendance_date) DO UPDATE SET status='present',
          notes=CONCAT_WS(' | ',NULLIF(public.attendance.notes,''),'Approved attendance regularization'),updated_at=NOW()`, [employee_id, day]);
        }
        await client.query(`UPDATE public.attendance_regularizations SET status=$1, review_comment=$2,
      reviewed_by=$3, reviewed_at=NOW() WHERE id=$4`, [status, review_comment ?? null, req.user?.userId, req.params.id]);
        await client.query(`INSERT INTO public.notifications
    (user_id, title, message, notification_type)
   SELECT
     id,
     'Regularization ' || $1::text,
     $2::text,
     'attendance_regularization'
   FROM public.app_users
   WHERE employee_id = $3
     AND role = 'employee'
     AND is_active = TRUE`, [
            status,
            `Your attendance regularization for ${day} was ${status}.`,
            employee_id,
        ]);
        await client.query('COMMIT');
        return res.json({ success: true, message: `Regularization ${status}.` });
    }
    catch (error) {
        await client.query('ROLLBACK');
        console.error('Regularization review failed', error);
        return res.status(500).json({ success: false, message: 'Unable to review request.' });
    }
    finally {
        client.release();
    }
});
// GET: Daily or monthly attendance.
// Admin sees everyone. Employee sees only their own records.
router.get("/", async (req, res) => {
    const { date, month } = req.query;
    if (date !== undefined && month !== undefined) {
        return res.status(400).json({
            success: false,
            message: "Provide either date or month, not both",
        });
    }
    if (date !== undefined && !isValidDate(date)) {
        return res.status(400).json({
            success: false,
            message: "Date must be in YYYY-MM-DD format",
        });
    }
    if (month !== undefined &&
        (typeof month !== "string" ||
            !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) {
        return res.status(400).json({
            success: false,
            message: "Month must be in YYYY-MM format",
        });
    }
    if (req.user?.role === "employee" &&
        !req.user.employeeId) {
        return res.status(403).json({
            success: false,
            message: "Employee account is not linked to an employee.",
        });
    }
    try {
        await reconcileIncompleteAttendance();
        const attendanceDate = `
      TO_CHAR(a.attendance_date, 'YYYY-MM-DD') AS attendance_date
    `;
        const employeeFilter = req.user?.role === "employee"
            ? "AND a.employee_id = $2"
            : "";
        const employeeId = req.user?.role === "employee"
            ? req.user.employeeId
            : null;
        let result;
        if (typeof month === "string") {
            result = await db_1.pool.query(`SELECT
           a.id,
           a.employee_id,
           ${attendanceDate},
           a.check_in,
           a.check_out,
           a.status,
           a.notes,
           a.created_at,
           a.updated_at,
           e.employee_code,
           e.first_name,
           e.last_name,
           e.department,
           e.job_title
         FROM public.attendance a
         INNER JOIN public.employees e
           ON e.id = a.employee_id
         WHERE a.attendance_date >= $1::date
           AND a.attendance_date < ($1::date + INTERVAL '1 month')
           ${employeeFilter}
         ORDER BY a.attendance_date ASC, e.first_name ASC`, employeeId
                ? [`${month}-01`, employeeId]
                : [`${month}-01`]);
        }
        else {
            result = await db_1.pool.query(`SELECT
           a.id,
           a.employee_id,
           ${attendanceDate},
           a.check_in,
           a.check_out,
           a.status,
           a.notes,
           a.created_at,
           a.updated_at,
           e.employee_code,
           e.first_name,
           e.last_name,
           e.department,
           e.job_title
         FROM public.attendance a
         INNER JOIN public.employees e
           ON e.id = a.employee_id
         WHERE a.attendance_date = COALESCE($1::date, (NOW() AT TIME ZONE 'Asia/Kolkata')::date)
         ${employeeFilter}
         ORDER BY e.first_name ASC`, employeeId
                ? [date ?? null, employeeId]
                : [date ?? null]);
        }
        return res.json({
            success: true,
            attendance: result.rows,
        });
    }
    catch (error) {
        console.error("Error fetching attendance:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch attendance",
        });
    }
});
// GET: Employee attendance history.
// Admin can view any employee.
// Employee can view only their own history.
router.get("/history/:employeeId", async (req, res) => {
    const { employeeId } = req.params;
    if (!isValidUUID(employeeId)) {
        return res.status(400).json({
            success: false,
            message: "A valid employee UUID is required",
        });
    }
    if (req.user?.role === "employee" &&
        req.user.employeeId !== employeeId) {
        return res.status(403).json({
            success: false,
            message: "You can only view your own attendance history.",
        });
    }
    try {
        const result = await db_1.pool.query(`SELECT
         a.id,
         a.employee_id,
         TO_CHAR(a.attendance_date, 'YYYY-MM-DD') AS attendance_date,
         a.check_in,
         a.check_out,
         a.status,
         a.notes,
         a.created_at,
         a.updated_at,
         e.employee_code,
         e.first_name,
         e.last_name
       FROM public.attendance a
       INNER JOIN public.employees e
         ON e.id = a.employee_id
       WHERE a.employee_id = $1
       ORDER BY a.attendance_date DESC`, [employeeId]);
        return res.json({
            success: true,
            attendance: result.rows,
        });
    }
    catch (error) {
        console.error("Error fetching attendance history:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch attendance history",
        });
    }
});
// POST: Employee self check-in.
router.post("/check-in", (0, authMiddleware_1.requireRole)("employee"), async (req, res) => {
    const employeeId = req.user?.employeeId;
    if (!isValidUUID(employeeId)) {
        return res.status(403).json({
            success: false,
            message: "Employee account is not linked to an employee.",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        // Use India local date for attendance.
        const result = await client.query(`
          INSERT INTO public.attendance (
            employee_id,
            attendance_date,
            check_in,
            status,
            notes
          )
          VALUES (
            $1,
            (NOW() AT TIME ZONE 'Asia/Kolkata')::date,
            NOW(),
            'present',
            NULL
          )
          ON CONFLICT (employee_id, attendance_date)
          DO UPDATE SET
            check_in = NOW(),
            status = 'present',
            updated_at = NOW()
          WHERE public.attendance.check_in IS NULL
            AND public.attendance.status <> 'leave'
          RETURNING
            id,
            employee_id,
            TO_CHAR(attendance_date, 'YYYY-MM-DD') AS attendance_date,
            check_in,
            check_out,
            status
        `, [employeeId]);
        if (result.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "You have already checked in today or your attendance is marked as leave.",
            });
        }
        const employeeResult = await client.query(`
          SELECT first_name, last_name
          FROM public.employees
          WHERE id = $1
        `, [employeeId]);
        const employeeName = employeeResult.rows.length
            ? `${employeeResult.rows[0].first_name} ${employeeResult.rows[0].last_name}`.trim()
            : "An employee";
        await notifyAdmins(client, employeeId, "Employee Checked In", `${employeeName} checked in on ${result.rows[0].attendance_date}.`, "attendance_check_in");
        await client.query("COMMIT");
        return res.status(200).json({
            success: true,
            message: "Check-in successful",
            attendance: result.rows[0],
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        console.error("Employee check-in error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to check in.",
        });
    }
    finally {
        client.release();
    }
});
// POST: Employee self check-out.
router.post("/check-out", (0, authMiddleware_1.requireRole)("employee"), async (req, res) => {
    const employeeId = req.user?.employeeId;
    if (!isValidUUID(employeeId)) {
        return res.status(403).json({
            success: false,
            message: "Employee account is not linked to an employee.",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        const result = await client.query(`
          UPDATE public.attendance
          SET
            check_out = NOW(),
            updated_at = NOW()
          WHERE employee_id = $1
            AND attendance_date =
              (NOW() AT TIME ZONE 'Asia/Kolkata')::date
            AND check_in IS NOT NULL
            AND check_out IS NULL
            AND status <> 'leave'
          RETURNING
            id,
            employee_id,
            TO_CHAR(attendance_date, 'YYYY-MM-DD') AS attendance_date,
            check_in,
            check_out,
            status
        `, [employeeId]);
        if (result.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "No active check-in found for today, or you have already checked out.",
            });
        }
        const employeeResult = await client.query(`
          SELECT first_name, last_name
          FROM public.employees
          WHERE id = $1
        `, [employeeId]);
        const employeeName = employeeResult.rows.length
            ? `${employeeResult.rows[0].first_name} ${employeeResult.rows[0].last_name}`.trim()
            : "An employee";
        await notifyAdmins(client, employeeId, "Employee Checked Out", `${employeeName} checked out on ${result.rows[0].attendance_date}.`, "attendance_check_out");
        await client.query("COMMIT");
        return res.json({
            success: true,
            message: "Check-out successful",
            attendance: result.rows[0],
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        console.error("Employee check-out error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to check out.",
        });
    }
    finally {
        client.release();
    }
});
const BREAK_SCHEDULE = {
    first_interval: { label: "First interval", start: "11:45", end: "12:00" },
    lunch: { label: "Lunch", start: "14:00", end: "15:00" },
    second_interval: { label: "Second interval", start: "16:45", end: "17:00" },
};
function isBreakType(value) {
    return Object.prototype.hasOwnProperty.call(BREAK_SCHEDULE, value);
}
function indiaMinutesNow() {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).formatToParts(new Date());
    const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
    const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
    return hour * 60 + minute;
}
function isWithinBreakWindow(breakType, nowMinutes) {
    const schedule = BREAK_SCHEDULE[breakType];
    const [startHour, startMinute] = schedule.start.split(":").map(Number);
    const [endHour, endMinute] = schedule.end.split(":").map(Number);
    const windowStart = startHour * 60 + startMinute - 15;
    const windowEnd = endHour * 60 + endMinute + 15;
    return nowMinutes >= windowStart && nowMinutes <= windowEnd;
}
// GET: Break records. Admin sees all employees; employee sees only their own.
router.get("/breaks", async (req, res) => {
    const dateQuery = req.query.date;
    if (dateQuery !== undefined && !isValidDate(dateQuery)) {
        return res.status(400).json({
            success: false,
            message: "Date must be in YYYY-MM-DD format",
        });
    }
    if (req.user?.role === "employee" && !req.user.employeeId) {
        return res.status(403).json({
            success: false,
            message: "Employee account is not linked to an employee.",
        });
    }
    try {
        const values = [dateQuery ?? null];
        let employeeCondition = "";
        if (req.user?.role === "employee") {
            values.push(req.user.employeeId);
            employeeCondition = "AND b.employee_id = $2";
        }
        const result = await db_1.pool.query(`SELECT
         b.id,
         b.employee_id,
         b.attendance_id,
         TO_CHAR(a.attendance_date, 'YYYY-MM-DD') AS attendance_date,
         b.break_type,
         b.break_start,
         b.break_end,
         b.created_at,
         b.updated_at,
         e.employee_code,
         e.first_name,
         e.last_name
       FROM public.attendance_breaks b
       INNER JOIN public.attendance a ON a.id = b.attendance_id
       INNER JOIN public.employees e ON e.id = b.employee_id
       WHERE ($1::date IS NULL OR a.attendance_date = $1::date)
         ${employeeCondition}
       ORDER BY a.attendance_date DESC, b.break_type ASC`, values);
        return res.json({ success: true, breaks: result.rows });
    }
    catch (error) {
        console.error("Error fetching break records:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch break records",
        });
    }
});
// POST: Employee starts or ends one of the optional scheduled breaks.
router.post("/breaks/:breakType/:action", (0, authMiddleware_1.requireRole)("employee"), async (req, res) => {
    const employeeId = req.user?.employeeId;
    const breakTypeParam = req.params.breakType;
    const actionParam = req.params.action;
    if (typeof breakTypeParam !== "string" ||
        typeof actionParam !== "string") {
        return res.status(400).json({
            success: false,
            message: "Invalid break type or action.",
        });
    }
    const breakType = breakTypeParam;
    const action = actionParam;
    if (!isValidUUID(employeeId)) {
        return res.status(403).json({
            success: false,
            message: "Employee account is not linked to an employee.",
        });
    }
    if (!isBreakType(breakType)) {
        return res.status(400).json({
            success: false,
            message: "Invalid break type.",
        });
    }
    if (action !== "start" && action !== "end") {
        return res.status(400).json({
            success: false,
            message: "Action must be start or end.",
        });
    }
    if (!isWithinBreakWindow(breakType, indiaMinutesNow())) {
        const schedule = BREAK_SCHEDULE[breakType];
        return res.status(400).json({
            success: false,
            message: `${schedule.label} can only be recorded within 15 minutes before or after its scheduled time (${schedule.start}–${schedule.end}).`,
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        const attendanceResult = await client.query(`SELECT id
         FROM public.attendance
         WHERE employee_id = $1
           AND attendance_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
           AND check_in IS NOT NULL
           AND check_out IS NULL
           AND status <> 'leave'
         FOR UPDATE`, [employeeId]);
        if (attendanceResult.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "You must be checked in and not checked out to record a break.",
            });
        }
        const attendanceId = attendanceResult.rows[0].id;
        if (action === "start") {
            const result = await client.query(`INSERT INTO public.attendance_breaks (
             attendance_id, employee_id, break_type, break_start
           )
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (attendance_id, break_type) DO NOTHING
           RETURNING id, attendance_id, employee_id, break_type, break_start, break_end`, [attendanceId, employeeId, breakType]);
            if (result.rows.length === 0) {
                await client.query("ROLLBACK");
                return res.status(409).json({
                    success: false,
                    message: "This break has already been started or recorded today.",
                });
            }
            await client.query("COMMIT");
            return res.status(201).json({
                success: true,
                message: `${BREAK_SCHEDULE[breakType].label} started successfully.`,
                break: result.rows[0],
            });
        }
        const result = await client.query(`UPDATE public.attendance_breaks
         SET break_end = NOW(), updated_at = NOW()
         WHERE attendance_id = $1
           AND employee_id = $2
           AND break_type = $3
           AND break_start IS NOT NULL
           AND break_end IS NULL
         RETURNING id, attendance_id, employee_id, break_type, break_start, break_end`, [attendanceId, employeeId, breakType]);
        if (result.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "No active break was found. Start this break first.",
            });
        }
        await client.query("COMMIT");
        return res.json({
            success: true,
            message: `${BREAK_SCHEDULE[breakType].label} ended successfully.`,
            break: result.rows[0],
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        console.error("Employee break recording error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to record this break.",
        });
    }
    finally {
        client.release();
    }
});
// All remaining write operations are restricted to Admin.
router.use((0, authMiddleware_1.requireRole)("admin"));
// POST: Admin creates or updates attendance.
router.post("/", async (req, res) => {
    const { employee_id, attendance_date, status, check_in, check_out, notes, } = req.body;
    if (!isValidUUID(employee_id)) {
        return res.status(400).json({
            success: false,
            message: "A valid employee UUID is required",
        });
    }
    if (!isValidStatus(status)) {
        return res.status(400).json({
            success: false,
            message: "Invalid attendance status",
        });
    }
    if (!isValidDate(attendance_date)) {
        return res.status(400).json({
            success: false,
            message: "Attendance date must be in YYYY-MM-DD format",
        });
    }
    if ((check_in !== undefined && !isValidTimestamp(check_in)) ||
        (check_out !== undefined && !isValidTimestamp(check_out))) {
        return res.status(400).json({
            success: false,
            message: "Check-in and check-out must be valid timestamps or null",
        });
    }
    if (notes !== undefined &&
        notes !== null &&
        typeof notes !== "string") {
        return res.status(400).json({
            success: false,
            message: "Notes must be text or null",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        // Check the previous status to avoid duplicate absent notifications.
        const previousResult = await client.query(`
        SELECT status
        FROM public.attendance
        WHERE employee_id = $1
          AND attendance_date = $2::date
        FOR UPDATE
      `, [employee_id, attendance_date]);
        const previousStatus = previousResult.rows[0]?.status ?? null;
        const result = await client.query(`INSERT INTO public.attendance (
         employee_id,
         attendance_date,
         status,
         check_in,
         check_out,
         notes
       )
       VALUES ($1, $2::date, $3, $4, $5, $6)
       ON CONFLICT (employee_id, attendance_date)
       DO UPDATE SET
         status = EXCLUDED.status,
         check_in = EXCLUDED.check_in,
         check_out = EXCLUDED.check_out,
         notes = EXCLUDED.notes,
         updated_at = NOW()
       RETURNING
         id,
         employee_id,
         TO_CHAR(attendance_date, 'YYYY-MM-DD') AS attendance_date,
         check_in,
         check_out,
         status,
         notes,
         created_at,
         updated_at`, [
            employee_id,
            attendance_date,
            status,
            check_in ?? null,
            check_out ?? null,
            notes ?? null,
        ]);
        if (status === "absent" && previousStatus !== "absent") {
            await notifyEmployeeAbsent(client, employee_id, attendance_date);
        }
        await client.query("COMMIT");
        return res.status(200).json({
            success: true,
            message: "Attendance saved successfully",
            attendance: result.rows[0],
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        console.error("Error saving attendance:", error);
        const dbError = error;
        if (dbError.code === "23503") {
            return res.status(404).json({
                success: false,
                message: "Employee not found",
            });
        }
        if (dbError.code === "23514") {
            return res.status(400).json({
                success: false,
                message: "Attendance data violates a database constraint",
            });
        }
        return res.status(500).json({
            success: false,
            message: "Failed to save attendance",
        });
    }
    finally {
        client.release();
    }
});
// PUT: Admin updates an existing attendance record.
router.put("/:id", async (req, res) => {
    const { id } = req.params;
    const { status, check_in, check_out, notes } = req.body;
    if (!isValidUUID(id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid attendance ID",
        });
    }
    if (!isValidStatus(status)) {
        return res.status(400).json({
            success: false,
            message: "Invalid attendance status",
        });
    }
    if ((check_in !== undefined && !isValidTimestamp(check_in)) ||
        (check_out !== undefined && !isValidTimestamp(check_out))) {
        return res.status(400).json({
            success: false,
            message: "Check-in and check-out must be valid timestamps or null",
        });
    }
    if (notes !== undefined &&
        notes !== null &&
        typeof notes !== "string") {
        return res.status(400).json({
            success: false,
            message: "Notes must be text or null",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        const previousResult = await client.query(`
        SELECT employee_id, status,
               TO_CHAR(attendance_date, 'YYYY-MM-DD') AS attendance_date
        FROM public.attendance
        WHERE id = $1
        FOR UPDATE
      `, [id]);
        if (previousResult.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({
                success: false,
                message: "Attendance record not found",
            });
        }
        const previousAttendance = previousResult.rows[0];
        const result = await client.query(`UPDATE public.attendance
       SET status = $1,
           check_in = $2,
           check_out = $3,
           notes = $4,
           updated_at = NOW()
       WHERE id = $5
       RETURNING
         id,
         employee_id,
         TO_CHAR(attendance_date, 'YYYY-MM-DD') AS attendance_date,
         check_in,
         check_out,
         status,
         notes,
         created_at,
         updated_at`, [
            status,
            check_in ?? null,
            check_out ?? null,
            notes ?? null,
            id,
        ]);
        if (status === "absent" &&
            previousAttendance.status !== "absent") {
            await notifyEmployeeAbsent(client, previousAttendance.employee_id, previousAttendance.attendance_date);
        }
        await client.query("COMMIT");
        return res.json({
            success: true,
            message: "Attendance updated successfully",
            attendance: result.rows[0],
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        console.error("Error updating attendance:", error);
        const dbError = error;
        if (dbError.code === "23514") {
            return res.status(400).json({
                success: false,
                message: "Attendance data violates a database constraint",
            });
        }
        return res.status(500).json({
            success: false,
            message: "Failed to update attendance",
        });
    }
    finally {
        client.release();
    }
});
exports.default = router;
