"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// All leave balance routes require authentication.
router.use(authMiddleware_1.authenticateToken);
// GET /api/leave-balances
// Optional for Admin: ?year=2026
// Optional for Admin: ?employee_id=UUID
// Employee: always sees only their own balance.
router.get("/", async (req, res) => {
    const yearValue = req.query.year;
    const requestedEmployeeId = req.query.employee_id;
    const year = yearValue === undefined
        ? new Date().getFullYear()
        : Number(yearValue);
    if (!Number.isInteger(year) ||
        year < 2000 ||
        year > 2100) {
        return res.status(400).json({
            success: false,
            message: "Please provide a valid leave year.",
        });
    }
    let employeeId = null;
    if (req.user?.role === "employee") {
        // Employee cannot choose another employee's ID.
        employeeId = req.user.employeeId;
        if (!employeeId) {
            return res.status(403).json({
                success: false,
                message: "Employee account is not linked to an employee.",
            });
        }
    }
    else if (req.user?.role === "admin") {
        // Admin may optionally filter by employee.
        if (requestedEmployeeId !== undefined) {
            if (typeof requestedEmployeeId !== "string" ||
                !UUID_REGEX.test(requestedEmployeeId)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid employee ID.",
                });
            }
            employeeId = requestedEmployeeId;
        }
    }
    else {
        return res.status(403).json({
            success: false,
            message: "Access denied.",
        });
    }
    try {
        const result = await db_1.pool.query(`
        SELECT
          lb.id,
          lb.employee_id,
          e.employee_code,
          e.first_name,
          e.last_name,
          lb.leave_year,
          lb.leave_type,
          lb.total_days,

          COALESCE(used.used_days, 0)::NUMERIC AS used_days,

          GREATEST(
            lb.total_days - COALESCE(used.used_days, 0),
            0
          )::NUMERIC AS remaining_days

        FROM public.leave_balances lb

        INNER JOIN public.employees e
          ON e.id = lb.employee_id

        LEFT JOIN LATERAL (
          SELECT
            COUNT(DISTINCT calendar.day::date)::NUMERIC AS used_days

          FROM public.leave_requests l

          CROSS JOIN LATERAL generate_series(
            GREATEST(
              l.start_date,
              make_date(lb.leave_year, 1, 1)
            ),
            LEAST(
              l.end_date,
              make_date(lb.leave_year, 12, 31)
            ),
            INTERVAL '1 day'
          ) AS calendar(day)

          WHERE l.employee_id = lb.employee_id
            AND l.leave_type = lb.leave_type
            AND l.status = 'approved'

            -- Exclude Sundays.
            AND EXTRACT(ISODOW FROM calendar.day) <> 7

            -- Exclude company holidays.
            AND NOT EXISTS (
              SELECT 1
              FROM public.company_holidays h
              WHERE h.holiday_date = calendar.day::date
            )

            -- Ignore requests outside this leave year.
            AND l.start_date <= make_date(lb.leave_year, 12, 31)
            AND l.end_date >= make_date(lb.leave_year, 1, 1)

        ) used ON TRUE

        WHERE lb.leave_year = $1
          AND ($2::uuid IS NULL OR lb.employee_id = $2::uuid)

        ORDER BY
          e.employee_code,
          lb.leave_type
      `, [year, employeeId]);
        return res.json({
            success: true,
            year,
            balances: result.rows,
        });
    }
    catch (error) {
        console.error("Get leave balances error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve leave balances.",
        });
    }
});
exports.default = router;
