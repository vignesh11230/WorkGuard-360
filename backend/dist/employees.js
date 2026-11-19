"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
const VALID_STATUSES = ["active", "on_leave", "inactive"];
function isValidStatus(value) {
    return (typeof value === "string" &&
        VALID_STATUSES.includes(value));
}
// All employee routes require authentication.
router.use(authMiddleware_1.authenticateToken);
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
// All routes below are restricted to Admin.
router.use((0, authMiddleware_1.requireRole)("admin"));
// POST: Add a new employee.
router.post("/", async (req, res) => {
    const { employee_code, first_name, last_name, email, phone, department, job_title, date_of_joining, employment_status, } = req.body;
    if (typeof employee_code !== "string" ||
        !employee_code.trim() ||
        typeof first_name !== "string" ||
        !first_name.trim() ||
        !date_of_joining) {
        return res.status(400).json({
            success: false,
            message: "Employee code, first name, and joining date are required.",
        });
    }
    if (employment_status !== undefined &&
        !isValidStatus(employment_status)) {
        return res.status(400).json({
            success: false,
            message: "Invalid employment status.",
        });
    }
    try {
        const result = await db_1.pool.query(`INSERT INTO public.employees (
        employee_code,
        first_name,
        last_name,
        email,
        phone,
        department,
        job_title,
        date_of_joining,
        employment_status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *`, [
            employee_code.trim(),
            first_name.trim(),
            last_name?.trim() || null,
            email?.trim() || null,
            phone?.trim() || null,
            department?.trim() || null,
            job_title?.trim() || null,
            date_of_joining,
            employment_status ?? "active",
        ]);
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
router.put("/:id", async (req, res) => {
    const { id } = req.params;
    const { employee_code, first_name, last_name, email, phone, department, job_title, date_of_joining, employment_status, } = req.body;
    if (typeof employee_code !== "string" ||
        !employee_code.trim() ||
        typeof first_name !== "string" ||
        !first_name.trim() ||
        !date_of_joining) {
        return res.status(400).json({
            success: false,
            message: "Employee code, first name, and joining date are required.",
        });
    }
    if (employment_status !== undefined &&
        !isValidStatus(employment_status)) {
        return res.status(400).json({
            success: false,
            message: "Invalid employment status.",
        });
    }
    try {
        const result = await db_1.pool.query(`UPDATE public.employees
       SET employee_code = $1,
           first_name = $2,
           last_name = $3,
           email = $4,
           phone = $5,
           department = $6,
           job_title = $7,
           date_of_joining = $8,
           employment_status = COALESCE($9, employment_status),
           updated_at = NOW()
       WHERE id = $10
       RETURNING *`, [
            employee_code.trim(),
            first_name.trim(),
            last_name?.trim() || null,
            email?.trim() || null,
            phone?.trim() || null,
            department?.trim() || null,
            job_title?.trim() || null,
            date_of_joining,
            employment_status ?? null,
            id,
        ]);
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
// DELETE: Remove an employee.
router.delete("/:id", async (req, res) => {
    try {
        const { id } = req.params;
        const result = await db_1.pool.query(`DELETE FROM public.employees
       WHERE id = $1
       RETURNING id`, [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Employee not found.",
            });
        }
        return res.json({
            success: true,
            message: "Employee deleted successfully.",
        });
    }
    catch (error) {
        console.error("Error deleting employee:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to delete employee.",
        });
    }
});
exports.default = router;
