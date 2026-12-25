import { Router, type Request, type Response } from "express";
import { pool } from "./db";
import { authenticateToken, requireRole } from "./authMiddleware";

const router = Router();
router.use(authenticateToken);

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// =====================================================
// DEPARTMENT ELIGIBILITY
// =====================================================

const departmentMatchSql = (
  employeeAlias: string,
  departmentExpression: string
) => `(
  EXISTS (
    SELECT 1
    FROM public.workflow_departments wd
    CROSS JOIN LATERAL regexp_split_to_table(
      COALESCE(${employeeAlias}.department, ''), ','
    ) AS membership(department_name)
    WHERE wd.id = ${departmentExpression}
      AND wd.is_active = true
      AND (
        lower(btrim(membership.department_name)) IN (
          lower(btrim(wd.name)),
          lower(btrim(wd.code))
        )
        OR EXISTS (
          SELECT 1
          FROM public.workflow_department_mappings m
          WHERE m.workflow_department_id = wd.id
            AND lower(btrim(m.employee_department)) =
                lower(btrim(membership.department_name))
        )
      )
  )
)`;

// =====================================================
// GET HR + PRODUCTION NOTIFICATIONS
// WITH LIVE JOB STATUS
// =====================================================

router.get("/", async (req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `WITH combined AS (
        SELECT
          id::text AS id,
          title,
          message,
          notification_type::text AS notification_type,
          is_read,
          created_at,
          'general'::text AS source,
          NULL::uuid AS task_id,
          NULL::uuid AS order_id,
          'normal'::text AS priority
        FROM public.notifications
        WHERE user_id = $1::uuid

        UNION ALL

        SELECT
          'production-' || id::text,
          title,
          message,
          notification_type::text,
          is_read,
          created_at,
          'production'::text,
          task_id,
          order_id,
          priority::text
        FROM public.production_notifications
        WHERE recipient_user_id = $1::uuid
      ),
      latest AS (
        SELECT *
        FROM combined
        ORDER BY created_at DESC, id DESC
        LIMIT 100
      )
      SELECT
        n.*,
        CASE
          WHEN n.source <> 'production'
            OR n.task_id IS NULL
            THEN NULL

          WHEN t.id IS NULL OR o.id IS NULL
            THEN 'unavailable'

          WHEN $2::boolean
            THEN t.status::text

          WHEN e.id IS NULL
            THEN 'unavailable'

          WHEN t.approver_user_id = $1::uuid
            AND t.status = 'awaiting_approval'
            AND o.status = 'active'
            THEN 'awaiting_approval'

          WHEN t.assigned_employee_id = e.id
            AND (
              t.department_id IS NULL
              OR ${departmentMatchSql("e", "t.department_id")}
            )
            THEN CASE
              WHEN t.status = 'ready'
                THEN 'assigned'
              ELSE t.status::text
            END

          WHEN o.status = 'active'
            AND t.status = 'ready'
            AND t.assigned_employee_id IS NULL
            AND t.department_id IS NOT NULL
            AND ${departmentMatchSql("e", "t.department_id")}
            THEN 'available'

          ELSE 'unavailable'
        END AS live_status

      FROM latest n

      LEFT JOIN public.production_order_tasks t
        ON n.source = 'production'
        AND t.id = n.task_id
        AND t.order_id = n.order_id

      LEFT JOIN public.production_orders o
        ON o.id = t.order_id

      LEFT JOIN public.employees e
        ON e.id = $3::uuid
        AND e.employment_status = 'active'

      ORDER BY n.created_at DESC, n.id DESC`,
      [
        req.user!.userId,
        req.user!.role === "admin",
        req.user!.employeeId || null,
      ]
    );

    return res.status(200).json({
      success: true,
      notifications: result.rows,
      server_time: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Get notifications error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve notifications.",
    });
  }
});

// =====================================================
// GET COMBINED UNREAD COUNT
// =====================================================

