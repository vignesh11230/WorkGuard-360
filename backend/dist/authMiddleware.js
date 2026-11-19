"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireRole = exports.authenticateToken = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const db_1 = require("./db");
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    throw new Error("JWT_SECRET is missing in backend/.env");
}
// Verify JWT and check the account's current database status.
const authenticateToken = async (req, res, next) => {
    const authorization = req.headers.authorization;
    if (!authorization || !authorization.startsWith("Bearer ")) {
        res.status(401).json({
            success: false,
            message: "Authentication token is required.",
        });
        return;
    }
    const token = authorization.split(" ")[1];
    try {
        const decoded = jsonwebtoken_1.default.verify(token, JWT_SECRET);
        if (typeof decoded === "string" ||
            !decoded.userId ||
            !decoded.username ||
            !["admin", "employee"].includes(decoded.role)) {
            res.status(401).json({
                success: false,
                message: "Invalid authentication token.",
            });
            return;
        }
        // Check the latest account status in PostgreSQL.
        const result = await db_1.pool.query(`SELECT
         id,
         username,
         role,
         employee_id,
         is_active
       FROM public.app_users
       WHERE id = $1
       LIMIT 1`, [decoded.userId]);
        if (result.rows.length === 0) {
            res.status(401).json({
                success: false,
                message: "Account not found. Please log in again.",
            });
            return;
        }
        const account = result.rows[0];
        if (!account.is_active) {
            res.status(403).json({
                success: false,
                message: "Your account has been deactivated. Contact the admin.",
            });
            return;
        }
        // Ensure the token still matches the account's current role and identity.
        if (account.role !== decoded.role ||
            account.username !== decoded.username ||
            (account.employee_id ?? null) !==
                (decoded.employeeId ?? null)) {
            res.status(401).json({
                success: false,
                message: "Account information changed. Please log in again.",
            });
            return;
        }
        req.user = {
            ...decoded,
            userId: account.id,
            username: account.username,
            role: account.role,
            employeeId: account.employee_id ?? null,
        };
        next();
    }
    catch (error) {
        if (error instanceof jsonwebtoken_1.default.JsonWebTokenError) {
            res.status(401).json({
                success: false,
                message: "Invalid or expired authentication token.",
            });
            return;
        }
        console.error("Authentication error:", error);
        res.status(503).json({
            success: false,
            message: "Unable to verify account status. Please try again.",
        });
    }
};
exports.authenticateToken = authenticateToken;
// Restrict APIs according to user role.
const requireRole = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user) {
            res.status(401).json({
                success: false,
                message: "Please log in first.",
            });
            return;
        }
        if (!allowedRoles.includes(req.user.role)) {
            res.status(403).json({
                success: false,
                message: "You do not have permission to access this resource.",
            });
            return;
        }
        next();
    };
};
exports.requireRole = requireRole;
