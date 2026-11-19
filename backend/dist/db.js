"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pool = void 0;
require("dotenv/config");
const pg_1 = require("pg");
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
    throw new Error("DATABASE_URL is missing in backend/.env");
}
exports.pool = new pg_1.Pool({
    connectionString: databaseUrl,
});
exports.pool.on("error", (error) => {
    console.error("Unexpected PostgreSQL error:", error);
});
