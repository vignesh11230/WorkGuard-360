import { Router } from "express";
import { pool } from "./db";
import { authenticateToken } from "./authMiddleware";

const router = Router();
router.use(authenticateToken);
const scopes = new Set([
  "artwork", "references", "samples", "library", "production-order",
  "production-product", "production-task", "production-event", "daily-job",
  "holiday", "leave", "attendance", "attendance-break", "regularization",
  "employee", "account", "responsibility", "worklog-event", "worklog-output", "department-checklist"
]);

type Entry = { key: string; revision: string; changedAt: string | null; legacy: boolean | null };

function parse(body: unknown): { scope: string; entries: Entry[] } | null {
  if (!body || typeof body !== "object") return null;
  const { scope, entries } = body as { scope?: unknown; entries?: unknown };
  if (typeof scope !== "string" || !scopes.has(scope) ||
      !Array.isArray(entries) || entries.length < 1 || entries.length > 600) return null;
  const result: Entry[] = [];
  for (const e of entries) {
    if (!e || typeof e.key !== "string" || !e.key.length || e.key.length > 180 ||
        typeof e.revision !== "string" || !/^[a-f0-9]{16}$/.test(e.revision)) return null;
    const date = typeof e.changedAt === "string" ? Date.parse(e.changedAt) : NaN;
    result.push({ key: e.key, revision: e.revision, changedAt: Number.isFinite(date) ? new Date(date).toISOString() : null, legacy: typeof e.legacy === "boolean" ? e.legacy : null });
  }
  return { scope, entries: result };
}

// All data in this table is private to the authenticated account. This API
// neither grants access to business records nor changes their workflow state.
router.post("/status", async (req, res) => {
  const data = parse(req.body);
  if (!data) { res.status(400).json({ message: "Invalid read-status request" }); return; }
  const user = String(req.user!.userId);
  const client = await pool.connect().catch(() => null);
  if (!client) { res.status(503).json({ message: "Read status unavailable" }); return; }
  try {
    await client.query("BEGIN");
    // Serialize baseline initialization and observations for this account/scope.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))", [user, data.scope]);
    const first = await client.query(
      "INSERT INTO public.wg_read_scopes (user_id, scope) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING scope",
      [user, data.scope]
    );
    const args = [user, data.scope, JSON.stringify(data.entries), first.rowCount === 1];
    // Only a record's first observation can become an automatic baseline.
    // Timestamped records created/changed after installation are never baselined.
    await client.query(`
      WITH incoming AS (
        SELECT DISTINCT ON (key) key, revision, "changedAt"::timestamptz AS changed_at, legacy
        FROM jsonb_to_recordset($3::jsonb) AS x(key text, revision text, "changedAt" text, legacy boolean)
        ORDER BY key, revision
      ), first_seen AS (
        INSERT INTO public.wg_read_observed (user_id, scope, record_key)
        SELECT $1,$2,key FROM incoming ON CONFLICT DO NOTHING RETURNING record_key
      )
      INSERT INTO public.wg_read_receipts (user_id,scope,record_key,revision)
      SELECT $1,$2,i.key,i.revision FROM incoming i JOIN first_seen f ON f.record_key=i.key
      CROSS JOIN public.wg_read_installation s
      WHERE (i.legacy IS DISTINCT FROM false AND i.changed_at IS NOT NULL AND i.changed_at <= s.installed_at)
         OR (i.changed_at IS NULL AND (i.legacy IS TRUE OR (i.legacy IS NULL AND $4::boolean)))
      ON CONFLICT DO NOTHING
    `, args);
    const read = await client.query(`
      SELECT DISTINCT r.record_key AS key,r.revision
      FROM public.wg_read_receipts r
      JOIN jsonb_to_recordset($3::jsonb) AS x(key text,revision text)
        ON x.key=r.record_key AND x.revision=r.revision
      WHERE r.user_id=$1 AND r.scope=$2
    `, args.slice(0, 3));
    await client.query("COMMIT");
    res.json({ read: read.rows });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Read status:", error);
    res.status(503).json({ message: "Read status unavailable" });
  } finally { client.release(); }
});

router.post("/mark", async (req, res) => {
  const data = parse(req.body);
  if (!data) { res.status(400).json({ message: "Invalid read receipt" }); return; }
  try {
    const user = String(req.user!.userId);
    await pool.query(`
      INSERT INTO public.wg_read_receipts (user_id,scope,record_key,revision)
      SELECT $1,$2,x.key,x.revision
      FROM jsonb_to_recordset($3::jsonb) AS x(key text,revision text)
      ON CONFLICT DO NOTHING
    `, [user, data.scope, JSON.stringify(data.entries)]);
    res.json({ success: true });
  } catch (error) {
    console.error("Mark as read:", error);
    res.status(503).json({ message: "Could not save read receipt" });
  }
});

export default router;
