"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_LEAVE_TYPES = [
    "casual",
    "sick",
    "earned",
    "other",
];
// All leave routes require authentication.
router.use(authMiddleware_1.authenticateToken);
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
function isSameYear(start, end) {
    return start.slice(0, 4) === end.slice(0, 4);
}
// Count eligible days, excluding Sundays and company holidays.
async function getEligibleDays(client, startDate, endDate) {
    const result = await client.query(`
      SELECT COUNT(*)::INTEGER AS eligible_days
      FROM generate_series(
        $1::date,
        $2::date,
        INTERVAL '1 day'
      ) AS calendar_dates(day)
      WHERE EXTRACT(ISODOW FROM calendar_dates.day) <> 7
        AND NOT EXISTS (
          SELECT 1
          FROM public.company_holidays h
          WHERE h.holiday_date = calendar_dates.day::date
        )
    `, [startDate, endDate]);
    return Number(result.rows[0]?.eligible_days ?? 0);
}
// Count days reserved by pending and approved requests
// for the same employee, leave type and year.
async function getReservedDays(client, employeeId, leaveType, year) {
    const result = await client.query(`
      SELECT COALESCE(SUM(day_counts.eligible_days), 0)::INTEGER
        AS reserved_days
      FROM public.leave_requests l
      CROSS JOIN LATERAL (
        SELECT COUNT(*)::INTEGER AS eligible_days
        FROM generate_series(
          GREATEST(l.start_date, make_date($3, 1, 1)),
          LEAST(l.end_date, make_date($3, 12, 31)),
          INTERVAL '1 day'
        ) AS calendar_dates(day)
        WHERE EXTRACT(ISODOW FROM calendar_dates.day) <> 7
          AND NOT EXISTS (
            SELECT 1
            FROM public.company_holidays h
            WHERE h.holiday_date = calendar_dates.day::date
          )
      ) day_counts
      WHERE l.employee_id = $1
        AND l.leave_type = $2
        AND l.status IN ('pending', 'approved')
        AND l.start_date <= make_date($3, 12, 31)
        AND l.end_date >= make_date($3, 1, 1)
    `, [employeeId, leaveType, year]);
    return Number(result.rows[0]?.reserved_days ?? 0);
}
// GET: Admin sees all leave requests.
// Employee sees only their own leave requests.
router.get("/", async (req, res) => {
    try {
        const employeeId = req.user?.role === "employee"
            ? req.user.employeeId
            : null;
        if (req.user?.role === "employee" && !employeeId) {
            return res.status(403).json({
                success: false,
                message: "Employee account is not linked to an employee.",
            });
        }
        const result = await db_1.pool.query(`
        SELECT
          l.id,
          l.employee_id,
          l.leave_type,
          TO_CHAR(l.start_date, 'YYYY-MM-DD') AS start_date,
          TO_CHAR(l.end_date, 'YYYY-MM-DD') AS end_date,
          l.reason,
          l.status,
          l.applied_at,
          l.reviewed_at,
          l.reviewer_comments,
          e.employee_code,
          e.first_name,
          e.last_name,
          e.department
        FROM public.leave_requests l
        INNER JOIN public.employees e ON e.id = l.employee_id
        WHERE ($1::uuid IS NULL OR l.employee_id = $1)
        ORDER BY l.applied_at DESC
      `, [employeeId]);
        return res.json({
            success: true,
            leaves: result.rows,
        });
    }
    catch (error) {
        console.error("Get leaves error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve leave requests.",
        });
    }
});
// GET: Employee leave history.
// Admin can view any employee.
// Employee can view only their own history.
router.get("/employee/:employeeId", async (req, res) => {
    const employeeId = req.params.employeeId;
    if (typeof employeeId !== "string" ||
        !UUID_REGEX.test(employeeId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid employee ID.",
        });
    }
    if (req.user?.role === "employee" &&
        req.user.employeeId !== employeeId) {
        return res.status(403).json({
            success: false,
            message: "You can only view your own leave history.",
        });
    }
    try {
        const result = await db_1.pool.query(`
        SELECT
          l.id,
          l.employee_id,
          l.leave_type,
          TO_CHAR(l.start_date, 'YYYY-MM-DD') AS start_date,
          TO_CHAR(l.end_date, 'YYYY-MM-DD') AS end_date,
          l.reason,
          l.status,
          l.applied_at,
          l.reviewed_at,
          l.reviewer_comments,
          e.employee_code,
          e.first_name,
          e.last_name,
          e.department
        FROM public.leave_requests l
        INNER JOIN public.employees e ON e.id = l.employee_id
        WHERE l.employee_id = $1
        ORDER BY l.applied_at DESC
      `, [employeeId]);
        return res.json({
            success: true,
            leaves: result.rows,
        });
    }
    catch (error) {
        console.error("Employee leave history error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve employee leave history.",
        });
    }
});
// GET: One leave request.
// Employee can view only their own request.
router.get("/:id", async (req, res) => {
    const id = req.params.id;
    if (typeof id !== "string" || !UUID_REGEX.test(id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid leave request ID.",
        });
    }
    try {
        const result = await db_1.pool.query(`
        SELECT
          l.id,
          l.employee_id,
          l.leave_type,
          TO_CHAR(l.start_date, 'YYYY-MM-DD') AS start_date,
          TO_CHAR(l.end_date, 'YYYY-MM-DD') AS end_date,
          l.reason,
          l.status,
          l.applied_at,
          l.reviewed_at,
          l.reviewer_comments,
          e.employee_code,
          e.first_name,
          e.last_name,
          e.department
        FROM public.leave_requests l
        INNER JOIN public.employees e ON e.id = l.employee_id
        WHERE l.id = $1
      `, [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Leave request not found.",
            });
        }
        if (req.user?.role === "employee" &&
            req.user.employeeId !== result.rows[0].employee_id) {
            return res.status(403).json({
                success: false,
                message: "You can only view your own leave request.",
            });
        }
        return res.json({
            success: true,
            leave: result.rows[0],
        });
    }
    catch (error) {
        console.error("Get leave request error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve leave request.",
        });
    }
});
// POST: Apply for leave.
// Employees can apply only for themselves.
// Admin can apply for any employee.
router.post("/", async (req, res) => {
    const { employee_id: requestedEmployeeId, leave_type, start_date, end_date, reason, selected_dates, } = req.body;
    const employee_id = req.user?.role === "employee"
        ? req.user.employeeId
        : requestedEmployeeId;
    if (typeof employee_id !== "string" ||
        !UUID_REGEX.test(employee_id)) {
        return res.status(400).json({
            success: false,
            message: "A valid employee ID is required.",
        });
    }
    if (typeof leave_type !== "string" ||
        !ALLOWED_LEAVE_TYPES.includes(leave_type.toLowerCase())) {
        return res.status(400).json({
            success: false,
            message: "Leave type must be Casual, Sick, Earned or Other.",
        });
    }
    const normalizedLeaveType = leave_type.toLowerCase();
    if (!isValidDate(start_date) || !isValidDate(end_date)) {
        return res.status(400).json({
            success: false,
            message: "Valid start and end dates are required (YYYY-MM-DD).",
        });
    }
    if (end_date < start_date) {
        return res.status(400).json({
            success: false,
            message: "End date cannot be earlier than start date.",
        });
    }
    if (!isSameYear(start_date, end_date)) {
        return res.status(400).json({
            success: false,
            message: "Please submit separate leave requests for different years.",
        });
    }
    if (typeof reason !== "string" || !reason.trim()) {
        return res.status(400).json({
            success: false,
            message: "Please provide a reason for leave.",
        });
    }
    const multiple = selected_dates !== undefined;
    if (multiple && (!Array.isArray(selected_dates) || selected_dates.length < 1 || selected_dates.length > 366 || !selected_dates.every((d) => isValidDate(d) && d.slice(0, 4) === start_date.slice(0, 4)))) {
        return res.status(400).json({ success: false, message: "Select valid dates within one leave year." });
    }
    const dates = multiple ? Array.from(new Set(selected_dates)).sort() : [];
    const ranges = multiple ? dates.map(d => ({ start: d, end: d })) : [{ start: start_date, end: end_date }];
    const year = Number(start_date.slice(0, 4));
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        // Lock employee row to serialize leave applications.
        const employeeResult = await client.query(`
        SELECT id
        FROM public.employees
        WHERE id = $1
        FOR UPDATE
      `, [employee_id]);
        if (employeeResult.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({
                success: false,
                message: "Employee not found.",
            });
        }
        // Employee row is already locked: serialize overlapping applications.
        for (const range of ranges) {
            const overlap = await client.query(`SELECT 1 FROM public.leave_requests l
      CROSS JOIN LATERAL generate_series(GREATEST(l.start_date,$2::date),LEAST(l.end_date,$3::date),INTERVAL '1 day') d(day)
      WHERE l.employee_id=$1 AND l.status IN ('pending','approved')
      AND l.start_date <= $3::date AND l.end_date >= $2::date
      AND EXTRACT(ISODOW FROM d.day) <> 7
      AND NOT EXISTS (SELECT 1 FROM public.company_holidays h WHERE h.holiday_date=d.day::date) LIMIT 1`, [employee_id, range.start, range.end]);
            if (overlap.rows.length) {
                await client.query("ROLLBACK");
                return res.status(409).json({ success: false, message: "Selected working dates overlap an existing leave request." });
            }
        }
        const balanceResult = await client.query(`
        SELECT total_days
        FROM public.leave_balances
        WHERE employee_id = $1
          AND leave_year = $2
          AND leave_type = $3
        FOR UPDATE
      `, [employee_id, year, normalizedLeaveType]);
        if (balanceResult.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({
                success: false,
                message: "Leave balance is not configured for this employee and year.",
            });
        }
        const allocatedDays = Number(balanceResult.rows[0].total_days);
        let requestedDays = 0;
        for (const range of ranges) {
            const eligible = await getEligibleDays(client, range.start, range.end);
            if (multiple && eligible !== 1) {
                await client.query("ROLLBACK");
                return res.status(400).json({ success: false, message: "A selected date is a non-working day." });
            }
            requestedDays += eligible;
        }
        if (requestedDays === 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({
                success: false,
                message: "The selected dates contain no eligible leave days.",
            });
        }
        const reservedDays = await getReservedDays(client, employee_id, normalizedLeaveType, year);
        const remainingDays = Math.max(allocatedDays - reservedDays, 0);
        if (requestedDays > remainingDays) {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "Insufficient leave balance.",
                allocated_days: allocatedDays,
                reserved_days: reservedDays,
                remaining_days: remainingDays,
                requested_days: requestedDays,
            });
        }
        const created = [];
        for (const range of ranges) {
            const result = await client.query(`
        INSERT INTO public.leave_requests (
          employee_id,
          leave_type,
          start_date,
          end_date,
          reason,
          status
        )
        VALUES ($1, $2, $3::date, $4::date, $5, 'pending')
        RETURNING
          id,
          employee_id,
          leave_type,
          TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
          TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date,
          reason,
          status,
          applied_at
      `, [
                employee_id,
                normalizedLeaveType,
                range.start,
                range.end,
                reason.trim(),
            ]);
            created.push(result.rows[0]);
        }
        // Notify all active admin accounts about the new leave request.
        await client.query(`
        INSERT INTO public.notifications (
          user_id,
          title,
          message,
          notification_type
        )
        SELECT
          id,
          'New Leave Request',
          $1,
          'leave_request'
        FROM public.app_users
        WHERE role = 'admin'
          AND is_active = TRUE
      `, [
            `A new ${normalizedLeaveType} leave request has been submitted for ${multiple ? dates.join(", ") : `${start_date} to ${end_date}`}.`,
        ]);
        await client.query("COMMIT");
        return res.status(201).json({
            success: true,
            message: "Leave request submitted successfully.",
            leave: created[0],
            leaves: created,
            requested_days: requestedDays,
            remaining_after_request: remainingDays - requestedDays,
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        console.error("Apply leave error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to submit leave request.",
        });
    }
    finally {
        client.release();
    }
});
// PATCH: Only Admin can approve or reject leave requests.
router.patch("/:id/review", (0, authMiddleware_1.requireRole)("admin"), async (req, res) => {
    const id = req.params.id;
    const { status, reviewer_comments } = req.body;
    if (typeof id !== "string" || !UUID_REGEX.test(id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid leave request ID.",
        });
    }
    const allowedStatuses = ["approved", "rejected"];
    if (typeof status !== "string" ||
        !allowedStatuses.includes(status)) {
        return res.status(400).json({
            success: false,
            message: "Status must be approved or rejected.",
        });
    }
    if (reviewer_comments !== undefined &&
        reviewer_comments !== null &&
        typeof reviewer_comments !== "string") {
        return res.status(400).json({
            success: false,
            message: "Reviewer comments must be text.",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        // Lock the leave request.
        const existingResult = await client.query(`
          SELECT
            id,
            employee_id,
            leave_type,
            TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
            TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date,
            status
          FROM public.leave_requests
          WHERE id = $1
          FOR UPDATE
        `, [id]);
        if (existingResult.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({
                success: false,
                message: "Leave request not found.",
            });
        }
        const leaveRequest = existingResult.rows[0];
        if (leaveRequest.status !== "pending") {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "This leave request has already been reviewed.",
            });
        }
        let attendanceCreated = 0;
        if (status === "approved") {
            const employeeId = leaveRequest.employee_id;
            const leaveType = leaveRequest.leave_type;
            const startDate = String(leaveRequest.start_date).slice(0, 10);
            const endDate = String(leaveRequest.end_date).slice(0, 10);
            const year = Number(startDate.slice(0, 4));
            // Lock employee row to serialize approvals and applications.
            await client.query(`
            SELECT id
            FROM public.employees
            WHERE id = $1
            FOR UPDATE
          `, [employeeId]);
            const balanceResult = await client.query(`
            SELECT total_days
            FROM public.leave_balances
            WHERE employee_id = $1
              AND leave_year = $2
              AND leave_type = $3
            FOR UPDATE
          `, [employeeId, year, leaveType]);
            if (balanceResult.rows.length === 0) {
                await client.query("ROLLBACK");
                return res.status(400).json({
                    success: false,
                    message: "Leave balance is not configured for this employee and year.",
                });
            }
            const allocatedDays = Number(balanceResult.rows[0].total_days);
            // Includes current pending request and all other pending
            // and approved requests for this employee and leave type.
            const reservedDays = await getReservedDays(client, employeeId, leaveType, year);
            if (reservedDays > allocatedDays) {
                await client.query("ROLLBACK");
                return res.status(409).json({
                    success: false,
                    message: "Approval blocked. Pending and approved requests exceed the available leave allocation. Review the employee's other pending requests first.",
                    allocated_days: allocatedDays,
                    reserved_days: reservedDays,
                });
            }
            // Create attendance without overwriting existing attendance.
            const attendanceResult = await client.query(`
            INSERT INTO public.attendance (
              employee_id,
              attendance_date,
              status,
              notes
            )
            SELECT
              $1,
              calendar_dates.day::date,
              'leave',
              'Automatically marked from approved leave request'
            FROM generate_series(
              $2::date,
              $3::date,
              INTERVAL '1 day'
            ) AS calendar_dates(day)
            WHERE EXTRACT(ISODOW FROM calendar_dates.day) <> 7
              AND NOT EXISTS (
                SELECT 1
                FROM public.company_holidays h
                WHERE h.holiday_date = calendar_dates.day::date
              )
            ON CONFLICT (employee_id, attendance_date)
            DO NOTHING
            RETURNING id
          `, [employeeId, startDate, endDate]);
            attendanceCreated = attendanceResult.rowCount ?? 0;
        }
        const result = await client.query(`
          UPDATE public.leave_requests
          SET
            status = $1,
            reviewed_at = CURRENT_TIMESTAMP,
            reviewer_comments = $2
          WHERE id = $3
          RETURNING
            id,
            employee_id,
            leave_type,
            TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
            TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date,
            reason,
            status,
            applied_at,
            reviewed_at,
            reviewer_comments
        `, [
            status,
            typeof reviewer_comments === "string"
                ? reviewer_comments.trim() || null
                : null,
            id,
        ]);
        // Notify the employee about the leave review result.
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
            'leave_review'
          FROM public.app_users
          WHERE employee_id = $3
            AND role = 'employee'
            AND is_active = TRUE
        `, [
            status === "approved"
                ? "Leave Request Approved"
                : "Leave Request Rejected",
            status === "approved"
                ? `Your ${leaveRequest.leave_type} leave request from ${leaveRequest.start_date} to ${leaveRequest.end_date} has been approved.`
                : `Your ${leaveRequest.leave_type} leave request from ${leaveRequest.start_date} to ${leaveRequest.end_date} has been rejected.`,
            leaveRequest.employee_id,
        ]);
        await client.query("COMMIT");
        return res.json({
            success: true,
            message: status === "approved"
                ? "Leave approved and attendance updated successfully."
                : "Leave request rejected successfully.",
            leave: result.rows[0],
            attendance_created: attendanceCreated,
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        console.error("Review leave error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to review leave request and update attendance.",
        });
    }
    finally {
        client.release();
    }
});
exports.default = router;
