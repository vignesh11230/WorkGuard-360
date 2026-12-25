
import fiveSRouter from "./fiveS";
import readReceiptsRouter from "./readReceipts";
import jobInstructionsRouter from "./jobInstructions";
import "dotenv/config";
import express from "express";
import cors from "cors";
import authRouter from "./auth";
import { pool } from "./db";
import employeesRouter from "./employees";
import attendanceRouter from "./attendance";
import leavesRouter from "./leaves";
import holidaysRouter from "./holidays";
import leaveBalancesRouter from "./leaveBalances";
import notificationsRouter from "./notifications";
import productionWorkflowRouter from "./productionWorkflow";
import dailyReportsRouter from "./dailyReports";
import preOrderWorkflowRouter from "./preOrderWorkflow";
import preOrderMasterLibraryRouter from './preOrderMasterLibrary';
const app = express();
const port = Number(process.env.PORT ?? 4000);

// Middleware
app.use(cors());
app.use(express.json({ limit: "600kb" }));
app.use(
  "/api/pre-order/master-library",
  preOrderMasterLibraryRouter
);
app.use("/api/pre-order", preOrderWorkflowRouter);


// Production Workflow API
app.use("/api/production", productionWorkflowRouter);

// Daily Report API
app.use("/api/daily-reports", dailyReportsRouter);

// Authentication API
app.use("/api/auth", authRouter);

// Notifications API
app.use("/api/notifications", notificationsRouter);
app.use("/api/read-receipts", readReceiptsRouter);
app.use("/api/job-instructions", jobInstructionsRouter);

// 5S Policy Management
app.use("/api/5s", fiveSRouter);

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
    const result = await pool.query(`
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
  } catch (error) {
    console.error("Database connection error:", error);

    return res.status(503).json({
      status: "disconnected",
      message:
        error instanceof Error
          ? error.message
          : "Unknown database error",
    });
  }
});

// Employee API
app.use("/api/employees", employeesRouter);

// Attendance API
app.use("/api/attendance", attendanceRouter);

// Company Holidays API
app.use("/api/holidays", holidaysRouter);

// Leave Management API
app.use("/api/leaves", leavesRouter);

// Leave Balance API
app.use("/api/leave-balances", leaveBalancesRouter);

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
