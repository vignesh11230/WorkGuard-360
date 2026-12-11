"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fiveS_1 = __importDefault(require("./fiveS"));
require("dotenv/config");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const auth_1 = __importDefault(require("./auth"));
const db_1 = require("./db");
const employees_1 = __importDefault(require("./employees"));
const attendance_1 = __importDefault(require("./attendance"));
const leaves_1 = __importDefault(require("./leaves"));
const holidays_1 = __importDefault(require("./holidays"));
const leaveBalances_1 = __importDefault(require("./leaveBalances"));
const notifications_1 = __importDefault(require("./notifications"));
const productionWorkflow_1 = __importDefault(require("./productionWorkflow"));
const dailyReports_1 = __importDefault(require("./dailyReports"));
const preOrderWorkflow_1 = __importDefault(require("./preOrderWorkflow"));
const preOrderMasterLibrary_1 = __importDefault(require("./preOrderMasterLibrary"));
const app = (0, express_1.default)();
const port = Number(process.env.PORT ?? 4000);
// Middleware
app.use((0, cors_1.default)());
app.use(express_1.default.json({ limit: "600kb" }));
app.use("/api/pre-order/master-library", preOrderMasterLibrary_1.default);
app.use("/api/pre-order", preOrderWorkflow_1.default);
// Production Workflow API
app.use("/api/production", productionWorkflow_1.default);
// Daily Report API
app.use("/api/daily-reports", dailyReports_1.default);
// Authentication API
app.use("/api/auth", auth_1.default);
// Notifications API
app.use("/api/notifications", notifications_1.default);
// 5S Policy Management
app.use("/api/5s", fiveS_1.default);
// API health check
app.get("/api/health", (_req, res) => {
    return res.json({
        status: "ok",
        message: "WorkGuard 360 API is running",
    });
});
// Database connection and permission diagnostic
app.get("/api/health/database", async (_req, res) => {
    try {
        const result = await db_1.pool.query(`
      SELECT
        current_database() AS database,
        current_user AS username,
        current_schema() AS current_schema,
        current_setting('search_path') AS search_path,
        inet_server_port() AS server_port,
        has_schema_privilege(
          current_user,
          'public',
          'USAGE'
        ) AS can_use_public_schema,
        to_regclass('public.employees') AS employees_table,
        has_table_privilege(
          current_user,
          'public.employees',
          'SELECT'
        ) AS can_read_employees
    `);
        return res.json({
            status: "connected",
            ...result.rows[0],
        });
    }
    catch (error) {
        console.error("Database connection error:", error);
        return res.status(503).json({
            status: "disconnected",
            message: error instanceof Error
                ? error.message
                : "Unknown database error",
        });
    }
});
// Employee API
app.use("/api/employees", employees_1.default);
// Attendance API
app.use("/api/attendance", attendance_1.default);
// Company Holidays API
app.use("/api/holidays", holidays_1.default);
// Leave Management API
app.use("/api/leaves", leaves_1.default);
// Leave Balance API
app.use("/api/leave-balances", leaveBalances_1.default);
// 404 handler
app.use((_req, res) => {
    return res.status(404).json({
        success: false,
        message: "API endpoint not found",
    });
});
// Start server
app.listen(port, () => {
    console.log("----------------------------------");
    console.log("WorkGuard 360 API Started");
    console.log(`Server: http://localhost:${port}`);
    console.log("Employee API: /api/employees");
    console.log("Attendance API: /api/attendance");
    console.log("Company Holidays API: /api/holidays");
    console.log("Leave API: /api/leaves");
    console.log("Leave Balance API: /api/leave-balances");
    console.log("Production API: /api/production");
    console.log("Daily Report API: /api/daily-reports");
    console.log("Notifications API: /api/notifications");
    console.log("5S Policy API: /api/5s");
    console.log("Health Check: /api/health");
    console.log("----------------------------------");
});
