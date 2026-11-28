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
        const result = await db_1.pool.query("SELECT DISTINCT category FROM public.five_s_jobs ORDER BY category");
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
      ${isAdmin ? "" : "WHERE j.assigned_employee_id = $1"}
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
        reviewer_comment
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
// PATCH /api/5s/jobs/:id/start
router.patch("/jobs/:id/start", (0, authMiddleware_1.requireRole)("employee"), async (req, res) => {
    if (!uuid.test(String(req.params.id))) {
        return res.status(400).json({
            success: false,
            message: "Invalid job ID.",
        });
    }
    try {
        const result = await db_1.pool.query(`
        UPDATE public.five_s_jobs
        SET
          status = 'in_progress',
          started_at = NOW(),
          updated_at = NOW()
        WHERE
          id = $1
          AND assigned_employee_id = $2
          AND status = 'assigned'
        RETURNING *
        `, [req.params.id, req.user.employeeId]);
        if (!result.rowCount) {
            return res.status(409).json({
                success: false,
                message: "Job cannot be started. Check assignment or current status.",
            });
        }
        await db_1.pool.query(`
        INSERT INTO public.five_s_audit
          (job_id, actor_user_id, actor_username, action)
        VALUES ($1, $2, $3, 'started')
        `, [
            req.params.id,
            req.user.userId,
            req.user.username,
        ]);
        return res.json({
            success: true,
            job: result.rows[0],
        });
    }
    catch (error) {
        return fail(res, error);
    }
});
// POST /api/5s/jobs/:id/evidence
router.post("/jobs/:id/evidence", (0, authMiddleware_1.requireRole)("employee"), (req, res, next) => {
    upload.single("photo")(req, res, (error) => {
        if (error) {
            return res.status(400).json({
                success: false,
                message: error instanceof multer_1.default.MulterError
                    ? "Photo must be 5 MB or smaller."
                    : "Invalid upload.",
            });
        }
        next();
    });
}, async (req, res) => {
    if (!uuid.test(String(req.params.id))) {
        return res.status(400).json({
            success: false,
            message: "Invalid job ID.",
        });
    }
    if (!req.file) {
        return res.status(400).json({
            success: false,
            message: "Capture a photo first.",
        });
    }
    const mime = isImage(req.file.buffer);
    if (!mime) {
        return res.status(400).json({
            success: false,
            message: "Only valid JPEG, PNG or WEBP images are accepted.",
        });
    }
    const extension = mime === "image/png"
        ? ".png"
        : mime === "image/webp"
            ? ".webp"
            : ".jpg";
    const filename = `${(0, node_crypto_1.randomUUID)()}${extension}`;
    const client = await db_1.pool.connect();
    let saved = false;
    try {
        await client.query("BEGIN");
        const job = await client.query(`
        SELECT id, status
        FROM public.five_s_jobs
        WHERE id = $1
          AND assigned_employee_id = $2
          AND schedule_type = 'single' 
        FOR UPDATE
        `, [req.params.id, req.user.employeeId]);
        if (!job.rowCount ||
            !["in_progress", "rejected"].includes(job.rows[0].status)) {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "Only your in-progress or rejected jobs can accept evidence.",
            });
        }
        await promises_1.default.mkdir(dir, { recursive: true });
        await promises_1.default.writeFile(node_path_1.default.join(dir, filename), req.file.buffer, { flag: "wx" });
        saved = true;
        const evidence = await client.query(`
        INSERT INTO public.five_s_evidence
          (job_id, submitted_by, filename, mime_type, file_size)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id, created_at
        `, [
            req.params.id,
            req.user.userId,
            filename,
            mime,
            req.file.size,
        ]);
        await client.query(`
        UPDATE public.five_s_jobs
        SET
          status = 'pending_review',
          submitted_at = NOW(),
          reviewed_at = NULL,
          reviewer_comment = NULL,
          updated_at = NOW()
        WHERE id = $1
        `, [req.params.id]);
        await client.query(`
        INSERT INTO public.five_s_audit
          (
            job_id,
            actor_user_id,
            actor_username,
            action,
            details
          )
        VALUES ($1, $2, $3, 'evidence_submitted', $4)
        `, [
            req.params.id,
            req.user.userId,
            req.user.username,
            evidence.rows[0].id,
        ]);
        await client.query("COMMIT");
        return res.status(201).json({
            success: true,
            evidence: evidence.rows[0],
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        if (saved) {
            await promises_1.default
                .unlink(node_path_1.default.join(dir, filename))
                .catch(() => { });
        }
        return fail(res, error);
    }
    finally {
        client.release();
    }
});
/**
 * POST /api/5s/jobs/:id/daily/:dailyId/evidence
 *
 * Employee submits a photo for today's scheduled workday.
 * Sundays and company holidays have no daily record.
 */
