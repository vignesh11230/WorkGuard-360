
import { Request, Response, NextFunction } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { pool } from "./db";

export type UserRole = "admin" | "employee";

export interface AuthUser extends JwtPayload {
  userId: string;
  username: string;
  role: UserRole;
  employeeId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error("JWT_SECRET is missing in backend/.env");
}

// Verify JWT and check the account's current database status.
export const authenticateToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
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
    const decoded = jwt.verify(token, JWT_SECRET);

    if (
      typeof decoded === "string" ||
      !decoded.userId ||
      !decoded.username ||
      !["admin", "employee"].includes(decoded.role as string)
    ) {
      res.status(401).json({
        success: false,
        message: "Invalid authentication token.",
      });
      return;
    }

    // Check the latest account status in PostgreSQL.
    const result = await pool.query(
      `SELECT
         id,
         username,
         role,
         employee_id,
         is_active
       FROM public.app_users
       WHERE id = $1
       LIMIT 1`,
      [decoded.userId]
    );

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
    if (
      account.role !== decoded.role ||
      account.username !== decoded.username ||
      (account.employee_id ?? null) !==
        (decoded.employeeId ?? null)
    ) {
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
      role: account.role as UserRole,
      employeeId: account.employee_id ?? null,
    } as AuthUser;

    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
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

// Restrict APIs according to user role.
export const requireRole = (...allowedRoles: UserRole[]) => {
  return (
    req: Request,
    res: Response,
    next: NextFunction
  ): void => {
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
