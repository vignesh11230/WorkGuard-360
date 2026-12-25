import { Router, type Request, type Response } from "express";
import type { PoolClient } from "pg";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { pool } from "./db";
import { authenticateToken, requireRole, type AuthUser } from "./authMiddleware";

type Scope = "artwork" | "sample" | "production";
type Job = {
  scope: Scope; id: string; key: string; label: string;
  recipient: string | null; recipientName: string; open: boolean;
};
type Priority = "normal" | "important";

const router = Router();
router.use(authenticateToken, requireRole("admin", "employee"));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const numberId = /^[1-9]\d{0,17}$/;
const validScope = (v: string): v is Scope => ["artwork", "sample", "production"].includes(v);
const clean = (v: unknown) => typeof v === "string" ? v.trim() : "";
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2, parts: 4, fieldSize: 20000 }
}).single("attachment");

class InstructionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
function respond(res: Response, e: unknown) {
  if (e instanceof InstructionError) return res.status(e.status).json({ message: e.message });
  console.error("[Job instructions]", e);
  return res.status(500).json({ message: "Unable to process job instructions. Check the backend log." });
}
function params(req: Request): { scope: Scope; id: string } {
  const scope = String(req.params.scope), id = String(req.params.jobId);
  if (!validScope(scope) || !(scope === "production" ? uuid : numberId).test(id)) {
    throw new InstructionError(400, "Invalid job.");
  }
  return { scope, id };
}
// Reuse the same active-employee / mapped department rule as production workflow.
const departmentMatch = `EXISTS (
  SELECT 1 FROM public.workflow_departments wd
  CROSS JOIN LATERAL regexp_split_to_table(COALESCE(e.department,''), ',') AS membership(department_name)
  WHERE wd.id=$2::uuid AND wd.is_active=true AND (
    lower(btrim(membership.department_name)) IN (lower(btrim(wd.name)),lower(btrim(wd.code)))
    OR EXISTS (SELECT 1 FROM public.workflow_department_mappings m
      WHERE m.workflow_department_id=wd.id
      AND lower(btrim(m.employee_department))=lower(btrim(membership.department_name)))
  )
)`;
async function resolveJob(c: PoolClient, scope: Scope, id: string, lock = false): Promise<Job> {
  let row: any;
  if (scope === "artwork") {
    if (lock) await c.query("SELECT id FROM public.pre_order_products WHERE id=$1 FOR UPDATE", [id]);
    row = (await c.query(`SELECT p.id::text AS id,p.product AS label,p.stage,
      CASE WHEN p.stage='artwork_approved' THEN coalesce(p.responsible_employee_id,p.designer_id) ELSE p.designer_id END AS recipient
      FROM public.pre_order_products p
      WHERE p.id=$1 AND NOT EXISTS(SELECT 1 FROM public.pre_order_events z WHERE z.product_id=p.id AND z.action='request_deleted')`, [id])).rows[0];
  } else if (scope === "sample") {
    // Match existing sample lifecycle lock order: product, then sample.
    if (lock) {
      const ref = (await c.query("SELECT product_id FROM public.pre_order_samples WHERE id=$1", [id])).rows[0];
      if (ref) {
        await c.query("SELECT id FROM public.pre_order_products WHERE id=$1 FOR UPDATE", [ref.product_id]);
        await c.query("SELECT id FROM public.pre_order_samples WHERE id=$1 FOR UPDATE", [id]);
      }
    }
    row = (await c.query(`SELECT s.id::text AS id,s.product_id::text AS product_id,
      coalesce(s.physical_product_no,1)::text AS product_no,
      coalesce(s.physical_product_name,p.product) AS label,s.status AS stage,
      s.assigned_employee_id AS recipient,s.sample_revision
      FROM public.pre_order_samples s JOIN public.pre_order_products p ON p.id=s.product_id
      WHERE s.id=$1
        AND NOT EXISTS(SELECT 1 FROM public.pre_order_events z WHERE z.product_id=p.id AND z.action='request_deleted')
        AND NOT EXISTS(SELECT 1 FROM public.pre_order_sample_events z WHERE z.sample_id=s.id AND z.action='sample_deleted')
        AND NOT EXISTS(SELECT 1 FROM public.pre_order_samples newer WHERE newer.product_id=s.product_id
          AND newer.physical_product_no IS NOT DISTINCT FROM s.physical_product_no AND newer.sample_revision>s.sample_revision)`, [id])).rows[0];
  } else {
    if (lock) {
      const ref = (await c.query("SELECT order_id FROM public.production_order_tasks WHERE id=$1", [id])).rows[0];
      if (ref) {
        await c.query("SELECT id FROM public.production_orders WHERE id=$1 FOR UPDATE", [ref.order_id]);
        await c.query("SELECT id FROM public.production_order_tasks WHERE id=$1 FOR UPDATE", [id]);
      }
    }
    row = (await c.query(`SELECT t.id::text AS id,t.step_name AS label,t.status AS stage,
       t.assigned_employee_id AS recipient,t.department_id,o.status AS order_status
       FROM public.production_order_tasks t JOIN public.production_orders o ON o.id=t.order_id
       WHERE t.id=$1`, [id])).rows[0];
  }
  if (!row) throw new InstructionError(404, "This job is no longer available.");
  let recipient: string | null = row.recipient ? String(row.recipient) : null;
  let recipientName = "";
  if (recipient) {
    const e = (await c.query(`SELECT trim(concat_ws(' ',e.first_name,e.last_name)) AS name
      FROM public.employees e WHERE e.id=$1::uuid AND e.employment_status='active'
      AND ($2::uuid IS NULL OR ${departmentMatch})`,
      [recipient, scope==="production" ? row.department_id : null])).rows[0];
    if (!e) recipient = null;
    else recipientName = e.name || "Assigned employee";
  }
  const open = scope === "sample" ? !["approved","filed"].includes(row.stage)
    : scope === "production" ? row.order_status === "active" && !["completed","skipped"].includes(row.stage)
    : true;
  // Physical sample instructions remain visible across revisions of the same product line.
  const key = scope === "sample" ? row.product_id + ":" + row.product_no : id;
  return { scope, id, key, label: String(row.label || "Job"), recipient, recipientName, open };
}
function authorize(job: Job, u: AuthUser) {
  if (u.role !== "admin" && (!job.recipient || job.recipient !== String(u.employeeId || ""))) {
    throw new InstructionError(403, "This job is not assigned to your account.");
  }
}
function safeName(name: string) {
  return name.replace(/[\\/\x00-\x1f\x7f]/g, "_").slice(0, 180) || "reference";
}
async function notify(c: PoolClient, job: Job, instructionId: string, priority: Priority, title: string) {
  // Use the application's existing notification navigation / unread handling.
  const message = "Open the job and review Job instructions.";
  if (job.scope === "production") {
    const r = await c.query(`INSERT INTO public.production_notifications
      (recipient_user_id, task_id, order_id, notification_type,title,message,deduplication_key,priority)
      SELECT u.id,t.id,t.order_id,'instructions_updated',$3,$4,$5,$6
      FROM public.production_order_tasks t CROSS JOIN public.app_users u
      WHERE t.id=$1::uuid AND u.role='employee' AND u.is_active=true AND u.employee_id=$2::uuid
      ON CONFLICT (recipient_user_id,deduplication_key) DO NOTHING`,
      [job.id, job.recipient, title, job.label + ": " + message, "job-instruction:"+instructionId, priority==="important"?"high":"normal"]);
    return r.rowCount ?? 0;
  }
  const r = await c.query(`INSERT INTO public.notifications(user_id,title,message,notification_type)
    SELECT id,$2,$3,'pre_order' FROM public.app_users
    WHERE employee_id=$1::uuid AND role='employee' AND is_active=true`,
    [job.recipient, title, job.label + ": " + message + " [preorder:" + job.scope + ":" + job.id + "]"]);
  return r.rowCount ?? 0;
}
async function persist(c: PoolClient, job: Job, u: AuthUser, priority: Priority,
  message: string, file?: Express.Multer.File, automatic = false) {
  if (!job.open && !automatic) throw new InstructionError(409, "This job is closed. Follow the existing correction or revision workflow.");
  if (!job.recipient) throw new InstructionError(409, "Assign this job to an active eligible employee first.");
  const id = randomUUID();
  await c.query(`INSERT INTO public.wg_job_instructions
      (id,scope,job_key,source_job_id,job_label,recipient_employee_id,recipient_name,sender_user_id,
       sender_name,priority,message,attachment_name,attachment_content)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [id,job.scope,job.key,job.id,job.label,job.recipient,job.recipientName,u.userId,u.username,priority,message,file?safeName(file.originalname):null,file?.buffer??null]);
  const title = automatic ? "Sample plan changed — acknowledgement required"
    : priority === "important" ? "Important job alteration" : "New job instruction";
  const notified = await notify(c,job,id,priority,title);
  if (notified) await c.query("UPDATE public.wg_job_instructions SET notified_at=clock_timestamp() WHERE id=$1",[id]);
  // Touch revision metadata only: existing Read / Unread indexes recognize the update.
  if (!automatic) {
    if (job.scope==="sample") await c.query("UPDATE public.pre_order_samples SET updated_at=now() WHERE id=$1",[job.id]);
    else if (job.scope==="artwork") await c.query("UPDATE public.pre_order_products SET updated_at=now() WHERE id=$1",[job.id]);
    else await c.query("UPDATE public.production_order_tasks SET updated_at=now() WHERE id=$1",[job.id]);
  }
  return { id, notified: notified > 0 };
}

function dateString(v: unknown) {
  if(v instanceof Date) return [v.getFullYear(),String(v.getMonth()+1).padStart(2,"0"),String(v.getDate()).padStart(2,"0")].join("-");
  return String(v??"").slice(0,10);
}
// Called inside the existing sample-edit transaction: never change approval logic.
export async function recordSamplePlanAlteration(c: PoolClient, user: AuthUser, sampleId: unknown, previous: any, plan: any) {
  const fields = [
    ["Printing method", String(previous.sample_method??""), String(plan.sample_method??"")],
    ["Quantity", String(previous.requested_quantity??""), String(plan.requested_quantity??"")],
    ["Target date", dateString(previous.target_date), dateString(plan.target_date)],
    ["Material specifications", String(previous.material_details??""), String(plan.material_details??"")],
    ["Finishing specifications", String(previous.finishing_details??""), String(plan.finishing_details??"")]
  ];
  const differences = fields.filter(([,before,after])=>before!==after);
  if (!differences.length) return null;
  const body = differences.map(([label, before, after])=>label+"\nPrevious: "+(before||"Not specified")+"\nRevised: "+(after||"Not specified")).join("\n\n");
  const job = await resolveJob(c,"sample",String(sampleId));
  return persist(c,job,user,"important","Admin revised the sample plan. Review the latest specifications before proceeding.\n\n"+body,undefined,true);
}

const columns = `id,source_job_id,job_label,recipient_employee_id::text,recipient_name,sender_name,
  priority,message,attachment_name,created_at,notified_at,read_at,acknowledged_at,completed_at`;
router.get("/:scope/:jobId", async (req,res) => {
  let c: PoolClient | undefined;
  try {
    const { scope,id } = params(req); c=await pool.connect();
    const j=await resolveJob(c,scope,id); authorize(j,req.user!);
    const isAdmin=req.user!.role==="admin";
    const r=await c.query(`SELECT ${columns} FROM public.wg_job_instructions
      WHERE scope=$1 AND job_key=$2 AND ($3::boolean OR recipient_employee_id=$4::uuid)
      ORDER BY created_at DESC,id DESC`, [scope,j.key,isAdmin,j.recipient]);
    res.json({ job: { label:j.label, recipientName:j.recipientName, canSend:isAdmin&&j.open&&!!j.recipient }, items:r.rows });
  } catch(e) { respond(res,e); } finally { c?.release(); }
});

router.post("/:scope/:jobId", requireRole("admin"), (req,res,next) => {
  upload(req,res,err=>{ if(err) return res.status(400).json({message:"Invalid attachment. Maximum one file, 5 MB."}); next(); });
}, async (req,res) => {
  let c: PoolClient | undefined;
  try {
    const { scope,id }=params(req), message=clean(req.body?.message), priority=clean(req.body?.priority);
    if (!message || message.length>4000 || !["normal","important"].includes(priority)) throw new InstructionError(400,"Enter an instruction (maximum 4,000 characters) and select a priority.");
    c=await pool.connect(); await c.query("BEGIN");
    const job=await resolveJob(c,scope,id,true);
    const result=await persist(c,job,req.user!,priority as Priority,message,req.file);
    await c.query("COMMIT"); res.status(201).json(result);
  } catch(e) { await c?.query("ROLLBACK").catch(()=>{}); respond(res,e); } finally { c?.release(); }
});

router.post("/:scope/:jobId/:instructionId/:action", requireRole("employee"), async (req,res)=>{
  let c: PoolClient | undefined;
  try {
    const {scope,id}=params(req), iid=String(req.params.instructionId), action=String(req.params.action);
    if(!uuid.test(iid)||!["read","acknowledge","complete"].includes(action)) throw new InstructionError(400,"Invalid instruction action.");
    c=await pool.connect();await c.query("BEGIN");
    const job=await resolveJob(c,scope,id,true);authorize(job,req.user!);
    // Column expression comes only from this closed list. Important alterations must be acknowledged first.
    const update = action==="read" ? "read_at=COALESCE(read_at,clock_timestamp())"
      : action==="acknowledge" ? "read_at=COALESCE(read_at,clock_timestamp()),acknowledged_at=COALESCE(acknowledged_at,clock_timestamp())"
      : "read_at=COALESCE(read_at,clock_timestamp()),completed_at=COALESCE(completed_at,clock_timestamp())";
    const r=await c.query(`UPDATE public.wg_job_instructions SET ${update}
      WHERE id=$1 AND scope=$2 AND job_key=$3 AND recipient_employee_id=$4::uuid
      AND ($5::text<>'complete' OR priority='normal' OR acknowledged_at IS NOT NULL)
      RETURNING ${columns}`,[iid,scope,job.key,job.recipient,action]);
    if(!r.rowCount) throw new InstructionError(409,"Instruction unavailable or acknowledgement required before completion.");
    await c.query("COMMIT");res.json(r.rows[0]);
  }catch(e){await c?.query("ROLLBACK").catch(()=>{});respond(res,e);}finally{c?.release();}
});

router.get("/:scope/:jobId/:instructionId/attachment", async(req,res)=>{
  let c: PoolClient | undefined;
  try{
    const {scope,id}=params(req),iid=String(req.params.instructionId);
    if(!uuid.test(iid))throw new InstructionError(400,"Invalid instruction.");
    c=await pool.connect();const job=await resolveJob(c,scope,id);authorize(job,req.user!);
    const r=await c.query(`SELECT attachment_name,attachment_content FROM public.wg_job_instructions
      WHERE id=$1 AND scope=$2 AND job_key=$3 AND ($4::boolean OR recipient_employee_id=$5::uuid)`,
      [iid,scope,job.key,req.user!.role==="admin",job.recipient]);
    const file=r.rows[0];
    if(!file?.attachment_content)throw new InstructionError(404,"Reference attachment not found.");
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.attachment(safeName(file.attachment_name)).type("application/octet-stream").send(file.attachment_content);
  }catch(e){respond(res,e);}finally{c?.release();}
});

export default router;
