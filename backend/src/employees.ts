
import { Router, static as serveStatic } from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { pool } from "./db";
import {
  authenticateToken,
  requireRole,
} from "./authMiddleware";

const router = Router();

const profilePhotoDirectory = path.join(process.cwd(), "uploads", "profile-photos");
fs.mkdirSync(profilePhotoDirectory, { recursive: true });

const photoStorage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, profilePhotoDirectory),
  filename: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const safeExtension = [".jpg", ".jpeg", ".png", ".webp"].includes(extension) ? extension : ".jpg";
    callback(null, `profile-${Date.now()}-${Math.round(Math.random() * 1e9)}${safeExtension}`);
  },
});

const uploadProfilePhoto = multer({
  storage: photoStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    callback(allowed.includes(file.mimetype) ? null : new Error("Only JPG, PNG, and WEBP images are allowed."), allowed.includes(file.mimetype));
  },
});

// Publicly serve profile images; only the authenticated upload route can change them.
router.use("/uploads/profile-photos", serveStatic(profilePhotoDirectory));

const VALID_STATUSES = ["active", "on_leave", "inactive"] as const;

type EmploymentStatus = (typeof VALID_STATUSES)[number];

function isValidStatus(value: unknown): value is EmploymentStatus {
  return (
    typeof value === "string" &&
    VALID_STATUSES.includes(value as EmploymentStatus)
  );
}

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim() || null;
}

function isValidDate(value: unknown): boolean {
  if (typeof value !== "string" || !value.trim()) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

// All employee routes require authentication.
router.use(authenticateToken);

// Upload or replace the authenticated employee's own profile photo.
// Administrators may upload a photo for any employee.
router.post("/:id/photo", uploadProfilePhoto.single("photo"), async (req, res) => {
  const { id } = req.params;
  const isOwnEmployee = req.user?.role === "employee" && String(req.user.employeeId) === id;
  const isAdmin = req.user?.role === "admin";
  if (!isOwnEmployee && !isAdmin) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(403).json({ success: false, message: "You can upload a photo only for your own profile." });
  }
  if (!req.file) {
    return res.status(400).json({ success: false, message: "Please select a photo to upload." });
  }

  const photoUrl = `/api/employees/uploads/profile-photos/${req.file.filename}`;
  try {
    const previous = await pool.query(
      "SELECT profile_photo_url FROM public.employees WHERE id = $1",
      [id]
    );
    if (previous.rows.length === 0) {
      fs.unlinkSync(req.file.path);
      return res.status(404).json({ success: false, message: "Employee not found." });
    }

    const result = await pool.query(
      `UPDATE public.employees
       SET profile_photo_url = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [photoUrl, id]
    );

    const oldUrl = previous.rows[0].profile_photo_url as string | null;
    if (oldUrl && oldUrl.startsWith("/api/employees/uploads/profile-photos/")) {
      const oldPath = path.join(profilePhotoDirectory, path.basename(oldUrl));
      if (oldPath !== req.file.path && fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }

    return res.json({ success: true, message: "Profile photo uploaded.", employee: result.rows[0] });
  } catch (error) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    console.error("Profile photo upload error:", error);
    return res.status(500).json({ success: false, message: "Unable to save profile photo." });
  }
});


// GET: Admin fetches all employees.
// Employee fetches only their own profile.
router.get("/", async (req, res) => {
  try {
    if (req.user?.role === "admin") {
      const result = await pool.query(`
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
      const result = await pool.query(
        `SELECT *
         FROM public.employees
         WHERE id = $1`,
        [req.user.employeeId]
      );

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
  } catch (error) {
    console.error("Error fetching employees:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch employees.",
    });
  }
});

// Employee self-service profile update.
// Employees may update only their own personal, contact and emergency details.
// Employment fields are deliberately excluded from this allowlist.
// Employee self-service profile update.
// Employees may update only their own personal, contact and emergency details.
// Employment fields are deliberately excluded from this allowlist.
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
] as const;

