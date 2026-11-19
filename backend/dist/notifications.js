"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
router.use(authMiddleware_1.authenticateToken);
// GET /api/notifications
// Each user can see only their own notifications.
router.get("/", async (req, res) => {
    try {
        const result = await db_1.pool.query(`SELECT
         id,
         title,
         message,
         notification_type,
         is_read,
         created_at
       FROM public.notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 100`, [req.user.userId]);
        return res.status(200).json({
            success: true,
            notifications: result.rows,
        });
    }
    catch (error) {
        console.error("Get notifications error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve notifications.",
        });
    }
});
// GET /api/notifications/unread-count
router.get("/unread-count", async (req, res) => {
    try {
        const result = await db_1.pool.query(`SELECT COUNT(*)::int AS unread_count
       FROM public.notifications
       WHERE user_id = $1 AND is_read = FALSE`, [req.user.userId]);
        return res.status(200).json({
            success: true,
            unreadCount: result.rows[0].unread_count,
        });
    }
    catch (error) {
        console.error("Unread count error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve unread count.",
        });
    }
});
// PATCH /api/notifications/:id/read
// A user can mark only their own notification as read.
router.patch("/:id/read", async (req, res) => {
    try {
        const id = req.params.id;
        if (typeof id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid notification ID.",
            });
        }
        const result = await db_1.pool.query(`UPDATE public.notifications
       SET is_read = TRUE
       WHERE id = $1 AND user_id = $2
       RETURNING id`, [id, req.user.userId]);
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Notification not found.",
            });
        }
        return res.status(200).json({
            success: true,
            message: "Notification marked as read.",
        });
    }
    catch (error) {
        console.error("Mark notification read error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to update notification.",
        });
    }
});
// PATCH /api/notifications/read-all
router.patch("/read-all", async (req, res) => {
    try {
        await db_1.pool.query(`UPDATE public.notifications
       SET is_read = TRUE
       WHERE user_id = $1 AND is_read = FALSE`, [req.user.userId]);
        return res.status(200).json({
            success: true,
            message: "All notifications marked as read.",
        });
    }
    catch (error) {
        console.error("Mark all notifications read error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to update notifications.",
        });
    }
});
// POST /api/notifications
// Only admins can create notifications manually.
router.post("/", (0, authMiddleware_1.requireRole)("admin"), async (req, res) => {
    try {
        const { userId, title, message, notificationType } = req.body;
        if (typeof userId !== "string" ||
            typeof title !== "string" ||
            !title.trim() ||
            typeof message !== "string" ||
            !message.trim() ||
            typeof notificationType !== "string" ||
            !notificationType.trim()) {
            return res.status(400).json({
                success: false,
                message: "User ID, title, message, and notification type are required.",
            });
        }
        const result = await db_1.pool.query(`INSERT INTO public.notifications
           (user_id, title, message, notification_type)
         SELECT id, $2, $3, $4
         FROM public.app_users
         WHERE id = $1 AND is_active = TRUE
         RETURNING id, title, message, notification_type, is_read, created_at`, [
            userId,
            title.trim(),
            message.trim(),
            notificationType.trim(),
        ]);
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Active user account not found.",
            });
        }
        return res.status(201).json({
            success: true,
            message: "Notification created successfully.",
            notification: result.rows[0],
        });
    }
    catch (error) {
        console.error("Create notification error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to create notification.",
        });
    }
});
exports.default = router;
