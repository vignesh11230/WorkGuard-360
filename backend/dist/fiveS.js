"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = require("node:crypto");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
async function getFiveSWorkingDays(startDate, endDate, client) {
    const result = await client.query(`
    SELECT
      TO_CHAR(day::date, 'YYYY-MM-DD') AS work_date
    FROM generate_series(
      $1::date,
      $2::date,
      INTERVAL '1 day'
    ) AS day
    WHERE EXTRACT(DOW FROM day) <> 0
      AND NOT EXISTS (
        SELECT 1
        FROM public.company_holidays h
        WHERE h.holiday_date = day::date
      )
    ORDER BY day
    `, [startDate, endDate]);
    return result.rows;
}
const router = (0, express_1.Router)();
router.use(authMiddleware_1.authenticateToken);
const dir = node_path_1.default.resolve(process.cwd(), "uploads", "five-s-evidence");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});
const safe = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
function isImage(buffer) {
    if (buffer.length >= 3 &&
        buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) {
        return "image/jpeg";
    }
    if (buffer.length >= 8 &&
        buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
        return "image/png";
    }
    if (buffer.length >= 12 &&
        buffer.toString("ascii", 0, 4) === "RIFF" &&
        buffer.toString("ascii", 8, 12) === "WEBP") {
        return "image/webp";
    }
    return null;
}
function fail(res, error) {
    console.error("5S API error:", error);
    return res.status(500).json({
        success: false,
        message: "Unable to process 5S request.",
    });
}
// GET /api/5s/categories
router.get("/categories", async (_req, res) => {
    try {
        const result = await db_1.pool.query("SELECT DISTINCT category FROM public.five_s_jobs WHERE deleted_at IS NULL ORDER BY category");
        return res.json({
            success: true,
            categories: result.rows.map((row) => row.category),
        });
    }
    catch (error) {
        return fail(res, error);
    }
});
// GET /api/5s/jobs
router.get("/jobs", async (req, res) => {
    try {
        if (req.user.role === "employee" &&
            !req.user.employeeId) {
            return res.status(403).json({
                success: false,
                message: "Employee profile is not linked.",
            });
        }
        const isAdmin = req.user.role === "admin";
        const result = await db_1.pool.query(`
      SELECT
        j.*,
        (
          SELECT COUNT(*)::int
          FROM public.five_s_evidence e
          WHERE e.job_id = j.id
        ) AS evidence_count,
        (
          SELECT e.id
          FROM public.five_s_evidence e
          WHERE e.job_id = j.id
          ORDER BY e.created_at DESC
          LIMIT 1
        ) AS latest_evidence_id
      FROM public.five_s_jobs j
      WHERE j.deleted_at IS NULL ${isAdmin ? "" : "AND j.assigned_employee_id = $1"}
      ORDER BY j.created_at DESC
      `, isAdmin ? [] : [req.user.employeeId]);
        const jobs = await Promise.all(result.rows.map(async (job) => {
            if (job.schedule_type !== "continuous") {
                return {
                    ...job,
                    daily_submissions: [],
                };
            }
            const dailyResult = await db_1.pool.query(`
      SELECT
        id,
        TO_CHAR(work_date, 'YYYY-MM-DD') AS work_date,
        status,
        submitted_at,
        reviewed_at,
        reviewer_comment,
        completion_remarks
      FROM public.five_s_daily_submissions
      WHERE job_id = $1
      ORDER BY work_date ASC
      `, [job.id]);
            return {
                ...job,
                daily_submissions: dailyResult.rows,
            };
        }));
        return res.json({
            success: true,
            jobs,
        });
    }
    catch (error) {
        return fail(res, error);
    }
});
// POST /api/5s/jobs
router.post("/jobs", (0, authMiddleware_1.requireRole)("admin"), async (req, res) => {
    const title = safe(req.body?.title, 180);
    const category = safe(req.body?.category, 100);
    const description = safe(req.body?.description, 4000);
    const employeeId = req.body?.employee_id;
    const dueAt = req.body?.due_at;
    const scheduleType = req.body?.schedule_type === "continuous"
        ? "continuous"
        : "single";
    const startDate = req.body?.start_date;
    const endDate = req.body?.end_date;
    if (scheduleType === "continuous") {
        const validDate = /^\d{4}-\d{2}-\d{2}$/;
        if (typeof startDate !== "string" ||
            typeof endDate !== "string" ||
            !validDate.test(startDate) ||
            !validDate.test(endDate) ||
            startDate > endDate) {
            return res.status(400).json({
                success: false,
                message: "Select a valid start and end date.",
            });
        }
    }
    if (!title ||
        !category ||
        !description ||
        typeof employeeId !== "string" ||
        !uuid.test(employeeId)) {
        return res.status(400).json({
            success: false,
            message: "Title, category, instructions and a valid employee are required.",
        });
    }
    if (dueAt &&
        (typeof dueAt !== "string" || Number.isNaN(Date.parse(dueAt)))) {
        return res.status(400).json({
            success: false,
            message: "Invalid due date.",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        const employee = await client.query(`
      SELECT id, employee_code, first_name, last_name
      FROM public.employees
      WHERE id = $1 AND employment_status = 'active'
      `, [employeeId]);
        if (!employee.rowCount) {
            await client.query("ROLLBACK");
            return res.status(400).json({
                success: false,
                message: "Select an active employee.",
            });
        }
        const person = employee.rows[0];
        const name = `${person.first_name} ${person.last_name ?? ""}`.trim();
        const result = await client.query(`
  INSERT INTO public.five_s_jobs
  (
    title,
    category,
    description,
    assigned_employee_id,
    assigned_employee_name,
    assigned_employee_code,
    created_by,
    due_at,
    schedule_type,
    start_date,
    end_date,
    skip_sundays,
    skip_company_holidays
  )
  VALUES (
    $1, $2, $3, $4, $5, $6, $7,
    $8, $9, $10, $11, TRUE, TRUE
  )
  RETURNING *
  `, [
            title,
            category,
            description,
            employeeId,
            name,
            person.employee_code,
            req.user.userId,
            dueAt || null,
            scheduleType,
            scheduleType === "continuous" ? startDate : null,
            scheduleType === "continuous" ? endDate : null,
        ]);
        // Generate a daily record for every required working day.
        if (scheduleType === "continuous") {
            const workingDays = await getFiveSWorkingDays(startDate, endDate, client);
            if (workingDays.length === 0) {
                await client.query("ROLLBACK");
                return res.status(400).json({
                    success: false,
                    message: "The selected date range has no working days.",
                });
            }
            for (const day of workingDays) {
                await client.query(`
      INSERT INTO public.five_s_daily_submissions
        (job_id, work_date, status)
      VALUES ($1, $2::date, 'pending')
      ON CONFLICT (job_id, work_date) DO NOTHING
      `, [result.rows[0].id, day.work_date]);
            }
        }
        await client.query(`
      INSERT INTO public.five_s_audit
        (job_id, actor_user_id, actor_username, action, details)
      VALUES ($1, $2, $3, 'created', $4)
      `, [
            result.rows[0].id,
            req.user.userId,
            req.user.username,
            `Assigned to ${name}`,
        ]);
        await client.query("COMMIT");
        return res.status(201).json({
            success: true,
            job: result.rows[0],
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        return fail(res, error);
    }
    finally {
        client.release();
    }
});
// Employee-only start and completion. Lock parent before daily record.
for (const daily of [false, true]) {
    for (const complete of [false, true]) {
        const route = `/jobs/:id${daily ? "/daily/:dailyId" : ""}/${complete ? "complete" : "start"}`;
        router.patch(route, (0, authMiddleware_1.requireRole)("employee"), (req, res, next) => {
            if (!complete || !req.is("multipart/form-data"))
                return next();
            upload.single("photo")(req, res, error => {
                if (error)
                    return res.status(400).json({ success: false, message: "Invalid photo or photo exceeds 5 MB." });
                next();
            });
        }, async (req, res) => {
            const jobId = String(req.params.id);
            const dailyId = String(req.params.dailyId ?? "");
            if (!uuid.test(jobId) || (daily && !uuid.test(dailyId)))
                return res.status(400).json({ success: false, message: "Invalid assignment ID." });
            const mime = req.file ? isImage(req.file.buffer) : null;
            if (req.file && !mime)
                return res.status(400).json({ success: false, message: "Only JPEG, PNG or WEBP photos are accepted." });
            const client = await db_1.pool.connect();
            let filename = null;
            try {
                await client.query("BEGIN");
                const deny = async (message) => {
                    await client.query("ROLLBACK");
                    return res.status(409).json({ success: false, message });
                };
                const job = await client.query(`SELECT * FROM public.five_s_jobs WHERE id=$1 AND assigned_employee_id=$2 AND schedule_type=$3 AND deleted_at IS NULL FOR UPDATE`, [jobId, req.user.employeeId, daily ? "continuous" : "single"]);
                if (!job.rowCount)
                    return await deny("Assignment unavailable.");
                let record = job.rows[0];
                if (daily) {
                    if (!["assigned", "in_progress", "pending_review", "rejected"].includes(record.status))
                        return await deny("Job is not active.");
                    const result = await client.query(`SELECT *, work_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date AS is_today FROM public.five_s_daily_submissions WHERE id=$1 AND job_id=$2 FOR UPDATE`, [dailyId, jobId]);
                    if (!result.rowCount || !result.rows[0].is_today)
                        return await deny("Work is available only on its scheduled date.");
                    record = result.rows[0];
                }
                if (complete ? record.status !== "in_progress" : ![daily ? "pending" : "assigned", "rejected"].includes(record.status))
                    return await deny("Invalid work status. Refresh and try again.");
                if (complete && req.file && mime) {
                    const name = (0, node_crypto_1.randomUUID)() + (mime === "image/png" ? ".png" : mime === "image/webp" ? ".webp" : ".jpg");
                    await promises_1.default.mkdir(dir, { recursive: true });
                    await promises_1.default.writeFile(node_path_1.default.join(dir, name), req.file.buffer, { flag: "wx" });
                    filename = name;
                    await client.query(`INSERT INTO public.five_s_evidence (job_id,daily_submission_id,submitted_by,filename,mime_type,file_size) VALUES ($1,$2,$3,$4,$5,$6)`, [jobId, daily ? dailyId : null, req.user.userId, name, mime, req.file.size]);
                }
                const status = complete ? "completed" : "in_progress";
                const table = daily ? "five_s_daily_submissions" : "five_s_jobs";
                await client.query(`UPDATE public.${table} SET status=$1, updated_at=NOW()${complete ? ", completion_remarks=$3" : ""} WHERE id=$2`, complete ? [status, daily ? dailyId : jobId, safe(req.body?.remarks, 2000) || null] : [status, daily ? dailyId : jobId]);
                if (daily)
                    await client.query(`UPDATE public.five_s_jobs SET status=CASE WHEN NOT EXISTS (SELECT 1 FROM public.five_s_daily_submissions WHERE job_id=$1 AND status NOT IN ('completed','approved')) THEN 'completed' ELSE 'in_progress' END, updated_at=NOW() WHERE id=$1`, [jobId]);
                await client.query("COMMIT");
                return res.json({ success: true, message: complete ? "Work completed." : "Work started." });
            }
            catch (error) {
                await client.query("ROLLBACK");
                if (filename)
                    await promises_1.default.unlink(node_path_1.default.join(dir, filename)).catch(() => { });
                return fail(res, error);
            }
            finally {
                client.release();
            }
        });
    }
}
// GET /api/5s/evidence/:id/photo
router.get("/evidence/:id/photo", async (req, res) => {
    if (!uuid.test(String(req.params.id))) {
        return res.status(400).json({
            success: false,
            message: "Invalid evidence ID.",
        });
    }
    try {
        const result = await db_1.pool.query(`
      SELECT
        e.filename,
        e.mime_type,
        j.assigned_employee_id
      FROM public.five_s_evidence e
      JOIN public.five_s_jobs j ON j.id = e.job_id
      WHERE e.id = $1 AND j.deleted_at IS NULL
      `, [req.params.id]);
        if (!result.rowCount) {
            return res.status(404).json({
                success: false,
                message: "Evidence not found.",
            });
        }
        if (req.user.role !== "admin" &&
            result.rows[0].assigned_employee_id !==
                req.user.employeeId) {
            return res.status(403).json({
                success: false,
                message: "Access denied.",
            });
        }
        const buffer = await promises_1.default.readFile(node_path_1.default.join(dir, node_path_1.default.basename(result.rows[0].filename)));
        res.setHeader("Content-Type", result.rows[0].mime_type);
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        return res.send(buffer);
    }
    catch (error) {
        if (error?.code === "ENOENT") {
            return res.status(404).json({
                success: false,
                message: "Photo file missing.",
            });
        }
        return fail(res, error);
    }
});
// GET /api/5s/jobs/:id/history
router.get("/jobs/:id/history", async (req, res) => {
    if (!uuid.test(String(req.params.id))) {
        return res.status(400).json({
            success: false,
            message: "Invalid job ID.",
        });
    }
    try {
        const access = await db_1.pool.query(`
      SELECT assigned_employee_id
      FROM public.five_s_jobs
      WHERE id = $1 AND deleted_at IS NULL
      `, [req.params.id]);
        if (!access.rowCount) {
            return res.status(404).json({
                success: false,
                message: "Job not found.",
            });
        }
        if (req.user.role !== "admin" &&
            access.rows[0].assigned_employee_id !==
                req.user.employeeId) {
            return res.status(403).json({
                success: false,
                message: "Access denied.",
            });
        }
        const [evidence, audit] = await Promise.all([
            db_1.pool.query(`
        SELECT
          e.id,
          e.created_at,
          e.captured_at,
          e.mime_type,
          e.file_size,
          e.daily_submission_id,
          CASE
            WHEN d.id IS NOT NULL
            THEN TO_CHAR(d.work_date, 'YYYY-MM-DD')
            ELSE NULL
          END AS work_date,
          d.status AS daily_status,
          d.reviewer_comment AS daily_reviewer_comment
        FROM public.five_s_evidence e
        LEFT JOIN public.five_s_daily_submissions d
          ON d.id = e.daily_submission_id
        WHERE e.job_id = $1
        ORDER BY e.created_at DESC, e.id DESC
        `, [req.params.id]),
            db_1.pool.query(`
        SELECT
          id,
          actor_username,
          action,
          details,
          created_at
        FROM public.five_s_audit
        WHERE job_id = $1
        ORDER BY created_at DESC
        `, [req.params.id]),
        ]);
        return res.json({
            success: true,
            evidence: evidence.rows,
            audit: audit.rows,
        });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.delete("/jobs/:id", (0, authMiddleware_1.requireRole)("admin"), async (req, res) => {
    if (!uuid.test(String(req.params.id)))
        return res.status(400).json({ success: false, message: "Invalid job ID." });
    try {
        const result = await db_1.pool.query(`UPDATE public.five_s_jobs SET deleted_at=NOW(), updated_at=NOW() WHERE id=$1 AND deleted_at IS NULL RETURNING id`, [req.params.id]);
        if (!result.rowCount)
            return res.status(404).json({ success: false, message: "Job not found or already deleted." });
        return res.json({ success: true });
    }
    catch (error) {
        return fail(res, error);
    }
});
exports.default = router;