router.get(
  "/unread-count",
  async (req: Request, res: Response) => {
    try {
      const result = await pool.query(
        `SELECT (
          (
            SELECT COUNT(*)
            FROM public.notifications
            WHERE user_id = $1::uuid
            AND is_read = FALSE
          )
          +
          (
            SELECT COUNT(*)
            FROM public.production_notifications
            WHERE recipient_user_id = $1::uuid
            AND is_read = FALSE
          )
        )::int AS unread_count`,
        [req.user!.userId]
      );

      return res.status(200).json({
        success: true,
        unreadCount: result.rows[0].unread_count,
      });
    } catch (error) {
      console.error("Unread count error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to retrieve unread count.",
      });
    }
  }
);

// =====================================================
// MARK INDIVIDUAL NOTIFICATION AS READ
// =====================================================

router.patch(
  "/:id/read",
  async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const userId = req.user!.userId;

      let result;

      if (/^production-[1-9][0-9]{0,18}$/.test(id)) {
        const productionId = id.slice("production-".length);

        if (
          productionId.length === 19 &&
          productionId > "9223372036854775807"
        ) {
          return res.status(400).json({
            success: false,
            message: "Invalid notification ID.",
          });
        }

        result = await pool.query(
          `UPDATE public.production_notifications
           SET
             is_read = TRUE,
             read_at = COALESCE(read_at, NOW())
           WHERE id = $1::bigint
           AND recipient_user_id = $2::uuid
           RETURNING id`,
          [productionId, userId]
        );
      } else if (uuid.test(id)) {
        result = await pool.query(
          `UPDATE public.notifications
           SET is_read = TRUE
           WHERE id = $1::uuid
           AND user_id = $2::uuid
           RETURNING id`,
          [id, userId]
        );
      } else {
        return res.status(400).json({
          success: false,
          message: "Invalid notification ID.",
        });
      }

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
    } catch (error) {
      console.error("Mark notification read error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to update notification.",
      });
    }
  }
);

// =====================================================
// MARK ALL HR + PRODUCTION NOTIFICATIONS AS READ
// =====================================================

router.patch(
  "/read-all",
  async (req: Request, res: Response) => {
    try {
      await pool.query(
        `WITH general_updated AS (
          UPDATE public.notifications
          SET is_read = TRUE
          WHERE user_id = $1::uuid
          AND is_read = FALSE
          RETURNING id
        ),
        production_updated AS (
          UPDATE public.production_notifications
          SET
            is_read = TRUE,
            read_at = COALESCE(read_at, NOW())
          WHERE recipient_user_id = $1::uuid
          AND is_read = FALSE
          RETURNING id
        )
        SELECT
          (SELECT COUNT(*) FROM general_updated)
          +
          (SELECT COUNT(*) FROM production_updated)
          AS updated_count`,
        [req.user!.userId]
      );

      return res.status(200).json({
        success: true,
        message: "All notifications marked as read.",
      });
    } catch (error) {
      console.error("Mark all notifications read error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to update notifications.",
      });
    }
  }
);

// =====================================================
// ADMIN MANUAL NOTIFICATIONS
// =====================================================

router.post(
  "/",
  requireRole("admin"),
  async (req: Request, res: Response) => {
    try {
      const {
        userId,
        title,
        message,
        notificationType,
      } = req.body;

      if (
        typeof userId !== "string" ||
        !uuid.test(userId) ||
        typeof title !== "string" ||
        !title.trim() ||
        typeof message !== "string" ||
        !message.trim() ||
        typeof notificationType !== "string" ||
        !notificationType.trim()
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Valid user ID, title, message, and notification type are required.",
        });
      }

      const result = await pool.query(
        `INSERT INTO public.notifications
          (
            user_id,
            title,
            message,
            notification_type
          )
         SELECT id, $2, $3, $4
         FROM public.app_users
         WHERE id = $1::uuid
         AND is_active = TRUE
         RETURNING
           id,
           title,
           message,
           notification_type,
           is_read,
           created_at`,
        [
          userId,
          title.trim(),
          message.trim(),
          notificationType.trim(),
        ]
      );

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
    } catch (error) {
      console.error("Create notification error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to create notification.",
      });
    }
  }
);

export default router;