"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// All holiday routes require authentication.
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
// Automatically delete holidays whose dates have passed in India.
async function cleanupExpiredHolidays() {
    try {
        const result = await db_1.pool.query(`DELETE FROM public.company_holidays
       WHERE holiday_date < (
         NOW() AT TIME ZONE 'Asia/Kolkata'
       )::date`);
        if (result.rowCount && result.rowCount > 0) {
            console.log(`Automatically deleted ${result.rowCount} expired holiday(s).`);
        }
    }
    catch (error) {
        console.error("Automatic holiday cleanup error:", error);
    }
}
// Run cleanup when the backend starts.
void cleanupExpiredHolidays();
// Repeat cleanup every hour.
setInterval(() => {
    void cleanupExpiredHolidays();
}, 60 * 60 * 1000);
// GET: All authenticated users can view company holidays.
router.get("/", async (req, res) => {
    const { month } = req.query;
    if (month !== undefined &&
        (typeof month !== "string" ||
            !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) {
        return res.status(400).json({
            success: false,
            message: "Month must be in YYYY-MM format",
        });
    }
    try {
        // Remove expired holidays before fetching the list.
        await cleanupExpiredHolidays();
        const result = typeof month === "string"
            ? await db_1.pool.query(`SELECT
               id,
               TO_CHAR(holiday_date, 'YYYY-MM-DD') AS holiday_date,
               holiday_name
             FROM public.company_holidays
             WHERE holiday_date >= $1::date
               AND holiday_date < ($1::date + INTERVAL '1 month')
             ORDER BY holiday_date`, [`${month}-01`])
            : await db_1.pool.query(`SELECT
               id,
               TO_CHAR(holiday_date, 'YYYY-MM-DD') AS holiday_date,
               holiday_name
             FROM public.company_holidays
             ORDER BY holiday_date`);
        return res.json({
            success: true,
            holidays: result.rows,
        });
    }
    catch (error) {
        console.error("Get holidays error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch company holidays",
        });
    }
});
// All write operations below are restricted to Admin.
router.use((0, authMiddleware_1.requireRole)("admin"));
// POST: Create a company holiday and notify active employees.
router.post("/", async (req, res) => {
    const { holiday_date, holiday_name } = req.body;
    if (!isValidDate(holiday_date)) {
        return res.status(400).json({
            success: false,
            message: "A valid holiday date in YYYY-MM-DD format is required",
        });
    }
    if (typeof holiday_name !== "string" ||
        !holiday_name.trim() ||
        holiday_name.trim().length > 150) {
        return res.status(400).json({
            success: false,
            message: "Holiday name is required and must be under 150 characters",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        const result = await client.query(`INSERT INTO public.company_holidays (
         holiday_date,
         holiday_name
       )
       VALUES ($1::date, $2)
       RETURNING
         id,
         TO_CHAR(holiday_date, 'YYYY-MM-DD') AS holiday_date,
         holiday_name`, [holiday_date, holiday_name.trim()]);
        const holiday = result.rows[0];
        // Notify all active employee accounts.
        await client.query(`INSERT INTO public.notifications (
         user_id,
         title,
         message,
         notification_type
       )
       SELECT
         id,
         'New Company Holiday',
         $1,
         'company_holiday'
       FROM public.app_users
       WHERE role = 'employee'
         AND is_active = TRUE`, [
            `${holiday.holiday_name} has been scheduled for ${holiday.holiday_date}.`,
        ]);
        await client.query("COMMIT");
        return res.status(201).json({
            success: true,
            message: "Company holiday added and employees notified successfully",
            holiday,
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        const dbError = error;
        if (dbError.code === "23505") {
            return res.status(409).json({
                success: false,
                message: "A company holiday already exists on this date",
            });
        }
        console.error("Add holiday error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to add company holiday",
        });
    }
    finally {
        client.release();
    }
});
// PUT: Update a company holiday and notify active employees.
router.put("/:id", async (req, res) => {
    const id = req.params.id;
    const { holiday_date, holiday_name } = req.body;
    if (typeof id !== "string" || !UUID_REGEX.test(id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid holiday ID",
        });
    }
    if (!isValidDate(holiday_date)) {
        return res.status(400).json({
            success: false,
            message: "A valid holiday date in YYYY-MM-DD format is required",
        });
    }
    if (typeof holiday_name !== "string" ||
        !holiday_name.trim() ||
        holiday_name.trim().length > 150) {
        return res.status(400).json({
            success: false,
            message: "Holiday name is required and must be under 150 characters",
        });
    }
    const client = await db_1.pool.connect();
    try {
        await client.query("BEGIN");
        const result = await client.query(`UPDATE public.company_holidays
       SET holiday_date = $1::date,
           holiday_name = $2
       WHERE id = $3
       RETURNING
         id,
         TO_CHAR(holiday_date, 'YYYY-MM-DD') AS holiday_date,
         holiday_name`, [holiday_date, holiday_name.trim(), id]);
        if (result.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({
                success: false,
                message: "Company holiday not found",
            });
        }
        const holiday = result.rows[0];
        // Notify all active employee accounts about the update.
        await client.query(`INSERT INTO public.notifications (
         user_id,
         title,
         message,
         notification_type
       )
       SELECT
         id,
         'Company Holiday Updated',
         $1,
         'company_holiday_updated'
       FROM public.app_users
       WHERE role = 'employee'
         AND is_active = TRUE`, [
            `${holiday.holiday_name} has been updated. New date: ${holiday.holiday_date}.`,
        ]);
        await client.query("COMMIT");
        return res.json({
            success: true,
            message: "Company holiday updated and employees notified successfully",
            holiday,
        });
    }
    catch (error) {
        await client.query("ROLLBACK");
        const dbError = error;
        if (dbError.code === "23505") {
            return res.status(409).json({
                success: false,
                message: "A company holiday already exists on this date",
            });
        }
        console.error("Update holiday error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update company holiday",
        });
    }
    finally {
        client.release();
    }
});
// DELETE: Remove a company holiday.
router.delete("/:id", async (req, res) => {
    const id = req.params.id;
    if (typeof id !== "string" || !UUID_REGEX.test(id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid holiday ID",
        });
    }
    try {
        const result = await db_1.pool.query(`DELETE FROM public.company_holidays
       WHERE id = $1
       RETURNING id`, [id]);
        if (result.rowCount === 0) {
            return res.status(404).json({
                success: false,
                message: "Company holiday not found",
            });
        }
        return res.json({
            success: true,
            message: "Company holiday deleted successfully",
        });
    }
    catch (error) {
        console.error("Delete holiday error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to delete company holiday",
        });
    }
});
exports.default = router;