router.put("/:id/profile", async (req, res) => {
  const { id } = req.params;

  if (req.user?.role !== "employee" || String(req.user.employeeId) !== id) {
    return res.status(403).json({
      success: false,
      message: "You can update only your own personal profile details.",
    });
  }

  const body = req.body as Record<string, unknown>;
  const fields = EMPLOYEE_SELF_EDIT_FIELDS.filter((field) =>
    Object.prototype.hasOwnProperty.call(body, field)
  );

  if (fields.length === 0) {
    return res.status(400).json({
      success: false,
      message: "No editable profile details were provided.",
    });
  }

  if (
    body.date_of_birth !== undefined &&
    body.date_of_birth !== null &&
    body.date_of_birth !== "" &&
    !isValidDate(body.date_of_birth)
  ) {
    return res.status(400).json({
      success: false,
      message: "Date of birth must use YYYY-MM-DD format.",
    });
  }

  for (const field of fields) {
    const value = body[field];
    if (value !== null && typeof value !== "string") {
      return res.status(400).json({
        success: false,
        message: `Invalid value for ${field}.`,
      });
    }
  }

  try {
    const values: (string | null)[] = [];
    const assignments = fields.map((field, index) => {
      const rawValue = body[field];
      const value = typeof rawValue === "string" ? rawValue.trim() : "";
      values.push(value || null);
      return `"${field}" = $${index + 1}`;
    });

    values.push(id);

    const result = await pool.query(
      `UPDATE public.employees
       SET ${assignments.join(", ")},
           updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING *`,
      values
    );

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
  } catch (error) {
    console.error("Employee self-profile update error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to update your profile details.",
    });
  }
});

// All routes below are restricted to Admin.
router.use(requireRole("admin"));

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
] as const;

type ProfileField = (typeof PROFILE_FIELDS)[number];

function hasOwnField(
  body: Record<string, unknown>,
  field: ProfileField
): boolean {
  return Object.prototype.hasOwnProperty.call(body, field);
}

function getFieldValue(
  field: ProfileField,
  value: unknown
): string | null {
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
  const body = req.body as Record<string, unknown>;

  if (
    typeof body.employee_code !== "string" ||
    !body.employee_code.trim() ||
    typeof body.first_name !== "string" ||
    !body.first_name.trim() ||
    !isValidDate(body.date_of_joining)
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Employee code, first name, and a valid joining date are required.",
    });
  }

  if (
    body.date_of_birth !== undefined &&
    body.date_of_birth !== null &&
    body.date_of_birth !== "" &&
    !isValidDate(body.date_of_birth)
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid date of birth.",
    });
  }

  if (
    body.employment_status !== undefined &&
    !isValidStatus(body.employment_status)
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid employment status.",
    });
  }

  try {
    const fields = PROFILE_FIELDS.filter((field) =>
      hasOwnField(body, field)
    );

    if (!fields.includes("employment_status")) {
      fields.push("employment_status");
    }

    const columns = fields.map((field) => `"${field}"`).join(", ");

    const values = fields.map((field) =>
      field === "employment_status" && body.employment_status === undefined
        ? "active"
        : getFieldValue(field, body[field])
    );

    const placeholders = values
      .map((_, index) => `$${index + 1}`)
      .join(", ");

    const result = await pool.query(
      `INSERT INTO public.employees (${columns})
       VALUES (${placeholders})
       RETURNING *`,
      values
    );

    return res.status(201).json({
      success: true,
      message: "Employee added successfully.",
      employee: result.rows[0],
    });
  } catch (error) {
    console.error("Error adding employee:", error);

    const dbError = error as { code?: string };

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
  const body = req.body as Record<string, unknown>;

  if (
    typeof body.employee_code !== "string" ||
    !body.employee_code.trim() ||
    typeof body.first_name !== "string" ||
    !body.first_name.trim() ||
    !isValidDate(body.date_of_joining)
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Employee code, first name, and a valid joining date are required.",
    });
  }

  if (
    body.date_of_birth !== undefined &&
    body.date_of_birth !== null &&
    body.date_of_birth !== "" &&
    !isValidDate(body.date_of_birth)
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid date of birth.",
    });
  }

  if (
    body.employment_status !== undefined &&
    !isValidStatus(body.employment_status)
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid employment status.",
    });
  }

  try {
    const fields = PROFILE_FIELDS.filter((field) =>
      hasOwnField(body, field)
    );

    if (fields.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No employee details were provided.",
      });
    }

    const values: (string | null)[] = [];
    const assignments = fields.map((field, index) => {
      values.push(getFieldValue(field, body[field]));
      return `"${field}" = $${index + 1}`;
    });

    values.push(id);

    const result = await pool.query(
      `UPDATE public.employees
       SET ${assignments.join(", ")},
           updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING *`,
      values
    );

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
  } catch (error) {
    console.error("Error updating employee:", error);

    const dbError = error as { code?: string };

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
    const result = await pool.query(
      `UPDATE public.employees
       SET employment_status = $1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [employment_status, id]
    );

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
  } catch (error) {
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

    const result = await pool.query(
      `DELETE FROM public.employees
       WHERE id = $1
       RETURNING id`,
      [id]
    );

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
  } catch (error) {
    console.error("Error deleting employee:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete employee.",
    });
  }
});

export default router;