router.post("/jobs/:id/daily/:dailyId/evidence", (0, authMiddleware_1.requireRole)("employee"), (req, res, next) => {
    upload.single("photo")(req, res, (error) => {
        if (error) {
            return res.status(400).json({
                success: false,
                message: error instanceof multer_1.default.MulterError
                    ? "Photo must be 5 MB or smaller."
                    : "Invalid photo upload.",
            });
        }
        next();
    });
}, async (req, res) => {
    const jobId = String(req.params.id);
    const dailyId = String(req.params.dailyId);
    if (!uuid.test(jobId) || !uuid.test(dailyId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid job or daily submission ID.",
        });
    }
    if (!req.file) {
        return res.status(400).json({
            success: false,
            message: "Capture a photo before submitting.",
        });
    }
    const mime = isImage(req.file.buffer);
    if (!mime) {
        return res.status(400).json({
            success: false,
            message: "Only JPEG, PNG and WEBP photos are accepted.",
        });
    }
    const extension = mime === "image/png"
        ? ".png"
        : mime === "image/webp"
            ? ".webp"
            : ".jpg";
    const filename = `${(0, node_crypto_1.randomUUID)()}${extension}`;
    const client = await db_1.pool.connect();
    let saved = false;
    try {
        await client.query("BEGIN");
        const assignedJob = await client.query(`
        SELECT id
        FROM public.five_s_jobs
        WHERE id = $1
          AND assigned_employee_id = $2
          AND schedule_type = 'continuous'
          AND status IN ('assigned', 'in_progress')
        FOR UPDATE
        `, [jobId, req.user.employeeId]);
        if (!assignedJob.rowCount) {
            await client.query("ROLLBACK");
            return res.status(403).json({
                success: false,
                message: "Continuous job is not available for submission.",
            });
        }
        const daily = await client.query(`
        SELECT id, status, TO_CHAR(work_date, 'YYYY-MM-DD') AS work_date
        FROM public.five_s_daily_submissions
        WHERE id = $1 AND job_id = $2
        FOR UPDATE
        `, [dailyId, jobId]);
        if (!daily.rowCount) {
            await client.query("ROLLBACK");
            return res.status(403).json({
                success: false,
                message: "Daily assignment is not available.",
            });
        }
        const record = daily.rows[0];
        if (!["pending", "rejected"].includes(record.status)) {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "This workday has already been submitted.",
            });
        }
        const today = await client.query(`
        SELECT TO_CHAR(
          (NOW() AT TIME ZONE 'Asia/Kolkata')::date,
          'YYYY-MM-DD'
        ) AS today
        `);
        if (record.work_date !== today.rows[0].today) {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "Daily evidence must be submitted on its scheduled workday.",
            });
        }
        await promises_1.default.mkdir(dir, { recursive: true });
        await promises_1.default.writeFile(node_path_1.default.join(dir, filename), req.file.buffer, { flag: "wx" });
        saved = true;
        const evidence = await client.query(`
        INSERT INTO public.five_s_evidence
          (
            job_id,
            daily_submission_id,
            submitted_by,
            filename,
            mime_type,
            file_size
          )
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id, created_at
        `, [
            jobId,
            dailyId,
            req.user.userId,
            filename,
            mime,
            req.file.size,
        ]);
        await client.query(`
        UPDATE public.five_s_daily_submissions
        SET
          status = 'submitted',
          submitted_at = NOW(),
          reviewed_at = NULL,
          reviewer_id = NULL,
          reviewer_comment = NULL,
          updated_at = NOW()
        WHERE id = $1
        `, [dailyId]);
        await client.query(`
        UPDATE public.five_s_jobs
        SET
          status = 'in_progress',
          started_at = COALESCE(started_at, NOW()),
          updated_at = NOW()
        WHERE id = $1
        `, [jobId]);
        await client.query(`
        INSERT INTO public.five_s_audit
          (
            job_id,
            actor_user_id,
            actor_username,
            action,
            details
          )
        VALUES ($1, $2, $3, 'daily_evidence_submitted', $4)
        `, [
            jobId,
            req.user.userId,
            req.user.username,
            `Daily submission ${dailyId}`,
        ]);
        await client.query("COMMIT");
        return res.status(201).json({
            success: true,
            evidence: evidence.rows[0],
            message: "Daily photo submitted successfully.",
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        if (saved) {
            await promises_1.default
                .unlink(node_path_1.default.join(dir, filename))
                .catch(() => { });
        }
        return fail(res, error);
    }
    finally {
        client.release();
    }
});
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
      WHERE e.id = $1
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
      WHERE id = $1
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
// PATCH /api/5s/jobs/:id/review
router.patch("/jobs/:id/review", (0, authMiddleware_1.requireRole)("admin"), async (req, res) => {
    if (!uuid.test(String(req.params.id))) {
        return res.status(400).json({
            success: false,
            message: "Invalid job ID.",
        });
    }
    const decision = req.body?.decision;
    const comment = safe(req.body?.comment, 2000);
    if (!["approved", "rejected"].includes(decision) ||
        (decision === "rejected" && !comment)) {
        return res.status(400).json({
            success: false,
            message: "Choose approve or reject; rejection requires a comment.",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        const result = await client.query(`
        UPDATE public.five_s_jobs
        SET
          status = $1,
          reviewed_at = NOW(),
          reviewer_id = $2,
          reviewer_comment = $3,
          updated_at = NOW()
        WHERE
          id = $4
          AND status = 'pending_review'
          AND schedule_type = 'single'
        RETURNING *
        `, [
            decision,
            req.user.userId,
            comment || null,
            req.params.id,
        ]);
        if (!result.rowCount) {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "This job is no longer pending review.",
            });
        }
        await client.query(`
        INSERT INTO public.five_s_audit
          (
            job_id,
            actor_user_id,
            actor_username,
            action,
            details
          )
        VALUES ($1, $2, $3, $4, $5)
        `, [
            req.params.id,
            req.user.userId,
            req.user.username,
            decision,
            comment,
        ]);
        await client.query("COMMIT");
        return res.json({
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
/**
 * PATCH /api/5s/jobs/:id/daily/:dailyId/review
 *
 * Admin approves or rejects one workday.
 */
router.patch("/jobs/:id/daily/:dailyId/review", (0, authMiddleware_1.requireRole)("admin"), async (req, res) => {
    const jobId = String(req.params.id);
    const dailyId = String(req.params.dailyId);
    if (!uuid.test(jobId) || !uuid.test(dailyId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid job or daily submission ID.",
        });
    }
    const decision = req.body?.decision;
    const comment = safe(req.body?.comment, 2000);
    if (decision !== "approved" &&
        decision !== "rejected") {
        return res.status(400).json({
            success: false,
            message: "Decision must be approved or rejected.",
        });
    }
    if (decision === "rejected" && !comment) {
        return res.status(400).json({
            success: false,
            message: "A comment is required when rejecting work.",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        const jobResult = await client.query(`
        SELECT id
        FROM public.five_s_jobs
        WHERE id = $1
          AND schedule_type = 'continuous'
        FOR UPDATE
        `, [jobId]);
        if (!jobResult.rowCount) {
            await client.query("ROLLBACK");
            return res.status(404).json({
                success: false,
                message: "Continuous job not found.",
            });
        }
        const dailyResult = await client.query(`
        SELECT id, status
        FROM public.five_s_daily_submissions
        WHERE id = $1
          AND job_id = $2
        FOR UPDATE
        `, [dailyId, jobId]);
        if (!dailyResult.rowCount) {
            await client.query("ROLLBACK");
            return res.status(404).json({
                success: false,
                message: "Daily submission not found.",
            });
        }
        if (dailyResult.rows[0].status !== "submitted") {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "Only submitted daily work can be reviewed.",
            });
        }
        await client.query(`
        UPDATE public.five_s_daily_submissions
        SET
          status = $1,
          reviewer_id = $2,
          reviewer_comment = $3,
          reviewed_at = NOW(),
          updated_at = NOW()
        WHERE id = $4
        `, [
            decision,
            req.user.userId,
            comment || null,
            dailyId,
        ]);
        const progress = await client.query(`
        SELECT
          COUNT(*)::integer AS total_days,
          COUNT(*) FILTER (
            WHERE status = 'approved'
          )::integer AS approved_days
        FROM public.five_s_daily_submissions
        WHERE job_id = $1
        `, [jobId]);
        const { total_days, approved_days } = progress.rows[0];
        const allApproved = total_days > 0 && total_days === approved_days;
        await client.query(`
        UPDATE public.five_s_jobs
        SET
          status = $1,
          reviewed_at = CASE
            WHEN $2 THEN NOW()
            ELSE NULL
          END,
          reviewer_id = CASE
            WHEN $2 THEN $3::uuid
            ELSE NULL
          END,
          updated_at = NOW()
        WHERE id = $4
        `, [
            allApproved ? "approved" : "in_progress",
            allApproved,
            req.user.userId,
            jobId,
        ]);
        await client.query(`
        INSERT INTO public.five_s_audit
          (
            job_id,
            actor_user_id,
            actor_username,
            action,
            details
          )
        VALUES ($1, $2, $3, $4, $5)
        `, [
            jobId,
            req.user.userId,
            req.user.username,
            `daily_${decision}`,
            JSON.stringify({
                daily_submission_id: dailyId,
                decision,
                comment,
            }),
        ]);
        await client.query("COMMIT");
        return res.json({
            success: true,
            message: allApproved
                ? "All working days approved. Job completed."
                : `Daily work ${decision} successfully.`,
            progress: {
                total_days,
                approved_days,
                completed: allApproved,
            },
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
exports.default = router;
