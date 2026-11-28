"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    throw new Error("JWT_SECRET is missing in backend/.env");
}
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// POST /api/auth/login
router.post("/login", async (req, res) => {
    try {
        const { username, password, expectedRole } = req.body;
        if (typeof username !== "string" ||
            typeof password !== "string" ||
            typeof expectedRole !== "string" ||
            !["admin", "employee"].includes(expectedRole) ||
            !username.trim() ||
            !password) {
            return res.status(400).json({
                success: false,
                message: "Username and password are required.",
            });
        }
        const result = await db_1.pool.query(`SELECT id, employee_id, username, password_hash, role, is_active
       FROM public.app_users
       WHERE LOWER(username) = LOWER($1)
       LIMIT 1`, [username.trim()]);
        if (result.rows.length === 0) {
            return res.status(401).json({
                success: false,
                message: "Invalid username or password.",
            });
        }
        const user = result.rows[0];
        if (user.role !== expectedRole) {
            return res.status(403).json({
                success: false,
                message: `This account is not registered for ${expectedRole} login.`,
            });
        }
        if (!user.is_active) {
            return res.status(403).json({
                success: false,
                message: "This account is inactive. Contact the admin.",
            });
        }
        if (!["admin", "employee"].includes(user.role)) {
            return res.status(403).json({
                success: false,
                message: "Invalid account role.",
            });
        }
        if (user.role === "employee" && !user.employee_id) {
            return res.status(403).json({
                success: false,
                message: "This employee account is not linked to an employee.",
            });
        }
        const passwordMatches = await bcryptjs_1.default.compare(password, user.password_hash);
        if (!passwordMatches) {
            return res.status(401).json({
                success: false,
                message: "Invalid username or password.",
            });
        }
        const tokenPayload = {
            userId: user.id,
            username: user.username,
            role: user.role,
            employeeId: user.employee_id ?? null,
        };
        const token = jsonwebtoken_1.default.sign(tokenPayload, JWT_SECRET, {
            expiresIn: "8h",
        });
        return res.status(200).json({
            success: true,
            message: "Login successful.",
            token,
            user: {
                id: user.id,
                username: user.username,
                role: user.role,
                employeeId: user.employee_id ?? null,
            },
        });
    }
    catch (error) {
        console.error("Login error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to log in.",
        });
    }
});
// GET /api/auth/me
router.get("/me", authMiddleware_1.authenticateToken, (req, res) => {
    return res.json({
        success: true,
        user: req.user,
    });
});
// GET /api/auth/users - Admin only
router.get("/users", authMiddleware_1.authenticateToken, (0, authMiddleware_1.requireRole)("admin"), async (_req, res) => {
    try {
        const result = await db_1.pool.query(`SELECT id, employee_id, username, role, is_active, created_at
         FROM public.app_users
         WHERE role = 'employee'
         ORDER BY created_at DESC`);
        return res.status(200).json({
            success: true,
            users: result.rows,
        });
    }
    catch (error) {
        console.error("Get accounts error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve employee accounts.",
        });
    }
});
// POST /api/auth/users - Create employee account
router.post("/users", authMiddleware_1.authenticateToken, (0, authMiddleware_1.requireRole)("admin"), async (req, res) => {
    try {
        const { employeeId, username, password } = req.body;
        if (typeof employeeId !== "string" ||
            !UUID_REGEX.test(employeeId) ||
            typeof username !== "string" ||
            !username.trim() ||
            typeof password !== "string" ||
            password.length < 12) {
            return res.status(400).json({
                success: false,
                message: "Valid employee ID, username, and password of at least 12 characters are required.",
            });
        }
        const employeeResult = await db_1.pool.query(`SELECT id FROM public.employees WHERE id = $1 LIMIT 1`, [employeeId]);
        if (employeeResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Employee not found.",
            });
        }
        const passwordHash = await bcryptjs_1.default.hash(password, 12);
        const result = await db_1.pool.query(`INSERT INTO public.app_users
           (employee_id, username, password_hash, role, is_active)
         VALUES ($1, $2, $3, 'employee', TRUE)
         RETURNING id, employee_id, username, role, is_active, created_at`, [employeeId, username.trim(), passwordHash]);
        return res.status(201).json({
            success: true,
            message: "Employee login account created successfully.",
            user: result.rows[0],
        });
    }
    catch (error) {
        console.error("Create account error:", error);
        if (error.code === "23505") {
            return res.status(409).json({
                success: false,
                message: "This username or employee already has a login account.",
            });
        }
        return res.status(500).json({
            success: false,
            message: "Unable to create employee login account.",
        });
    }
});
// PATCH /api/auth/users/:id/status - Admin only
router.patch("/users/:id/status", authMiddleware_1.authenticateToken, (0, authMiddleware_1.requireRole)("admin"), async (req, res) => {
    try {
        const id = req.params.id;
        const { isActive } = req.body;
        if (typeof id !== "string" || !UUID_REGEX.test(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid account ID.",
            });
        }
        if (typeof isActive !== "boolean") {
            return res.status(400).json({
                success: false,
                message: "isActive must be true or false.",
            });
        }
        const result = await db_1.pool.query(`UPDATE public.app_users
         SET is_active = $1, updated_at = NOW()
         WHERE id = $2 AND role = 'employee'
         RETURNING id, employee_id, username, role, is_active`, [isActive, id]);
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Employee login account not found.",
            });
        }
        return res.status(200).json({
            success: true,
            message: isActive
                ? "Employee account activated successfully."
                : "Employee account deactivated successfully.",
            user: result.rows[0],
        });
    }
    catch (error) {
        console.error("Update account status error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to update employee account status.",
        });
    }
});
// DELETE /api/auth/users/:id - Admin only. Removes login access, not employee records.
router.delete("/users/:id", authMiddleware_1.authenticateToken, (0, authMiddleware_1.requireRole)("admin"), async (req, res) => {
    const id = req.params.id;
    if (typeof id !== "string" || !UUID_REGEX.test(id)) {
        return res.status(400).json({ success: false, message: "Invalid account ID." });
    }
    try {
        const result = await db_1.pool.query(`DELETE FROM public.app_users
         WHERE id = $1 AND role = 'employee'
         RETURNING id, username`, [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Employee login account not found." });
        }
        return res.json({ success: true, message: `Login account ${result.rows[0].username} deleted successfully.` });
    }
    catch (error) {
        console.error("Delete employee account error:", error);
        const dbError = error;
        if (dbError.code === "23503") {
            return res.status(409).json({
                success: false,
                message: "This login account is referenced by other records and cannot be deleted safely. Deactivate it instead."
            });
        }
        return res.status(500).json({ success: false, message: "Unable to delete employee login account." });
    }
});
// PATCH /api/auth/change-password
// Employee or admin changes their own password.
router.patch("/change-password", authMiddleware_1.authenticateToken, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        if (typeof currentPassword !== "string" ||
            typeof newPassword !== "string" ||
            !currentPassword ||
            newPassword.length < 12) {
            return res.status(400).json({
                success: false,
                message: "Current password and a new password of at least 12 characters are required.",
            });
        }
        const result = await db_1.pool.query(`SELECT password_hash
         FROM public.app_users
         WHERE id = $1
         LIMIT 1`, [req.user.userId]);
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Account not found.",
            });
        }
        const passwordMatches = await bcryptjs_1.default.compare(currentPassword, result.rows[0].password_hash);
        if (!passwordMatches) {
            return res.status(400).json({
                success: false,
                message: "Current password is incorrect.",
            });
        }
        const newPasswordHash = await bcryptjs_1.default.hash(newPassword, 12);
        await db_1.pool.query(`UPDATE public.app_users
         SET password_hash = $1,
             updated_at = NOW()
         WHERE id = $2`, [newPasswordHash, req.user.userId]);
        return res.status(200).json({
            success: true,
            message: "Password changed successfully. Please log in again.",
        });
    }
    catch (error) {
        console.error("Change password error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to change password.",
        });
    }
});
// PATCH /api/auth/users/:id/reset-password
// Admin resets an employee's password.
router.patch("/users/:id/reset-password", authMiddleware_1.authenticateToken, (0, authMiddleware_1.requireRole)("admin"), async (req, res) => {
    try {
        const id = req.params.id;
        const { newPassword } = req.body;
        if (typeof id !== "string" || !UUID_REGEX.test(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid account ID.",
            });
        }
        if (typeof newPassword !== "string" ||
            newPassword.length < 12) {
            return res.status(400).json({
                success: false,
                message: "New password must contain at least 12 characters.",
            });
        }
        const passwordHash = await bcryptjs_1.default.hash(newPassword, 12);
        const result = await db_1.pool.query(`UPDATE public.app_users
         SET password_hash = $1,
             updated_at = NOW()
         WHERE id = $2
           AND role = 'employee'
         RETURNING id, username, employee_id, role, is_active`, [passwordHash, id]);
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Employee account not found.",
            });
        }
        return res.status(200).json({
            success: true,
            message: "Employee password reset successfully.",
            user: result.rows[0],
        });
    }
    catch (error) {
        console.error("Reset password error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to reset employee password.",
        });
    }
});
exports.default = router;
