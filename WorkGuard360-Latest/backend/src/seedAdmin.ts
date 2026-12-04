
import { Router, type Request, type Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { pool } from "./db";
import {
  authenticateToken,
  requireRole,
  type AuthUser,
} from "./authMiddleware";

const router = Router();

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error("JWT_SECRET is missing in backend/.env");
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /api/auth/login
router.post("/login", async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body;

    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      !username.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required.",
      });
    }

    const result = await pool.query(
      `SELECT
         id,
         employee_id,
         username,
         password_hash,
         role,
         is_active
       FROM public.app_users
       WHERE LOWER(username) = LOWER($1)
       LIMIT 1`,
      [username.trim()]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password.",
      });
    }

    const user = result.rows[0];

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

    const passwordMatches = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password.",
      });
    }

    const tokenPayload: AuthUser = {
      userId: user.id,
      username: user.username,
      role: user.role,
      employeeId: user.employee_id ?? null,
    };

    const token = jwt.sign(tokenPayload, JWT_SECRET, {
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
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to log in.",
    });
  }
});

// GET /api/auth/me
router.get(
  "/me",
  authenticateToken,
  (req: Request, res: Response) => {
    return res.json({
      success: true,
      user: req.user,
    });
  }
);

// GET /api/auth/users
// Admin can view employee login accounts.
router.get(
  "/users",
  authenticateToken,
  requireRole("admin"),
  async (_req: Request, res: Response) => {
    try {
      const result = await pool.query(
        `SELECT
           id,
           employee_id,
           username,
           role,
           is_active,
           created_at
         FROM public.app_users
         WHERE role = 'employee'
         ORDER BY created_at DESC`
      );

      return res.status(200).json({
        success: true,
        users: result.rows,
      });
    } catch (error) {
      console.error("Get user accounts error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to retrieve employee accounts.",
      });
    }
  }
);

// POST /api/auth/users
// Admin creates a login account for an existing employee.
router.post(
  "/users",
  authenticateToken,
  requireRole("admin"),
  async (req: Request, res: Response) => {
    try {
      const { employeeId, username, password } = req.body;

      if (
        typeof employeeId !== "string" ||
        !UUID_REGEX.test(employeeId) ||
        typeof username !== "string" ||
        !username.trim() ||
        typeof password !== "string" ||
        password.length < 12
      ) {
        return res.status(400).json({
          success: false,
          message:
            "A valid employee ID, username, and password of at least 12 characters are required.",
        });
      }

      const employeeResult = await pool.query(
        `SELECT id
         FROM public.employees
         WHERE id = $1
         LIMIT 1`,
        [employeeId]
      );

      if (employeeResult.rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Employee not found.",
        });
      }

      const passwordHash = await bcrypt.hash(password, 12);

      const result = await pool.query(
        `INSERT INTO public.app_users
           (employee_id, username, password_hash, role, is_active)
         VALUES ($1, $2, $3, 'employee', TRUE)
         RETURNING id, employee_id, username, role, is_active, created_at`,
        [employeeId, username.trim(), passwordHash]
      );

      return res.status(201).json({
        success: true,
        message: "Employee login account created successfully.",
        user: result.rows[0],
      });
    } catch (error: any) {
      console.error("Create employee account error:", error);

      if (error.code === "23505") {
        return res.status(409).json({
          success: false,
          message:
            "This username or employee already has a login account.",
        });
      }

      return res.status(500).json({
        success: false,
        message: "Unable to create employee login account.",
      });
    }
  }
);

// PATCH /api/auth/users/:id/status
// Admin activates or deactivates an employee login account.
router.patch(
  "/users/:id/status",
  authenticateToken,
  requireRole("admin"),
  async (req: Request, res: Response) => {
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

      const result = await pool.query(
        `UPDATE public.app_users
         SET is_active = $1,
             updated_at = NOW()
         WHERE id = $2
           AND role = 'employee'
         RETURNING id, employee_id, username, role, is_active`,
        [isActive, id]
      );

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
    } catch (error) {
      console.error("Update account status error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to update employee account status.",
      });
    }
  }
);

export default router;
