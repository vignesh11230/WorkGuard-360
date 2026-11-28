"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const node_path_1 = __importDefault(require("node:path"));
const node_fs_1 = __importDefault(require("node:fs"));
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
const profilePhotoDirectory = node_path_1.default.join(process.cwd(), "uploads", "profile-photos");
node_fs_1.default.mkdirSync(profilePhotoDirectory, { recursive: true });
const photoStorage = multer_1.default.diskStorage({
    destination: (_req, _file, callback) => callback(null, profilePhotoDirectory),
    filename: (_req, file, callback) => {
        const extension = node_path_1.default.extname(file.originalname).toLowerCase();
        const safeExtension = [".jpg", ".jpeg", ".png", ".webp"].includes(extension) ? extension : ".jpg";
        callback(null, `profile-${Date.now()}-${Math.round(Math.random() * 1e9)}${safeExtension}`);
    },
});
const uploadProfilePhoto = (0, multer_1.default)({
    storage: photoStorage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, callback) => {
        const allowed = ["image/jpeg", "image/png", "image/webp"];
        if (allowed.includes(file.mimetype)) {
            callback(null, true);
        }
        else {
            callback(null, false);
        }
    },
});
// Publicly serve profile images; only the authenticated upload route can change them.
router.use("/uploads/profile-photos", (0, express_1.static)(profilePhotoDirectory));
const VALID_STATUSES = ["active", "on_leave", "inactive"];
function isValidStatus(value) {
    return (typeof value === "string" &&
        VALID_STATUSES.includes(value));
}
function cleanText(value) {
    if (typeof value !== "string")
        return null;
    return value.trim() || null;
}
function isValidDate(value) {
    if (typeof value !== "string" || !value.trim())
        return false;
    return /^\d{4}-\d{2}-\d{2}$/.test(value);
}
// All employee routes require authentication.
router.use(authMiddleware_1.authenticateToken);
// Upload or replace the authenticated employee's own profile photo.
// Administrators may upload a photo for any employee.
router.post("/:id/photo", uploadProfilePhoto.single("photo"), async (req, res) => {
    const { id } = req.params;
    const isOwnEmployee = req.user?.role === "employee" && String(req.user.employeeId) === id;
    const isAdmin = req.user?.role === "admin";
    if (!isOwnEmployee && !isAdmin) {
        if (req.file)
            node_fs_1.default.unlinkSync(req.file.path);
        return res.status(403).json({ success: false, message: "You can upload a photo only for your own profile." });
    }
    if (!req.file) {
        return res.status(400).json({ success: false, message: "Please select a photo to upload." });
    }
    const photoUrl = `/api/employees/uploads/profile-photos/${req.file.filename}`;
    try {
        const previous = await db_1.pool.query("SELECT profile_photo_url FROM public.employees WHERE id = $1", [id]);
        if (previous.rows.length === 0) {
            node_fs_1.default.unlinkSync(req.file.path);
            return res.status(404).json({ success: false, message: "Employee not found." });
        }
        const result = await db_1.pool.query(`UPDATE public.employees
       SET profile_photo_url = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING *`, [photoUrl, id]);
        const oldUrl = previous.rows[0].profile_photo_url;
        if (oldUrl && oldUrl.startsWith("/api/employees/uploads/profile-photos/")) {
            const oldPath = node_path_1.default.join(profilePhotoDirectory, node_path_1.default.basename(oldUrl));
            if (oldPath !== req.file.path && node_fs_1.default.existsSync(oldPath))
                node_fs_1.default.unlinkSync(oldPath);
        }
        return res.json({ success: true, message: "Profile photo uploaded.", employee: result.rows[0] });
    }
    catch (error) {
        if (req.file && node_fs_1.default.existsSync(req.file.path))
            node_fs_1.default.unlinkSync(req.file.path);
        console.error("Profile photo upload error:", error);
        return res.status(500).json({ success: false, message: "Unable to save profile photo." });
    }
});
// GET: Admin fetches all employees.
// Employee fetches only their own profile.
router.get("/", async (req, res) => {
    try {
        if (req.user?.role === "admin") {
            const result = await db_1.pool.query(`
        SELECT *
        FROM public.employees
        ORDER BY created_at DESC
      `);
            return res.json({
                success: true,
                employees: result.rows,
            });
        }
        if (req.user?.role === "employee" && req.user.employeeId) {
            const result = await db_1.pool.query(`SELECT *
         FROM public.employees
         WHERE id = $1`, [req.user.employeeId]);
            if (result.rows.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Employee profile not found.",
                });
            }
            return res.json({
                success: true,
                employees: result.rows,
            });
        }
        return res.status(403).json({
            success: false,
            message: "Access denied.",
        });
    }
    catch (error) {
        console.error("Error fetching employees:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch employees.",
        });
    }
});
// Employee self-service: personal and contact details only.
// Username, employee code and employment fields are not editable here.
const EMPLOYEE_SELF_EDIT_FIELDS = [
    "first_name",
    "middle_name",
    "last_name",
    "preferred_name",
    "date_of_birth",
    "age",
    "gender_identity",
    "marital_status",
    "email",
    "phone",
    "alternate_phone",
    "personal_email",
    "work_email",
    "current_address",
    "permanent_address",
    "emergency_contact_name",
    "emergency_contact_relationship",
    "emergency_contact_phone",
];
router.put("/:id/profile", async (req, res) => {
    const { id } = req.params;
    if (req.user?.role !== "employee" || String(req.user.employeeId) !== id) {
        return res.status(403).json({
            success: false,
            message: "You can update only your own personal profile details.",
        });
    }
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({ success: false, message: "Invalid profile data." });
    }
    // Reject protected or unexpected fields rather than silently ignoring them.
    const submittedFields = Object.keys(body);
    const forbiddenFields = submittedFields.filter((field) => !EMPLOYEE_SELF_EDIT_FIELDS.includes(field));
    if (forbiddenFields.length > 0) {
        return res.status(403).json({
            success: false,
            message: `You cannot edit: ${forbiddenFields.join(", ")}.`,
        });
    }
    const fields = EMPLOYEE_SELF_EDIT_FIELDS.filter((field) => Object.prototype.hasOwnProperty.call(body, field));
    if (fields.length === 0) {
        return res.status(400).json({
            success: false,
            message: "No editable profile details were provided.",
        });
    }
    if (body.date_of_birth !== undefined &&
        body.date_of_birth !== null &&
        body.date_of_birth !== "" &&
        !isValidDate(body.date_of_birth)) {
        return res.status(400).json({
            success: false,
            message: "Date of birth must use YYYY-MM-DD format.",
        });
    }
    for (const field of fields) {
        const value = body[field];
        if (field === "age") {
            if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 120) {
                return res.status(400).json({
                    success: false,
                    message: "Age must be a whole number between 0 and 120.",
                });
            }
        }
        else if (value !== null && typeof value !== "string") {
            return res.status(400).json({
                success: false,
                message: `Invalid value for ${field}.`,
            });
        }
    }
    if (Object.prototype.hasOwnProperty.call(body, "first_name") &&
        (typeof body.first_name !== "string" || !body.first_name.trim())) {
        return res.status(400).json({
            success: false,
            message: "First name is required.",
        });
    }
    try {
        const values = [];
        const assignments = fields.map((field, index) => {
            const rawValue = body[field];
            values.push(field === "age"
                ? rawValue
                : typeof rawValue === "string" ? (rawValue.trim() || null) : null);
            return `"${field}" = $${index + 1}`;
        });
        values.push(id);
        const result = await db_1.pool.query(`UPDATE public.employees
       SET ${assignments.join(", ")},
           updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING *`, values);
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Employee profile not found.",
            });
        }
        return res.json({
            success: true,
            message: "Your profile details were updated successfully.",
            employee: result.rows[0],
        });
    }
    catch (error) {
        console.error("Employee self-profile update error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to update your profile details.",
        });
    }
});
// All routes below are restricted to Admin.
router.use((0, authMiddleware_1.requireRole)("admin"));
// Allowed employee database fields for create/update.
const PROFILE_FIELDS = [
    "employee_code",
    "first_name",
    "middle_name",
    "last_name",
    "preferred_name",
    "date_of_birth",
    "gender_identity",
    "marital_status",
    "email",
    "phone",
    "alternate_phone",
    "personal_email",
    "work_email",
    "current_address",
    "permanent_address",
    "emergency_contact_name",
    "emergency_contact_relationship",
    "emergency_contact_phone",
    "department",
    "team",
    "job_title",
    "reporting_manager",
    "date_of_joining",
    "work_location",
    "work_timezone",
    "employment_type",
    "employment_status",
];
function hasOwnField(body, field) {
    return Object.prototype.hasOwnProperty.call(body, field);
}
function getFieldValue(field, value) {
    if (field === "date_of_joining" || field === "date_of_birth") {
        return typeof value === "string" && value.trim()
            ? value.trim()
            : null;
    }
    if (field === "employment_status") {
        return typeof value === "string" ? value : null;
    }
    return cleanText(value);
}
// POST: Add a new employee.
router.post("/", async (req, res) => {
    const body = req.body;
    if (typeof body.employee_code !== "string" ||
        !body.employee_code.trim() ||
        typeof body.first_name !== "string" ||
        !body.first_name.trim() ||
        !isValidDate(body.date_of_joining)) {
        return res.status(400).json({
            success: false,
            message: "Employee code, first name, and a valid joining date are required.",
        });
    }
    if (body.date_of_birth !== undefined &&
        body.date_of_birth !== null &&
        body.date_of_birth !== "" &&
        !isValidDate(body.date_of_birth)) {
        return res.status(400).json({
            success: false,
            message: "Invalid date of birth.",
        });
    }
    if (body.employment_status !== undefined &&
        !isValidStatus(body.employment_status)) {
        return res.status(400).json({
            success: false,
            message: "Invalid employment status.",
        });
    }
    try {
        const fields = PROFILE_FIELDS.filter((field) => hasOwnField(body, field));
        if (!fields.includes("employment_status")) {
            fields.push("employment_status");
        }
        const columns = fields.map((field) => `"${field}"`).join(", ");
        const values = fields.map((field) => field === "employment_status" && body.employment_status === undefined
            ? "active"
            : getFieldValue(field, body[field]));
        const placeholders = values
            .map((_, index) => `$${index + 1}`)
            .join(", ");
        const result = await db_1.pool.query(`INSERT INTO public.employees (${columns})
       VALUES (${placeholders})
       RETURNING *`, values);
        return res.status(201).json({
            success: true,
            message: "Employee added successfully.",
            employee: result.rows[0],
        });
    }
    catch (error) {
        console.error("Error adding employee:", error);
        const dbError = error;
        if (dbError.code === "23505") {
            return res.status(409).json({
                success: false,
                message: "This employee code already exists.",
            });
        }
        return res.status(500).json({
            success: false,
            message: "Failed to add employee.",
        });
    }
});
// PUT: Update employee details.
// Only fields supplied in the request are updated.
router.put("/:id", async (req, res) => {
    const { id } = req.params;
    const body = req.body;
    if (typeof body.employee_code !== "string" ||
        !body.employee_code.trim() ||
        typeof body.first_name !== "string" ||
        !body.first_name.trim() ||
        !isValidDate(body.date_of_joining)) {
        return res.status(400).json({
            success: false,
            message: "Employee code, first name, and a valid joining date are required.",
        });
    }
    if (body.date_of_birth !== undefined &&
        body.date_of_birth !== null &&
        body.date_of_birth !== "" &&
        !isValidDate(body.date_of_birth)) {
        return res.status(400).json({
            success: false,
            message: "Invalid date of birth.",
        });
    }
    if (body.employment_status !== undefined &&
        !isValidStatus(body.employment_status)) {
        return res.status(400).json({
            success: false,
            message: "Invalid employment status.",
        });
    }
    try {
        const fields = PROFILE_FIELDS.filter((field) => hasOwnField(body, field));
        if (fields.length === 0) {
            return res.status(400).json({
                success: false,
                message: "No employee details were provided.",
            });
        }
        const values = [];
        const assignments = fields.map((field, index) => {
            values.push(getFieldValue(field, body[field]));
            return `"${field}" = $${index + 1}`;
        });
        values.push(id);
        const result = await db_1.pool.query(`UPDATE public.employees
       SET ${assignments.join(", ")},
           updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING *`, values);
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Employee not found.",
            });
        }
        return res.json({
            success: true,
            message: "Employee updated successfully.",
            employee: result.rows[0],
        });
    }
    catch (error) {
        console.error("Error updating employee:", error);
        const dbError = error;
        if (dbError.code === "23505") {
            return res.status(409).json({
                success: false,
                message: "This employee code already exists.",
            });
        }
        return res.status(500).json({
            success: false,
            message: "Failed to update employee.",
        });
    }
});
// PATCH: Change employee status.
router.patch("/:id/status", async (req, res) => {
    const { id } = req.params;
    const { employment_status } = req.body;
    if (!isValidStatus(employment_status)) {
        return res.status(400).json({
            success: false,
            message: "Status must be active, on_leave, or inactive.",
        });
    }
    try {
        const result = await db_1.pool.query(`UPDATE public.employees
       SET employment_status = $1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING *`, [employment_status, id]);
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Employee not found.",
            });
        }
        return res.json({
            success: true,
            message: "Employee status updated successfully.",
            employee: result.rows[0],
        });
    }
    catch (error) {
        console.error("Error updating employee status:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update employee status.",
        });
    }
});
// DELETE: Permanently remove an employee and their linked records.
// Admin-only: requireRole("admin") is applied above.
router.delete("/:id", async (req, res) => {
    const { id } = req.params;
    if (req.body?.confirmation !== "DELETE") {
        return res.status(400).json({
            success: false,
            message: "Type DELETE to confirm permanent removal.",
        });
    }
    if (String(req.user?.employeeId ?? "") === id) {
        return res.status(403).json({
            success: false,
            message: "You cannot delete your own employee record while signed in.",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        const employee = await client.query("SELECT id FROM public.employees WHERE id = $1 FOR UPDATE", [id]);
        if (employee.rowCount === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, message: "Employee not found." });
        }
        // Preserve other employees' requests reviewed by the deleted account.
        // The reviewer reference must be cleared before deleting app_users.
        const regularizations = await client.query("SELECT to_regclass('public.attendance_regularizations') AS table_name");
        if (regularizations.rows[0].table_name) {
            await client.query(`UPDATE public.attendance_regularizations
         SET reviewed_by = NULL
         WHERE reviewed_by IN (
           SELECT id FROM public.app_users WHERE employee_id = $1
         ) AND employee_id <> $1`, [id]);
            await client.query("DELETE FROM public.attendance_regularizations WHERE employee_id = $1", [id]);
        }
        // Remove employee-owned attendance and leave records.
        await client.query("DELETE FROM public.attendance_breaks WHERE employee_id = $1", [id]);
        await client.query("DELETE FROM public.attendance WHERE employee_id = $1", [id]);
        await client.query("DELETE FROM public.leave_requests WHERE employee_id = $1", [id]);
        await client.query("DELETE FROM public.leave_balances WHERE employee_id = $1", [id]);
        // Delete records referencing login accounts before deleting the accounts.
        await client.query(`DELETE FROM public.notifications
       WHERE user_id IN (SELECT id FROM public.app_users WHERE employee_id = $1)`, [id]);
        await client.query(`DELETE FROM public.password_reset_otps
       WHERE user_id IN (SELECT id FROM public.app_users WHERE employee_id = $1)`, [id]);
        await client.query("DELETE FROM public.app_users WHERE employee_id = $1", [id]);
        const deleted = await client.query("DELETE FROM public.employees WHERE id = $1 RETURNING id", [id]);
        if (deleted.rowCount !== 1) {
            throw new Error("Employee disappeared during deletion.");
        }
        await client.query("COMMIT");
        return res.json({
            success: true,
            message: "Employee and linked records permanently deleted.",
        });
    }
    catch (error) {
        try {
            await client.query("ROLLBACK");
        }
        catch (rollbackError) {
            console.error("Employee deletion rollback failed:", rollbackError);
        }
        console.error("Permanent employee deletion failed:", error);
        const dbError = error;
        if (dbError.code === "23503" || dbError.code === "23502") {
            return res.status(409).json({
                success: false,
                message: "A linked record prevents deletion. No changes were saved. Check the backend terminal for the constraint name.",
            });
        }
        return res.status(500).json({
            success: false,
            message: "Deletion failed. All database changes were rolled back.",
        });
    }
    finally {
        client.release();
    }
});
exports.default = router;
