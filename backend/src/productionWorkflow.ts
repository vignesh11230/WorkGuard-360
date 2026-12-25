import { Router, type Request, type Response } from "express";
import type { PoolClient } from "pg";
import { randomUUID } from "crypto";
import { pool } from "./db";
import { authenticateToken, requireRole } from "./authMiddleware";
import preOrderWorkflowRouter from "./preOrderWorkflow";
const router = Router();
router.use(authenticateToken);
router.use("/pre-order", preOrderWorkflowRouter);
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (res: Response, code: number, message: string) =>
  res.status(code).json({ success: false, message });

const asText = (value: unknown, max = 250) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const errorResponse = (res: Response, error: unknown) => {
  console.error("Production workflow error:", error);
  return fail(
    res,
    500,
    "Production workflow request failed. Check backend logs."
  );
};

// Register metadata is optional for legacy clients. Explicit null clears a field.
const registerLimits = {
  nlp_number: 80, customer_ot_number: 100, customer_po_number: 100,
  print_method: 10, order_source: 100, current_stage: 100, current_action: 150,
} as const;
function registerFields(body: any): Record<string, string | null> {
  const fields: Record<string, string | null> = {};
  for (const [key, limit] of Object.entries(registerLimits)) {
    if (body?.[key] === undefined) continue;
    const raw = body[key];
    if (raw !== null && (typeof raw !== "string" || raw.trim().length > limit))
      throw new Error(`Invalid ${key} (maximum ${limit} characters).`);
    fields[key] = raw === null ? null : raw.trim() || null;
  }
  if (fields.print_method) {
    fields.print_method = fields.print_method.toUpperCase();
    if (!["OP", "MOP", "DP", "WL"].includes(fields.print_method))
      throw new Error("Print method must be OP, MOP, DP or WL.");
  }
  if (body?.order_date !== undefined) {
    const date = body.order_date;
    if (date === null || date === "") fields.order_date = null;
    else {
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          date.startsWith("0000") || !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0, 10) !== date)
        throw new Error("Invalid order date.");
      fields.order_date = date;
    }
  }
  if (body?.owner_employee_id !== undefined) {
    const owner = body.owner_employee_id;
    if (owner !== null && owner !== "" && (typeof owner !== "string" || !uuid.test(owner)))
      throw new Error("Invalid order owner.");
    fields.owner_employee_id = owner || null;
  }
  return fields;
}
async function validRegisterOwner(client: PoolClient, owner: string | null | undefined) {
  if (!owner) return true;
  const result = await client.query(`SELECT id FROM public.employees WHERE id=$1 AND employment_status='active' FOR SHARE`, [owner]);
  return Boolean(result.rowCount);
}

type Step = {
  applicable_methods: string[];
  id: string;
  step_code: string;
  name: string;
  description: string | null;
  department_id: string | null;
  default_employee_id: string | null;
  is_required: boolean;
  is_archived: boolean;
  requires_approval: boolean;
  approver_user_id: string | null;
  planned_minutes: number | null;
  display_order: number;
};

type Edge = {
  step_id: string;
  prerequisite_step_id: string;
};

// Match employee HR departments to workflow departments.
// Includes mappings such as DESIGNING -> DESIGN
// and PACKING -> DISPATCH.
const departmentMatchSql = (
  employeeAlias: string,
  departmentExpression: string
) => `(
  EXISTS (
    SELECT 1
    FROM public.workflow_departments wd
    CROSS JOIN LATERAL regexp_split_to_table(COALESCE(${employeeAlias}.department, ''), ',') AS membership(department_name)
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

// Lock the production order before its task.
async function lockedTask(client: PoolClient, taskId: string) {
  const lookup = await client.query(
    `SELECT order_id
     FROM public.production_order_tasks
     WHERE id = $1`,
    [taskId]
  );

  if (!lookup.rowCount) return null;

  const order = await client.query(
    `SELECT *
     FROM public.production_orders
     WHERE id = $1
     FOR UPDATE`,
    [lookup.rows[0].order_id]
  );

  const task = await client.query(
    `SELECT *
     FROM public.production_order_tasks
     WHERE id = $1
     FOR UPDATE`,
    [taskId]
  );

  if (!order.rowCount || !task.rowCount) return null;

  return {
    order: order.rows[0],
    task: task.rows[0],
  };
}

// Production notifications are written in the same transaction as the job.
async function notifyJob(client: PoolClient, taskId: string, audience: "queue" | "others" | "assigned" | "admins" | "employee" | "approver", type: string, title: string, message: string, key: string, employeeId: string | null = null) {
  const result = await client.query(`INSERT INTO public.production_notifications
    (recipient_user_id, task_id, order_id, notification_type, title, message, deduplication_key, priority)
    SELECT u.id, t.id, t.order_id, $3::text,
      CASE WHEN $3::text = 'job_ready' AND o.priority = 'urgent' THEN 'Urgent job available'
           WHEN $3::text = 'job_ready' AND o.priority = 'high' THEN 'High priority job available'
           ELSE $4::text END,
      t.step_name || ' (' || COALESCE(o.nlp_number,o.order_number) || COALESCE('-' || lpad(pd.design_number::text,GREATEST(2,length(pd.design_number::text)),'0') || ' ' || pd.design_name,'') || '): ' || $5, $6,
      CASE WHEN o.priority = 'urgent' THEN 'urgent' WHEN o.priority = 'high' THEN 'high' ELSE 'normal' END
    FROM public.production_order_tasks t
    JOIN public.production_orders o ON o.id = t.order_id
    LEFT JOIN public.production_designs pd ON pd.id=t.design_id AND pd.order_id=t.order_id
    CROSS JOIN public.app_users u
    LEFT JOIN public.employees e ON e.id = u.employee_id
    WHERE t.id = $1 AND u.is_active = true AND (
      ($2 = 'admins' AND u.role = 'admin') OR
      ($2 = 'approver' AND u.id=t.approver_user_id AND (u.role='admin' OR e.employment_status='active')) OR
      (u.role = 'employee' AND e.employment_status = 'active' AND (
        ($2 = 'employee' AND e.id = $7::uuid) OR
        ($2 = 'assigned' AND e.id = t.assigned_employee_id
          AND (t.department_id IS NULL OR ${departmentMatchSql("e", "t.department_id")})) OR
        ($2 = 'queue' AND t.assigned_employee_id IS NULL AND t.status = 'ready'
          AND o.status = 'active' AND ${departmentMatchSql("e", "t.department_id")}) OR
        ($2 = 'others' AND e.id IS DISTINCT FROM t.assigned_employee_id
          AND ${departmentMatchSql("e", "t.department_id")}
          AND EXISTS (SELECT 1 FROM public.production_notifications n
            WHERE n.recipient_user_id = u.id AND n.task_id = t.id
              AND n.notification_type = 'job_ready'))
      ))
    ) ON CONFLICT (recipient_user_id, deduplication_key) DO NOTHING`,
    [taskId, audience, type, title, message, key, employeeId]);
  return result.rowCount ?? 0;
}

async function notifyReady(client: PoolClient, task: any, key: string) {
  return await notifyJob(client, task.id, task.assigned_employee_id ? "assigned" : "queue", "job_ready", "New job available", "Ready to start. Open My Production.", key);
}

// Store production audit history.
async function logEvent(
  client: PoolClient,
  req: Request,
  orderId: string,
  taskId: string | null,
  action: string,
  before: string | null,
  after: string | null,
  details: Record<string, unknown> = {}
) {
  const event = await client.query(
    `INSERT INTO public.workflow_task_events
     (
       order_id,
       task_id,
       actor_user_id,
       action,
       previous_status,
       new_status,
       details
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING id, created_at`,
    [
      orderId,
      taskId,
      req.user!.userId,
      action,
      before,
      after,
      JSON.stringify(details),
    ]
  );
  if (!taskId) return;
  const current = await client.query(`SELECT * FROM public.production_order_tasks WHERE id = $1`, [taskId]);
  const task = current.rows[0];
  if (!task) return;
  await client.query(`INSERT INTO public.daily_report_events
    (department_id,work_date,source_event_id,actor_user_id,action,details,created_at)
    SELECT t.department_id, ($2::timestamptz AT TIME ZONE 'Asia/Kolkata')::date,
      $1,$3,$4,jsonb_build_object('task_id',t.id,'order_id',o.id,
      'order_number',COALESCE(o.nlp_number,o.order_number),'step_name',t.step_name,
      'previous_status',$5::text,'new_status',$6::text,'updated_by',$7::text,'event_details',$8::jsonb),$2
    FROM public.production_order_tasks t JOIN public.production_orders o ON o.id=t.order_id
    WHERE t.id=$9 AND t.department_id IS NOT NULL ON CONFLICT(source_event_id) DO NOTHING`,
    [event.rows[0].id,event.rows[0].created_at,req.user!.userId,action,before,after,req.user!.username,JSON.stringify(details),taskId]);
  const key = `${taskId}:${action}:${randomUUID()}`;
  if (action === "task_reassigned" || (task.assignment_mode !== "team" && ["task_started", "task_submitted", "task_approved", "task_rejected"].includes(action))) {
    await client.query(`UPDATE public.production_order_tasks SET assignment_mode = CASE WHEN assigned_employee_id IS NULL THEN 'department' ELSE 'individual' END WHERE id = $1`, [taskId]);
    await client.query(`UPDATE public.production_task_assignments SET assignment_status = 'removed', removed_at = NOW(), updated_at = NOW() WHERE task_id = $1 AND employee_id IS DISTINCT FROM $2::uuid AND assignment_status <> 'removed'`, [taskId, task.assigned_employee_id]);
    if (task.assigned_employee_id) {
      const state = task.status === 'completed' ? 'completed' : ['in_progress','awaiting_approval','needs_correction'].includes(task.status) ? 'in_progress' : 'assigned';
      await client.query(`INSERT INTO public.production_task_assignments (task_id, employee_id, assignment_role, assignment_source, assignment_status) VALUES ($1,$2,'lead',$3,$4) ON CONFLICT (task_id,employee_id) DO UPDATE SET assignment_role='lead', assignment_status=EXCLUDED.assignment_status, removed_at=NULL, updated_at=NOW()`, [taskId, task.assigned_employee_id, action === 'task_started' && req.user!.role === 'employee' ? 'self_claim' : 'admin', state]);
    }
  }
  if (action === 'task_started') {
    const person = await client.query(`SELECT concat_ws(' ',first_name,last_name) AS name FROM public.employees WHERE id=$1`, [task.assigned_employee_id]);
    await notifyJob(client, taskId, 'admins', 'job_accepted', 'Job started', `${person.rows[0]?.name || req.user!.username} started this job.`, key + ':admin');
    if (details.claimed_from_queue === true && task.assigned_employee_id) await notifyJob(client, taskId, 'others', 'job_taken', 'Job already taken', 'Another employee has taken this job. Please wait for the next available job.', key + ':others');
  } else if (action === 'task_reassigned') {
    if (details.previous_employee_id && details.previous_employee_id !== task.assigned_employee_id) await notifyJob(client, taskId, 'employee', 'job_reassigned', 'Job reassigned', 'This job is no longer assigned to you.', key + ':old', String(details.previous_employee_id));
    if (task.assigned_employee_id) await notifyJob(client, taskId, 'assigned', 'job_assigned', 'Job assigned to you', task.status === 'blocked' ? 'Upcoming job. Wait for prerequisites.' : 'Open My Production to view your job.', key + ':new');
    else if (task.status === 'ready') await notifyReady(client, task, key + ':queue');
  } else if (action === 'instructions_updated' || action === 'instructions_removed') {
    if (task.assigned_employee_id || task.status === 'ready') await notifyJob(client, taskId, task.assigned_employee_id ? 'assigned' : 'queue', 'instructions_updated', 'Job instructions changed', 'Open My Production to view current instructions.', key);
  } else if (action === 'task_submitted') {
    if(task.status==='awaiting_approval'&&task.approver_user_id) await notifyJob(client,taskId,'approver','job_submitted','Approval required','Review this operation.',key);
    await notifyJob(client, taskId, 'admins', 'job_submitted', 'Job submitted', 'An operation was submitted for completion.', key);
  } else if (action === 'task_approved' || action === 'task_rejected') {
    await notifyJob(client, taskId, 'assigned', action, 'Job review updated', action === 'task_approved' ? 'Your job was approved.' : 'Corrections are required.', key);
  }

}

// Check whether an employee is active and belongs
// to the required production department.
async function employeeEligible(
  client: PoolClient,
  employeeId: string,
  departmentId: string | null
): Promise<boolean> {
  const result = await client.query(
    `SELECT 1
     FROM public.employees e
     WHERE e.id = $1
       AND e.employment_status = 'active'
       AND (
         $2::uuid IS NULL
         OR ${departmentMatchSql("e", "$2::uuid")}
       )`,
    [employeeId, departmentId]
  );

  return (result.rowCount ?? 0) > 0;
}

// Admin may act on any task.
// Employees may act on their assigned tasks or
// unassigned tasks in their department queue.
async function canActOnTask(
  client: PoolClient,
  req: Request,
  task: any
): Promise<boolean> {
  if (req.user!.role === "admin") return true;

  const employeeId = req.user!.employeeId;
  if (!employeeId) return false;

  if (task.assigned_employee_id) {
    return (
      task.assigned_employee_id === employeeId &&
      (await employeeEligible(
        client,
        employeeId,
        task.department_id
      ))
    );
  }

  if (!task.department_id || task.assignment_mode !== "department" || task.status !== "ready") return false;

  return employeeEligible(
    client,
    employeeId,
    task.department_id
  );
}


const verificationTask = (t: any) =>
  [
    "PLATE_VERIFICATION",
    "MASTER_VERIFICATION",
    "DIGITAL_SETUP_VERIFICATION",
    "WL_SETUP_VERIFICATION",
    "FIRST_PRINT_VERIFICATION"
  ].includes(t.step_code);
async function saveVerification(c: PoolClient, req: Request, task: any) {
  const v = req.body?.verification;
  if (!task.requires_approval || !task.approver_user_id || !Array.isArray(v?.checks) || v.checks.length !== 6 || !v.checks.every((x: unknown) => x === true) || !asText(req.body?.note,2000)) return false;
  const data = v.evidence;
  if (typeof data !== 'string' || data.length > 550000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
  const bytes = Buffer.from(data,'base64');
  const pdf = bytes.subarray(0,5).toString() === '%PDF-';
  const png = bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpg = bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
  if (!bytes.length || bytes.length > 400000 || !(pdf || png || jpg)) return false;
  await c.query(`INSERT INTO public.production_verification_evidence(task_id,actor_user_id,checks,evidence,mime_type,note) VALUES($1,$2,$3::jsonb,$4,$5,$6)`,[task.id,req.user!.userId,JSON.stringify(v.checks),bytes,pdf?'application/pdf':png?'image/png':'image/jpeg',asText(req.body.note,2000)]);
  return true;
}
router.get('/tasks/:id/verification', async (req,res)=>{
  if(!uuid.test(String(req.params.id))) return fail(res,400,'Invalid task ID');
  const c=await pool.connect();try {
    const t=(await c.query('SELECT * FROM public.production_order_tasks WHERE id=$1',[req.params.id])).rows[0];
    if(!t || !verificationTask(t) || !(await canActOnTask(c,req,t) || t.approver_user_id===req.user!.userId)) return fail(res,403,'Access denied');
    const master=(await c.query(`SELECT l.master_id,l.approved_record_id,l.artwork_revision,l.sample_revision,l.customer_po_number,m.physical_location,m.master_sample_reference FROM public.pre_order_production_links l LEFT JOIN public.pre_order_master_library m ON m.master_id=l.master_id WHERE l.production_order_id=$1 AND (l.production_design_id=$2 OR (l.production_design_id IS NULL AND (SELECT count(*) FROM public.pre_order_production_links x WHERE x.production_order_id=l.production_order_id)=1 AND (SELECT count(*) FROM public.production_designs d WHERE d.order_id=l.production_order_id)=1)) ORDER BY l.production_design_id NULLS LAST LIMIT 1`,[t.order_id,t.design_id])).rows[0];
    const history=(await c.query(`SELECT id,checks,mime_type,note,created_at,actor_user_id FROM public.production_verification_evidence WHERE task_id=$1 ORDER BY id DESC`,[t.id])).rows;
    return res.json({master,history});
  }catch(e){return errorResponse(res,e);}finally{c.release();}
});
router.get('/tasks/:id/verification/:evidenceId',async(req,res)=>{
  if(!uuid.test(String(req.params.id)) || !/^\d{1,18}$/.test(String(req.params.evidenceId))) return fail(res,400,'Invalid ID');
  const c=await pool.connect();try{
    const t=(await c.query('SELECT * FROM public.production_order_tasks WHERE id=$1',[req.params.id])).rows[0];
    if(!t || !(await canActOnTask(c,req,t) || t.approver_user_id===req.user!.userId)) return fail(res,403,'Access denied');
    const f=(await c.query('SELECT evidence,mime_type FROM public.production_verification_evidence WHERE task_id=$1 AND id=$2',[t.id,req.params.evidenceId])).rows[0];
    if(!f)return fail(res,404,'Evidence not found');
    res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.attachment('verification.'+(f.mime_type==='application/pdf'?'pdf':f.mime_type==='image/png'?'png':'jpg'));return res.send(f.evidence);
  }catch(e){return errorResponse(res,e);}finally{c.release();}
});

// Unlock blocked tasks only after every prerequisite
// has completed or been skipped.
// Mark the production order completed when all tasks finish.
async function unlockAndFinish(
  client: PoolClient,
  orderId: string,
  designId: string
) {
  const released = await client.query(
    `UPDATE public.production_order_tasks t
     SET
       status = 'ready',
       updated_at = NOW()
     WHERE t.order_id = $1
       AND t.design_id = $2
       AND t.status = 'blocked'
       AND NOT EXISTS (
         SELECT 1
         FROM public.production_task_dependencies d
         JOIN public.production_order_tasks p
           ON p.id = d.prerequisite_task_id
          AND p.order_id = d.order_id AND p.design_id = d.design_id
         WHERE d.task_id = t.id AND d.order_id = t.order_id AND d.design_id = t.design_id
           AND (p.status NOT IN ('completed', 'skipped') OR (p.step_code IN ('PLATE_VERIFICATION','MASTER_VERIFICATION','DIGITAL_SETUP_VERIFICATION','WL_SETUP_VERIFICATION','FIRST_PRINT_VERIFICATION') AND p.status <> 'completed'))
       ) RETURNING t.*`,
    [orderId, designId]
  );

  for (const task of released.rows) await notifyReady(client, task, `${task.id}:ready`);

  const summary = await client.query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (
         WHERE design_id IS NOT NULL AND status IN ('completed', 'skipped')
       )::int AS done
     FROM public.production_order_tasks
     WHERE order_id = $1`,
    [orderId]
  );

  const { total, done } = summary.rows[0];

  if (total > 0 && total === done) {
    await client.query(
      `UPDATE public.production_orders
       SET
         status = 'completed',
         completed_at = NOW(),
         updated_at = NOW()
       WHERE id = $1
         AND status = 'active'
         AND NOT EXISTS (SELECT 1 FROM public.production_designs d WHERE d.order_id = $1 AND NOT EXISTS (SELECT 1 FROM public.production_order_tasks t WHERE t.order_id = $1 AND t.design_id = d.id))`,
      [orderId]
    );
  }
}

// =====================================================
// GET WORKFLOW DEPARTMENTS
// GET /api/production/departments
// =====================================================

router.get("/departments", requireRole("admin", "employee"), async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, code, name, is_active
       FROM public.workflow_departments
       WHERE is_active = true
       ORDER BY name`
    );

    return res.json({
      success: true,
      departments: result.rows,
    });
  } catch (error) {
    return errorResponse(res, error);
  }
});

// =====================================================
// GET PRODUCTION TEMPLATE
// GET /api/production/template
// =====================================================

router.get("/template", requireRole("admin", "employee"), async (_req, res) => {
  try {
    const templateResult = await pool.query(
      `SELECT *
       FROM public.workflow_templates
       WHERE code = 'COMPANY_PRODUCTION'
       ORDER BY version DESC
       LIMIT 1`
    );

    if (!templateResult.rowCount) {
      return fail(
        res,
        404,
        "Company workflow template not found."
      );
    }

    const template = templateResult.rows[0];

    const [steps, dependencies, conditionalDependencies] = await Promise.all([
      pool.query(
        `SELECT
           s.*,
           d.name AS department_name,
           e.employee_code AS default_employee_code
         FROM public.workflow_template_steps s
         LEFT JOIN public.workflow_departments d
           ON d.id = s.department_id
         LEFT JOIN public.employees e
           ON e.id = s.default_employee_id
         WHERE s.template_id = $1 AND NOT s.is_archived
         ORDER BY s.display_order, s.name`,
        [template.id]
      ),
      pool.query(
        `SELECT step_id, prerequisite_step_id
         FROM public.workflow_step_dependencies
         WHERE template_id = $1`,
        [template.id]
      ),
      pool.query(`SELECT step_id, prerequisite_step_id FROM public.workflow_conditional_dependencies WHERE template_id=$1`, [template.id]),
    ]);

    return res.json({
      success: true,
      template,
      steps: steps.rows,
      required_by_method: Object.fromEntries(operationMethods.map(method => [method, effectiveRequiredCodes(steps.rows, method)])),
      inherited_master_codes: inheritedMasterCodes,
      dependencies: dependencies.rows,
      conditional_dependencies: conditionalDependencies.rows,
    });
  } catch (error) {
    return errorResponse(res, error);
  }
});

// Template edits are serialized with order creation. Archived steps remain
// in the dependency graph so omitted steps can still be traversed.
router.get("/approvers", requireRole("admin"), async (_req,res)=>{try{const r=await pool.query(`SELECT u.id,u.role,CASE WHEN u.role='admin' THEN u.username ELSE concat_ws(' ',e.first_name,e.last_name) END AS name FROM public.app_users u LEFT JOIN public.employees e ON e.id=u.employee_id WHERE u.is_active AND (u.role='admin' OR (u.role='employee' AND e.employment_status='active')) ORDER BY name`);return res.json({approvers:r.rows});}catch(e){return errorResponse(res,e);}});
const inheritedMasterCodes = ["ARTWORK", "DIGITAL", "SAMPLE", "SAMPLE_DELIVERY", "SAMPLE_APPROVAL", "CUSTOMER_PO"];
const operationMethods = ["OP", "MOP", "DP", "WL"];
// Mandatory operations are configured in the database.
function effectiveRequiredCodes(steps: Pick<Step, "step_code" | "is_required" | "is_archived" | "applicable_methods">[], method: string): string[] {
  return [...new Set([...steps.filter(step => !step.is_archived && step.is_required && step.applicable_methods?.includes(method)).map(step => step.step_code)])];
}
function validOperationMethods(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(v => typeof v === "string" && operationMethods.includes(v)) && new Set(value).size === value.length;
}

function validConditionalParents(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(v => typeof v === "string" && uuid.test(v));
}

// Validate active edges touching the changed operation, leaving unrelated legacy
// configuration untouched. Called inside the template mutation transaction.
async function operationMethodIssue(client: PoolClient, templateId: string, stepId: string): Promise<string | null> {
  const result = await client.query(`
    WITH edges AS (
      SELECT step_id, prerequisite_step_id, false AS conditional FROM public.workflow_step_dependencies WHERE template_id=$1
      UNION ALL
      SELECT step_id, prerequisite_step_id, true AS conditional FROM public.workflow_conditional_dependencies WHERE template_id=$1
    )
    SELECT c.name AS child_name, p.name AS parent_name, c.applicable_methods AS child_methods,
           p.applicable_methods AS parent_methods, e.conditional
    FROM edges e
    JOIN public.workflow_template_steps c ON c.id=e.step_id AND c.template_id=$1
    JOIN public.workflow_template_steps p ON p.id=e.prerequisite_step_id AND p.template_id=$1
    WHERE NOT c.is_archived AND NOT p.is_archived AND (c.id=$2 OR p.id=$2)`, [templateId, stepId]);
  for (const edge of result.rows) {
    const child = edge.child_methods, parent = edge.parent_methods;
    if (!validOperationMethods(child) || !validOperationMethods(parent)) return `Invalid production methods: ${edge.child_name} / ${edge.parent_name}.`;
    const compatible = edge.conditional ? child.some(m => parent.includes(m)) : child.every(m => parent.includes(m));
    if (!compatible) return `${edge.child_name}: ${edge.parent_name} has incompatible production methods for ${edge.conditional ? "If selected" : "Always"}.`;
  }
  return null;
}

// Template row lock in each mutation serializes duplicate checks.
async function duplicateOperationName(client: PoolClient, templateId: string, department: string, name: string, excludeId: string | null = null) {
  const result = await client.query(`SELECT 1 FROM public.workflow_template_steps WHERE template_id=$1 AND department_id=$2 AND NOT is_archived AND lower(btrim(name))=lower(btrim($3)) AND ($4::uuid IS NULL OR id<>$4::uuid) LIMIT 1`, [templateId,department,name,excludeId]);
  return Boolean(result.rowCount);
}

router.post("/template/reset-workflow", requireRole("admin"), async (req,res)=>{
  if(req.body?.confirm !== "RESET") return fail(res,400,"Reset confirmation required.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const t=await client.query(`SELECT id FROM public.workflow_templates WHERE code='COMPANY_PRODUCTION' ORDER BY version DESC LIMIT 1 FOR UPDATE`);
    const id=t.rows[0]?.id;
    if(!id){await client.query("ROLLBACK");return fail(res,404,"Company workflow template not found.");}
    const mandatory=await client.query(`UPDATE public.workflow_template_steps SET is_required=false WHERE template_id=$1 AND is_required`,[id]);
    const always=await client.query(`DELETE FROM public.workflow_step_dependencies WHERE template_id=$1`,[id]);
    const conditional=await client.query(`DELETE FROM public.workflow_conditional_dependencies WHERE template_id=$1`,[id]);
    await client.query("COMMIT");
    return res.json({success:true,mandatory:mandatory.rowCount,always:always.rowCount,conditional:conditional.rowCount});
  }catch(e){await client.query("ROLLBACK");return errorResponse(res,e);}finally{client.release();}
});

router.post("/template/steps", requireRole("admin"), async (req, res) => {
  const isRequired = req.body?.is_required ?? false;
  if (typeof isRequired !== "boolean") return fail(res,400,"Invalid mandatory operation setting.");
  const methods = req.body?.applicable_methods ?? operationMethods;
  if (!validOperationMethods(methods)) return fail(res,400,"Select valid production methods.");
  const name = asText(req.body?.name, 200);
  const department = req.body?.department_id;
  const parents = req.body?.prerequisite_ids ?? [];
  const conditional = req.body?.conditional_prerequisite_ids ?? [];
  if (!validConditionalParents(conditional)) return fail(res,400,"Invalid conditional prerequisites.");
  if (!name || typeof department !== "string" || !uuid.test(department) || !Array.isArray(parents) || parents.some((id: unknown) => typeof id !== "string" || !uuid.test(id))) return fail(res, 400, "Invalid operation details.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const t = await client.query(`SELECT id FROM public.workflow_templates WHERE code='COMPANY_PRODUCTION' ORDER BY version DESC LIMIT 1 FOR UPDATE`);
    if (!t.rowCount) { await client.query("ROLLBACK"); return fail(res,404,"Template not found."); }
    const id = t.rows[0].id;
    const d = await client.query(`SELECT id FROM public.workflow_departments WHERE id=$1 AND is_active`, [department]);
    const unique = [...new Set<string>(parents)];
    const optional = [...new Set<string>(conditional)];
    if(optional.some(p=>unique.includes(p))) { await client.query("ROLLBACK"); return fail(res,400,"Choose only one dependency type per operation."); }
    const allParents = [...unique,...optional];
    const valid = await client.query(`SELECT id FROM public.workflow_template_steps WHERE template_id=$1 AND NOT is_archived AND id=ANY($2::uuid[])`, [id,allParents]);
    if (!d.rowCount || valid.rowCount !== allParents.length) { await client.query("ROLLBACK"); return fail(res,400,"Invalid department or prerequisite."); }
    if(await duplicateOperationName(client,id,department,name)){await client.query("ROLLBACK");return fail(res,409,"An active operation with this name already exists in this department.");}
    const approver = req.body?.requires_approval===true ? req.body?.approver_user_id : null;
    if(req.body?.requires_approval===true){if(typeof approver!=="string"||!uuid.test(approver)){await client.query("ROLLBACK");return fail(res,400,"Select an approver.");}const u=await client.query(`SELECT u.id FROM public.app_users u LEFT JOIN public.employees e ON e.id=u.employee_id WHERE u.id=$1 AND u.is_active AND (u.role='admin' OR (u.role='employee' AND e.employment_status='active'))`,[approver]);if(!u.rowCount){await client.query("ROLLBACK");return fail(res,400,"Approver is inactive.");}}
    const step = await client.query(`INSERT INTO public.workflow_template_steps (template_id,step_code,name,department_id,is_required,requires_approval,approver_user_id,applicable_methods,display_order) VALUES ($1,$2,$3,$4,$8,$5,$6,$7,(SELECT COALESCE(MAX(display_order),0)+1 FROM public.workflow_template_steps WHERE template_id=$1)) RETURNING *`, [id,`CUSTOM_${randomUUID()}`,name,department,req.body?.requires_approval===true,approver,methods,isRequired]);
    for (const parent of unique) await client.query(`INSERT INTO public.workflow_step_dependencies (template_id,step_id,prerequisite_step_id) VALUES ($1,$2,$3)`,[id,step.rows[0].id,parent]);
    for(const parent of optional) await client.query(`INSERT INTO public.workflow_conditional_dependencies (template_id,step_id,prerequisite_step_id) VALUES ($1,$2,$3)`,[id,step.rows[0].id,parent]);
    const methodIssue = await operationMethodIssue(client,id,step.rows[0].id);
    if(methodIssue){await client.query("ROLLBACK");return fail(res,409,methodIssue);}
    await client.query("COMMIT"); return res.status(201).json({success:true,step:step.rows[0]});
  } catch(error) { await client.query("ROLLBACK"); return errorResponse(res,error); } finally { client.release(); }
});
router.patch("/template/steps/:id", requireRole("admin"), async (req,res) => {
  const id=String(req.params.id), body=req.body ?? {};
  if(body.is_required !== undefined && typeof body.is_required !== "boolean") return fail(res,400,"Invalid mandatory operation setting.");
  const name=asText(body.name,200), department=body.department_id, parents=body.prerequisite_ids;
  if(!uuid.test(id)||!name||typeof body.name!=="string"||body.name.trim().length>200||typeof department!=="string"||!uuid.test(department)||!Array.isArray(parents)||parents.some((p:unknown)=>typeof p!=="string"||!uuid.test(p))||typeof body.requires_approval!=="boolean") return fail(res,400,"Invalid operation details.");
  const unique=[...new Set<string>(parents)];
  const conditional=body.conditional_prerequisite_ids;
  if(conditional!==undefined && !validConditionalParents(conditional)) return fail(res,400,"Invalid conditional prerequisites.");
  const optional=conditional===undefined?undefined:[...new Set<string>(conditional)];
  if(optional?.some(p=>p===id||unique.includes(p))) return fail(res,400,"Invalid or duplicate dependency type.");
  if(unique.includes(id)) return fail(res,400,"An operation cannot depend on itself.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const t=await client.query(`SELECT id FROM public.workflow_templates WHERE code='COMPANY_PRODUCTION' ORDER BY version DESC LIMIT 1 FOR UPDATE`);
    const templateId=t.rows[0]?.id;
    const found=await client.query(`SELECT * FROM public.workflow_template_steps WHERE id=$1 AND template_id=$2 AND NOT is_archived`,[id,templateId??null]);
    const reject=async(code:number,message:string)=>{await client.query("ROLLBACK");return fail(res,code,message);};
    if(!found.rowCount) return await reject(404,"Operation not found.");
    const methods = body.applicable_methods ?? found.rows[0].applicable_methods;
    if(!validOperationMethods(methods)) return await reject(400,"Select valid production methods.");
    if(await duplicateOperationName(client,templateId,department,name,id)) return await reject(409,"An active operation with this name already exists in this department.");
    const d=await client.query(`SELECT id FROM public.workflow_departments WHERE id=$1 AND is_active`,[department]);
    const valid=await client.query(`SELECT id FROM public.workflow_template_steps WHERE template_id=$1 AND NOT is_archived AND id=ANY($2::uuid[])`,[templateId,[...unique,...(optional??[])]]);
    if(!d.rowCount||valid.rowCount!==unique.length+(optional?.length??0)) return await reject(400,"Invalid department or prerequisite.");
    const approver=body.requires_approval?body.approver_user_id:null;
    if(body.requires_approval){
      if(typeof approver!=="string"||!uuid.test(approver)) return await reject(400,"Select an approver.");
      const u=await client.query(`SELECT u.id FROM public.app_users u LEFT JOIN public.employees e ON e.id=u.employee_id WHERE u.id=$1 AND u.is_active AND (u.role='admin' OR (u.role='employee' AND e.employment_status='active'))`,[approver]);
      if(!u.rowCount) return await reject(400,"Approver is inactive.");
    }
    // Preserve archived prerequisite links: legacy order creation traverses them.
    await client.query(`DELETE FROM public.workflow_step_dependencies d USING public.workflow_template_steps p WHERE d.template_id=$1 AND d.step_id=$2 AND p.id=d.prerequisite_step_id AND NOT p.is_archived`,[templateId,id]);
    for(const parent of unique) await client.query(`INSERT INTO public.workflow_step_dependencies (template_id,step_id,prerequisite_step_id) VALUES ($1,$2,$3)`,[templateId,id,parent]);
    if(optional!==undefined){
      await client.query(`DELETE FROM public.workflow_conditional_dependencies d USING public.workflow_template_steps p WHERE d.template_id=$1 AND d.step_id=$2 AND p.id=d.prerequisite_step_id AND NOT p.is_archived`,[templateId,id]);
      for(const parent of optional) await client.query(`INSERT INTO public.workflow_conditional_dependencies (template_id,step_id,prerequisite_step_id) VALUES ($1,$2,$3)`,[templateId,id,parent]);
    }
    const overlap=await client.query(`SELECT 1 FROM public.workflow_step_dependencies h JOIN public.workflow_conditional_dependencies c USING(template_id,step_id,prerequisite_step_id) WHERE h.template_id=$1 AND h.step_id=$2 LIMIT 1`,[templateId,id]);
    if(overlap.rowCount) return await reject(400,"Choose only one dependency type per operation.");
    const cycle=await client.query(`WITH RECURSIVE edges AS (SELECT step_id,prerequisite_step_id FROM public.workflow_step_dependencies WHERE template_id=$1 UNION SELECT step_id,prerequisite_step_id FROM public.workflow_conditional_dependencies WHERE template_id=$1), reach(node) AS (SELECT prerequisite_step_id FROM edges WHERE step_id=$2 UNION SELECT d.prerequisite_step_id FROM edges d JOIN reach r ON d.step_id=r.node) SELECT 1 FROM reach WHERE node=$2 LIMIT 1`,[templateId,id]);
    if(cycle.rowCount) return await reject(409,"These prerequisites create a circular dependency.");
    const updated=await client.query(`UPDATE public.workflow_template_steps SET name=$3,department_id=$4,requires_approval=$5,approver_user_id=$6,applicable_methods=$7,is_required=$8 WHERE id=$1 AND template_id=$2 RETURNING *`,[id,templateId,name,department,body.requires_approval,approver,methods,body.is_required ?? found.rows[0].is_required]);
    const methodIssue = await operationMethodIssue(client,templateId,id);
    if(methodIssue) return await reject(409,methodIssue);
    await client.query("COMMIT"); return res.json({success:true,step:updated.rows[0]});
  } catch(error){await client.query("ROLLBACK");return errorResponse(res,error);} finally{client.release();}
});
// Archived operations are retained for historical tasks and legacy graph traversal.
router.get("/template/archived", requireRole("admin"), async (_req,res)=>{
  try {
    const r=await pool.query(`SELECT s.*,d.name AS department_name FROM public.workflow_template_steps s LEFT JOIN public.workflow_departments d ON d.id=s.department_id WHERE s.template_id=(SELECT id FROM public.workflow_templates WHERE code='COMPANY_PRODUCTION' ORDER BY version DESC LIMIT 1) AND s.is_archived ORDER BY s.name`);
    return res.json({steps:r.rows});
  } catch(error){return errorResponse(res,error);}
});
async function changeOperationAvailability(req: Request,res: Response,active:boolean){
  const id=String(req.params.id);
  if(!uuid.test(id)) return fail(res,400,"Invalid operation ID.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const t=await client.query(`SELECT id FROM public.workflow_templates WHERE code='COMPANY_PRODUCTION' ORDER BY version DESC LIMIT 1 FOR UPDATE`);
    const templateId=t.rows[0]?.id;
    const reject=async(code:number,message:string)=>{await client.query("ROLLBACK");return fail(res,code,message);};
    const found=await client.query(`SELECT * FROM public.workflow_template_steps WHERE id=$1 AND template_id=$2`,[id,templateId??null]);
    if(!found.rowCount) return await reject(404,"Operation not found.");
    const step=found.rows[0];

    if(step.is_archived===!active){await client.query("COMMIT");return res.json({success:true});}
    if(!active){
      if(step.is_required) return await reject(409,"Change this operation to Optional before deactivation.");
      const children=await client.query(`SELECT s.name FROM public.workflow_step_dependencies d JOIN public.workflow_template_steps s ON s.id=d.step_id WHERE d.template_id=$1 AND d.prerequisite_step_id=$2 AND NOT s.is_archived LIMIT 1`,[templateId,id]);
      if(children.rowCount) return await reject(409,`Required by ${children.rows[0].name}. Change that dependency before deactivation.`);
    } else {
      if(await duplicateOperationName(client,templateId,step.department_id,step.name,id)) return await reject(409,"An active operation with this name already exists in this department.");
      const dept=await client.query(`SELECT 1 FROM public.workflow_departments WHERE id=$1 AND is_active`,[step.department_id]);
      if(!dept.rowCount||!validOperationMethods(step.applicable_methods)) return await reject(409,"Operation department or methods are no longer valid.");
      const parents=await client.query(`SELECT p.name FROM public.workflow_step_dependencies d JOIN public.workflow_template_steps p ON p.id=d.prerequisite_step_id WHERE d.template_id=$1 AND d.step_id=$2 AND p.is_archived LIMIT 1`,[templateId,id]);
      if(parents.rowCount) return await reject(409,`Reactivate prerequisite ${parents.rows[0].name} first.`);
      if(step.requires_approval && !(await client.query(`SELECT 1 FROM public.app_users u LEFT JOIN public.employees e ON e.id=u.employee_id WHERE u.id=$1 AND u.is_active AND (u.role='admin' OR (u.role='employee' AND e.employment_status='active'))`,[step.approver_user_id])).rowCount) return await reject(409,"Operation approver is inactive or missing.");
      const cycle=await client.query(`WITH RECURSIVE edges AS (SELECT step_id,prerequisite_step_id FROM public.workflow_step_dependencies WHERE template_id=$1 UNION SELECT step_id,prerequisite_step_id FROM public.workflow_conditional_dependencies WHERE template_id=$1), reach(node) AS (SELECT prerequisite_step_id FROM edges WHERE step_id=$2 UNION SELECT d.prerequisite_step_id FROM edges d JOIN reach r ON d.step_id=r.node) SELECT 1 FROM reach WHERE node=$2 LIMIT 1`,[templateId,id]);
      if(cycle.rowCount) return await reject(409,"These prerequisites create a circular dependency.");
    }
    await client.query(`UPDATE public.workflow_template_steps SET is_archived=$3 WHERE id=$1 AND template_id=$2`,[id,templateId,!active]);
    if(active){const methodIssue=await operationMethodIssue(client,templateId,id);if(methodIssue)return await reject(409,methodIssue);}
    await client.query("COMMIT");return res.json({success:true});
  } catch(error){await client.query("ROLLBACK");return errorResponse(res,error);} finally{client.release();}
}
// OM 2.10: physical deletion is separate from archival.
router.delete("/template/steps/:id/permanent", requireRole("admin"), async (req,res)=>{
  const id=String(req.params.id);
  if(!uuid.test(id)) return fail(res,400,"Invalid operation ID.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const reject=async(code:number,message:string)=>{await client.query("ROLLBACK");return fail(res,code,message);};
    const t=await client.query(`SELECT id FROM public.workflow_templates WHERE code='COMPANY_PRODUCTION' ORDER BY version DESC LIMIT 1 FOR UPDATE`);
    const templateId=t.rows[0]?.id;
    // Serialize against task creation and dependency changes, including concurrent inserts.
    await client.query(`LOCK TABLE public.production_order_tasks, public.workflow_step_dependencies, public.workflow_conditional_dependencies IN SHARE ROW EXCLUSIVE MODE`);
    const found=await client.query(`SELECT * FROM public.workflow_template_steps WHERE id=$1 AND template_id=$2 FOR UPDATE`,[id,templateId??null]);
    if(!found.rowCount) return await reject(404,"Operation not found.");
    const used=await client.query(`SELECT 1 FROM public.production_order_tasks WHERE template_step_id=$1 LIMIT 1`,[id]);
    if(used.rowCount) return await reject(409,"This operation is linked to production history. Deactivate it instead.");
    const linked=await client.query(`SELECT 1 FROM public.workflow_step_dependencies WHERE step_id=$1 OR prerequisite_step_id=$1 UNION ALL SELECT 1 FROM public.workflow_conditional_dependencies WHERE step_id=$1 OR prerequisite_step_id=$1 LIMIT 1`,[id]);
    if(linked.rowCount) return await reject(409,"Remove existing dependency links before permanent deletion.");
    // Do not allow cascading deletion of any additional foreign-key references.
    const refs=await client.query(`SELECT ns.nspname AS schema_name, cl.relname AS table_name, a.attname AS column_name FROM pg_constraint c JOIN pg_class cl ON cl.oid=c.conrelid JOIN pg_namespace ns ON ns.oid=cl.relnamespace JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1] JOIN pg_attribute target ON target.attrelid=c.confrelid AND target.attnum=c.confkey[1] WHERE c.contype='f' AND c.confrelid='public.workflow_template_steps'::regclass AND cardinality(c.conkey)=1 AND target.attname='id'`);
    const quote=(v:string)=>'"'+v.replace(/"/g,'""')+'"';
    for(const r of refs.rows){
      const table=quote(r.schema_name)+'.'+quote(r.table_name);
      await client.query(`LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE`);
      if((await client.query(`SELECT 1 FROM ${table} WHERE ${quote(r.column_name)}=$1 LIMIT 1`,[id])).rowCount) return await reject(409,"This operation has existing references. Deactivate it instead.");
    }
    await client.query(`DELETE FROM public.workflow_template_steps WHERE id=$1 AND template_id=$2`,[id,templateId]);
    await client.query("COMMIT");return res.json({success:true});
  } catch(error){await client.query("ROLLBACK");if((error as {code?:string})?.code==="23503")return fail(res,409,"This operation has existing references. Deactivate it instead.");return errorResponse(res,error);} finally{client.release();}
});
// Preserve the legacy DELETE contract: removal is archival, never physical deletion.
router.delete("/template/steps/:id", requireRole("admin"), (req,res)=>changeOperationAvailability(req,res,false));
router.patch("/template/steps/:id/availability", requireRole("admin"), (req,res)=>{
  if(typeof req.body?.active!=="boolean") return fail(res,400,"Invalid availability setting.");
  return changeOperationAvailability(req,res,req.body.active);
});

// =====================================================
// GET PRODUCTION ORDERS
// GET /api/production/orders
// =====================================================

router.get("/orders", requireRole("admin"), async (req, res) => {
  try {
    const admin = req.user!.role === "admin";

    const result = await pool.query(
      `SELECT
         o.*,
         (SELECT MAX(pt.updated_at) FROM public.production_order_tasks pt WHERE pt.order_id=o.id) AS read_changed_at,
         TO_CHAR(o.order_date, 'YYYY-MM-DD') AS order_date,
         TO_CHAR(o.delivery_date, 'YYYY-MM-DD') AS delivery_date,
         (SELECT concat_ws(' ', e.first_name, e.last_name) FROM public.employees e WHERE e.id=o.owner_employee_id) AS owner_name,
         (SELECT COUNT(*)::int FROM public.production_designs pd WHERE pd.order_id = o.id) AS design_count,
         (SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.design_number), '[]'::jsonb) FROM (
           SELECT pd.id, pd.design_number, pd.design_name, pd.quantity, pd.print_method,
             TO_CHAR(pd.delivery_date, 'YYYY-MM-DD') AS delivery_date,
             pd.xmin::text AS wg_read_version,
             EXISTS (SELECT 1 FROM public.wg_read_legacy_versions b WHERE b.scope='production-product' AND b.record_key=pd.id::text AND b.version=pd.xmin::text) AS wg_read_legacy,
             (SELECT MAX(pt.updated_at) FROM public.production_order_tasks pt WHERE pt.design_id=pd.id) AS read_changed_at,
             (SELECT COUNT(*)::int FROM public.production_order_tasks pt WHERE pt.design_id=pd.id) AS total_tasks,
             (SELECT COUNT(*)::int FROM public.production_order_tasks pt WHERE pt.design_id=pd.id AND pt.status IN ('completed','skipped')) AS completed_tasks
           FROM public.production_designs pd WHERE pd.order_id=o.id
         ) d) AS designs,
         COUNT(t.id)::int AS total_tasks,
         COUNT(t.id) FILTER (
           WHERE t.status IN ('completed', 'skipped')
         )::int AS completed_tasks
       FROM public.production_orders o
       LEFT JOIN public.production_order_tasks t
         ON t.order_id = o.id
       WHERE $1::boolean
          OR EXISTS (
            SELECT 1
            FROM public.production_order_tasks x
            JOIN public.employees e
              ON e.id = $2::uuid
             AND e.employment_status = 'active'
            WHERE x.order_id = o.id
              AND (
                x.assigned_employee_id = e.id
                OR (
                  x.assigned_employee_id IS NULL
                  AND x.department_id IS NOT NULL
                  AND ${departmentMatchSql(
                    "e",
                    "x.department_id"
                  )}
                )
              )
          )
       GROUP BY o.id
       ORDER BY o.created_at DESC
       LIMIT 200`,
      [admin, req.user!.employeeId]
    );

    return res.json({
      success: true,
      orders: result.rows,
    });
  } catch (error) {
    return errorResponse(res, error);
  }
});

// =====================================================
// EMPLOYEE DEPARTMENT QUEUE
// GET /api/production/my-tasks
// =====================================================

router.get(
  "/my-tasks",
  requireRole("employee"),
  async (req, res) => {
    try {
      const employeeId = req.user!.employeeId;

      if (!employeeId) {
        return fail(
          res,
          403,
          "Employee account is not linked to an employee record."
        );
      }

      const result = await pool.query(
        `SELECT
           t.*,
           o.order_number,
           o.customer_name,
           COALESCE(pd.design_name, o.product_name) AS product_name,
           pd.design_name, pd.design_number, pd.quantity AS design_quantity, pd.print_method AS design_print_method,
           o.priority,
           TO_CHAR(COALESCE(pd.delivery_date,o.delivery_date), 'YYYY-MM-DD') AS delivery_date,
           d.name AS department_name,
           CASE
             WHEN t.approver_user_id = $2::uuid AND t.status = 'awaiting_approval' AND o.status='active' THEN 'approval'
             WHEN t.assigned_employee_id = $1::uuid
               THEN 'assigned'
             ELSE 'department_queue'
           END AS queue_type
         FROM public.production_order_tasks t
         JOIN public.production_orders o
           ON o.id = t.order_id
         LEFT JOIN public.production_designs pd ON pd.id = t.design_id AND pd.order_id = t.order_id
         LEFT JOIN public.workflow_departments d
           ON d.id = t.department_id
         JOIN public.employees e
           ON e.id = $1::uuid
          AND e.employment_status = 'active'
         WHERE (
             (t.approver_user_id=$2::uuid AND t.status='awaiting_approval' AND o.status='active') OR
             (t.assigned_employee_id = e.id
               AND (t.department_id IS NULL OR ${departmentMatchSql("e", "t.department_id")}))
             OR (
                o.status = 'active'
                AND t.status = 'ready' AND t.assignment_mode = 'department'
                AND
               t.assigned_employee_id IS NULL
               AND t.department_id IS NOT NULL
               AND ${departmentMatchSql(
                 "e",
                 "t.department_id"
               )}
             )
           )
         ORDER BY
           CASE t.status
             WHEN 'ready' THEN 0
             WHEN 'in_progress' THEN 1
             WHEN 'needs_correction' THEN 2
             ELSE 3
           END,
           o.created_at DESC`,
        [employeeId, req.user!.userId]
      );

      return res.json({
        success: true,
        tasks: result.rows,
      });
    } catch (error) {
      return errorResponse(res, error);
    }
  }
);

// =====================================================
// CREATE PRODUCTION ORDER
// POST /api/production/orders
//
// Corrected:
// 1. Explicit order number generation.
// 2. Required steps included automatically.
// 3. Skipped optional steps do not break dependencies.
// 4. Department queues remain unassigned by default.
// 5. Workflow cycles are rejected.
// =====================================================

router.post(
  "/orders",
  requireRole("admin", "employee"),
  async (req, res) => {
    // Combined conversion uses an ordered master_ids array matching designs.
    const approvedId = req.body?.approved_record_id == null ? null : String(req.body.approved_record_id);
    const legacyId = req.body?.master_id == null ? null : String(req.body.master_id);
    const rawMasters = req.body?.master_ids;
    const combined = rawMasters !== undefined;
    if (combined && (!Array.isArray(rawMasters) || rawMasters.length < 2 || rawMasters.length > 50 || approvedId !== null || legacyId !== null)) return fail(res,400,"Provide 2–50 master IDs without a single master reference.");
    if (approvedId !== null && legacyId !== null) return fail(res,400,"Select only one approved record.");
    const masterIds: string[] = combined ? rawMasters.map(String) : [approvedId ?? legacyId].filter((id): id is string => id !== null);
    if (masterIds.some(id => !/^[1-9][0-9]{0,18}$/.test(id)) || new Set(masterIds).size !== masterIds.length) return fail(res,400,"Invalid or duplicate master ID.");
    if (req.user!.role !== "admin" && !masterIds.length) return fail(res,403,"Employees can create orders only from an approved master.");
    const customer = asText(req.body?.customer_name);
    let product = asText(req.body?.product_name);
    const quantity = Number(req.body?.quantity);
    const unit = asText(req.body?.unit, 40) || "pieces";
    const priority = req.body?.priority ?? "normal";
    const deliveryDate = req.body?.delivery_date ?? null;
    const selected = req.body?.selected_step_codes;
    const rawDesigns = req.body?.designs;
    if (rawDesigns !== undefined && (!Array.isArray(rawDesigns) || !rawDesigns.length || rawDesigns.length > 100)) return fail(res, 400, "Provide 1–100 designs.");
    const designs: { name: string; description: string | null; quantity: number | null; unit: string; printMethod: string | null; deliveryDate: string | null; selected: string[] }[] = [];
    const inputs = rawDesigns ?? [{ design_name: product, quantity, unit, print_method: req.body?.print_method, delivery_date: deliveryDate, selected_step_codes: selected }];
    for (const item of inputs) {
      const name = asText(item?.design_name);
      const rawQty = item?.quantity;
      const qty = rawQty == null || rawQty === "" ? null : (typeof rawQty === "number" || typeof rawQty === "string" ? Number(rawQty) : NaN);
      const codes = item?.selected_step_codes ?? selected;
      const method = asText(item?.print_method ?? req.body?.print_method, 10).toUpperCase() || null;
      const date = item?.delivery_date ?? deliveryDate;
      const designUnit = asText(item?.unit, 40) || unit;
      if (!name || (qty !== null && (!Number.isFinite(qty) || qty <= 0)) || !Array.isArray(codes) || !codes.length || codes.length > 100 || codes.some((c: unknown) => typeof c !== "string") || (method && !["OP", "MOP", "DP", "WL"].includes(method)) || designUnit !== unit || (date !== null && (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date))) return fail(res, 400, "Invalid design details, operations, date or unit.");
      designs.push({ name, description: asText(item?.description, 2000) || null, quantity: qty, unit: designUnit, printMethod: method, deliveryDate: date, selected: codes });
    }
    product = product || designs[0].name;
    // Order quantity is independent of optional design and print allocations.
    const rawAllocations = req.body?.print_allocations ?? {};
    if (typeof rawAllocations !== "object" || Array.isArray(rawAllocations) || Object.keys(rawAllocations).some(k => !["OP", "MOP", "DP", "WL"].includes(k)))
      return fail(res, 400, "Invalid print allocations.");
    const printAllocations: Record<string, number | null> = {};
    for (const key of ["OP", "MOP", "DP", "WL"]) {
      const raw = rawAllocations[key];
      const value = raw == null || raw === "" ? null : (typeof raw === "number" || typeof raw === "string" ? Number(raw) : NaN);
      if (value !== null && (!Number.isFinite(value) || value < 0)) return fail(res, 400, "Invalid print allocation quantity.");
      printAllocations[key] = value;
    }
    if (Object.values(printAllocations).reduce<number>((sum, v) => sum + (v ?? 0), 0) > quantity)
      return fail(res, 400, "Print allocations cannot exceed total quantity.");
    let register: Record<string, string | null>;
    try { register = registerFields(req.body); }
    catch (error) { return fail(res, 400, (error as Error).message); }

    if (
      !customer ||
      !product ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !["normal", "high", "urgent"].includes(priority) ||
      (
        deliveryDate !== null &&
        (
          typeof deliveryDate !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)
        )
      )
    ) {
      return fail(
        res,
        400,
        "Provide customer, product, positive quantity, and valid selected_step_codes."
      );
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const masters: any[] = [];
      if (masterIds.length) {
        if (!register.nlp_number || !register.customer_po_number || designs.length !== masterIds.length || !Number.isSafeInteger(quantity) || designs.some(d => !Number.isSafeInteger(d.quantity) || (d.quantity ?? 0) <= 0) || designs.reduce((sum,d)=>sum+(d.quantity ?? 0),0) !== quantity) {
          await client.query("ROLLBACK");
          return fail(res,400,"Master conversion requires NLP number, PO number and matching integer quantities and designs.");
        }
        for (const id of [...masterIds].sort()) await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [(approvedId ? "pre-order-artwork:" : "pre-order-master:") + id]);
        for (const [index, masterId] of masterIds.entries()) {
        const result = approvedId ? await client.query(`SELECT a.id AS approved_record_id,a.artwork_revision,a.sample_revision,r.customer,p.product,p.method AS print_method FROM public.pre_order_approved_records a JOIN public.pre_order_products p ON p.id=a.product_id JOIN public.pre_order_requests r ON r.id=p.request_id WHERE a.id=$1 AND NOT a.sample_required AND p.stage='artwork_approved' AND p.revision=a.artwork_revision AND NOT EXISTS(SELECT 1 FROM public.pre_order_events e WHERE e.product_id=p.id AND e.action='request_deleted') FOR UPDATE OF p`, [approvedId]) : await client.query(`SELECT m.* FROM public.pre_order_master_library m WHERE m.master_id=$1 AND m.master_status IN ('ready_for_po','filed_pending_conversion') AND NOT EXISTS (SELECT 1 FROM public.pre_order_events e WHERE e.product_id=m.product_id AND e.action='request_deleted') AND NOT EXISTS (SELECT 1 FROM public.pre_order_sample_events e WHERE e.sample_id=m.master_id AND e.action='sample_deleted')`, [masterId]);
        const master = result.rows[0];
        const design = designs[index];
        if (!master || master.artwork_revision == null || (!approvedId && master.sample_revision == null) || !["OP", "DP", "WL"].includes(master.print_method)) {
          await client.query("ROLLBACK"); return fail(res,409,"Approved master is not current, filed, or eligible for production.");
        }
        if (customer !== master.customer || design.name !== master.product || design.printMethod !== master.print_method || register.print_method !== master.print_method || (!combined && product !== master.product)) {
          await client.query("ROLLBACK"); return fail(res,400,"Order details must match each approved master.");
        }
        if (combined && masters.length && (String(master.request_id) !== String(masters[0].request_id) || String(master.product_id) !== String(masters[0].product_id) || String(master.artwork_revision) !== String(masters[0].artwork_revision))) {
          await client.query("ROLLBACK"); return fail(res,400,"Combined masters must belong to the same artwork revision and product group.");
        }
        const duplicate = await client.query(`SELECT 1 FROM public.pre_order_production_links WHERE ${approvedId ? "approved_record_id" : "master_id"}=$1 AND lower(btrim(customer_po_number))=lower(btrim($2))`, [masterId, register.customer_po_number]);
        if (duplicate.rowCount) { await client.query("ROLLBACK"); return fail(res,409,"This master and PO already have a production order."); }
        masters.push(master);
        }
        register.order_source = "Order Library";
      }

      const templateResult = await client.query(
        `SELECT *
         FROM public.workflow_templates
         WHERE code = 'COMPANY_PRODUCTION'
           AND is_active = true
         ORDER BY version DESC
         LIMIT 1
         FOR SHARE`
      );

      if (!templateResult.rowCount) {
        await client.query("ROLLBACK");

        return fail(
          res,
          409,
          "Workflow template is inactive. Validate and activate it first."
        );
      }

      const template = templateResult.rows[0];

      const stepResult = await client.query(
        `SELECT *
         FROM public.workflow_template_steps
         WHERE template_id = $1
         ORDER BY display_order, id`,
        [template.id]
      );

      const steps = stepResult.rows as Step[];

      const byId = new Map(
        steps.map((step) => [step.id, step])
      );

      const allCodes = new Set(
        steps.filter(step => !step.is_archived).map((step) => step.step_code)
      );

      if (!(await validRegisterOwner(client, register.owner_employee_id))) {
        await client.query("ROLLBACK");
        return fail(res, 400, "Order owner must be an active employee.");
      }
      // Explicit unique order number.
      const orderNumber =
        `WG-${Date.now()}-${randomUUID()
          .slice(0, 8)
          .toUpperCase()}`;

      const orderResult = await client.query(
        `INSERT INTO public.production_orders
         (
           order_number,
           customer_name,
           product_name,
           quantity,
           unit,
           priority,
           delivery_date,
           template_id,
           status,
           created_by, nlp_number, order_date, customer_ot_number,
           customer_po_number, print_method, order_source, owner_employee_id,
           current_stage, current_action, print_allocations
         )
         VALUES
         ($1,$2,$3,$4,$5,$6,$7,$8,'active',$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::jsonb)
         RETURNING *, TO_CHAR(order_date, 'YYYY-MM-DD') AS order_date,
           TO_CHAR(delivery_date, 'YYYY-MM-DD') AS delivery_date`,
        [
          orderNumber,
          customer,
          product,
          quantity,
          unit,
          priority,
          deliveryDate,
          template.id,
          req.user!.userId,
          register.nlp_number ?? null, register.order_date ?? null,
          register.customer_ot_number ?? null, register.customer_po_number ?? null,
          register.print_method ?? null, register.order_source ?? null,
          register.owner_employee_id ?? null, register.current_stage ?? null,
          register.current_action ?? null, JSON.stringify(printAllocations),
        ]
      );

      const order = orderResult.rows[0];

      let taskCount = 0;
      let dependencyCount = 0;
      const createdDesigns = [];
      for (const [index, design] of designs.entries()) {
      const master = masters[index];
      const requested = new Set<string>(design.selected);
      const inheritedCodes = new Set(inheritedMasterCodes);
      if (master) {
        for (const code of effectiveRequiredCodes(steps, master.print_method)) {
          if (!inheritedCodes.has(code)) requested.add(code);
        }
        for (const code of inheritedCodes) requested.delete(code);
      }

      if (
        [...requested].some(
          (code) => !allCodes.has(code)
        )
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          400,
          "Unknown operation selected."
        );
      }
      if (!master) {


  const required =
    effectiveRequiredCodes(steps, design.printMethod || "");

  const missing = required.filter(code =>
    !requested.has(code) ||
    !steps.some(step =>
      step.step_code === code &&
      !step.is_archived
    )
  );

  if (missing.length) {
    await client.query("ROLLBACK");

    return fail(
      res,
      400,
      `${design.name}: Missing mandatory operations: ${missing.join(", ")}`
    );
  }
}
      const included = steps.filter(
        (step) => !step.is_archived && requested.has(step.step_code)
      );

      if (master) {
        for (const step of included.filter(s => s.requires_approval)) {
          if (!step.approver_user_id || !(await client.query(`SELECT 1 FROM public.app_users u LEFT JOIN public.employees e ON e.id=u.employee_id WHERE u.id=$1 AND u.is_active AND (u.role='admin' OR (u.role='employee' AND e.employment_status='active'))`, [step.approver_user_id])).rowCount) {
            await client.query("ROLLBACK"); return fail(res,409,`Inactive or missing approver for ${step.name}.`);
          }
        }
      }
      if (!included.length) {
        await client.query("ROLLBACK");

        return fail(
          res,
          400,
          "Select at least one operation."
        );
      }

      const edgeResult = await client.query(
        `SELECT step_id, prerequisite_step_id
         FROM public.workflow_step_dependencies
         WHERE template_id = $1`,
        [template.id]
      );

      const edges = edgeResult.rows as Edge[];

      // Step 5C.1: enforce method applicability for direct production.
      if (master || design.printMethod) {
        const method = master?.print_method || design.printMethod;
        const incompatible = included.find(step =>
          !Array.isArray(step.applicable_methods) ||
          !step.applicable_methods.includes(method)
        );
        if (incompatible) {
          await client.query("ROLLBACK");
          return fail(res, 400, `${incompatible.name} is not applicable to ${method} for ${design.name}.`);
        }
      }

      const includedIds = new Set(
        included.map((step) => step.id)
      );

      // Build the original workflow dependency graph.
      const parents = new Map<string, string[]>();

      for (const edge of edges) {
        if (
          !byId.has(edge.step_id) ||
          !byId.has(edge.prerequisite_step_id)
        ) {
          throw new Error(
            "Workflow dependency references an unknown step."
          );
        }

        parents.set(
          edge.step_id,
          [
            ...(parents.get(edge.step_id) ?? []),
            edge.prerequisite_step_id,
          ]
        );
      }

      // Check the entire original graph for cycles.
      const originalVisiting = new Set<string>();
      const originalFinished = new Set<string>();

      const originalHasCycle = (stepId: string): boolean => {
        if (originalVisiting.has(stepId)) return true;
        if (originalFinished.has(stepId)) return false;

        originalVisiting.add(stepId);

        for (const parentId of parents.get(stepId) ?? []) {
          if (originalHasCycle(parentId)) return true;
        }

        originalVisiting.delete(stepId);
        originalFinished.add(stepId);

        return false;
      };

      if (
        steps.some(
          (step) => originalHasCycle(step.id)
        )
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          409,
          "Workflow contains a dependency cycle."
        );
      }

      // Direct bulk orders must include active prerequisites. Approved-master
      // conversion retains its existing inherited/optional-step rules.
      {
        for (const step of included) {
          const visited = new Set<string>();
          const missing = (id: string): Step | undefined => {
            if (visited.has(id)) return undefined;
            visited.add(id);
            for (const parentId of parents.get(id) ?? []) {
              const parent = byId.get(parentId)!;
              if (master && inheritedCodes.has(parent.step_code)) continue;
              if (!parent.is_archived && !includedIds.has(parentId)) return parent;
              const nested = missing(parentId);
              if (nested) return nested;
            }
            return undefined;
          };
          const prerequisite = missing(step.id);
          if (prerequisite) {
            await client.query("ROLLBACK");
            return fail(res, 400, `${step.name} requires ${prerequisite.name}. Refresh the workflow and select its prerequisites.`);
          }
        }
      }

      // Build effective dependencies.
      //
      // When a step is skipped, traverse backwards until
      // the nearest included prerequisite is found.
      //
      // Example:
      // CUTTING -> PUNCHING -> SCORING -> HOLES -> CHECKING
      //
      // If PUNCHING, SCORING and HOLES are skipped:
      // CUTTING -> CHECKING
      //
      // This works for other optional branches too.
      const effective = new Set<string>();

      for (const step of included) {
        const visited = new Set<string>();

        const visit = (currentId: string): void => {
          for (
            const parentId of parents.get(currentId) ?? []
          ) {
            if (visited.has(parentId)) continue;

            visited.add(parentId);

            if (master && inheritedCodes.has(byId.get(parentId)!.step_code)) continue;
            if (includedIds.has(parentId)) {
              effective.add(
                `${step.id}:${parentId}`
              );
            } else {
              visit(parentId);
            }
          }
        };

        visit(step.id);
      }

      // All production sequencing is configured in Operation Master.

      // Conditional prerequisites apply to all order sources.
      // They never auto-select an operation and never modify existing orders.
      {
        const conditional = await client.query(
          `SELECT step_id, prerequisite_step_id
           FROM public.workflow_conditional_dependencies
           WHERE template_id = $1`,
          [template.id]
        );
        for (const edge of conditional.rows as Edge[]) {
          if (includedIds.has(edge.step_id) && includedIds.has(edge.prerequisite_step_id)) {
            effective.add(`${edge.step_id}:${edge.prerequisite_step_id}`);
          }
        }
      }

      // Validate the resulting selected-step graph.
      const effectiveParents = new Map<
        string,
        string[]
      >();

      for (const pair of effective) {
        const [childId, parentId] = pair.split(":");

        effectiveParents.set(
          childId,
          [
            ...(effectiveParents.get(childId) ?? []),
            parentId,
          ]
        );
      }

      const visiting = new Set<string>();
      const finished = new Set<string>();

      const hasCycle = (stepId: string): boolean => {
        if (visiting.has(stepId)) return true;
        if (finished.has(stepId)) return false;

        visiting.add(stepId);

        for (
          const parentId of
          effectiveParents.get(stepId) ?? []
        ) {
          if (hasCycle(parentId)) return true;
        }

        visiting.delete(stepId);
        finished.add(stepId);

        return false;
      };

      if (
        included.some(
          (step) => hasCycle(step.id)
        )
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          409,
          "Selected operations contain a dependency cycle."
        );
      }

      const designResult = await client.query(`INSERT INTO public.production_designs (order_id, design_number, design_name, description, quantity, unit, print_method, delivery_date, current_stage, current_action) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, [order.id,index+1,design.name,design.description,design.quantity,design.unit,design.printMethod,design.deliveryDate,register.current_stage ?? null,register.current_action ?? null]);
      const designId = designResult.rows[0].id;
      createdDesigns.push(designResult.rows[0]);
      const taskIds = new Map<string, string>();

      // Generate tasks without automatically assigning
      // them to a particular employee.
      for (const step of included) {
        const taskResult = await client.query(
          `INSERT INTO public.production_order_tasks
           (
             order_id,
             template_step_id,
             step_code,
             step_name,
             description,
             department_id,
             assigned_employee_id,
             status,
             requires_approval,
             planned_minutes, design_id, approver_user_id
           )
           VALUES
           ($1,$2,$3,$4,$5,$6,NULL,'blocked',$7,$8,$9,$10)
           RETURNING id`,
          [
            order.id,
            step.id,
            step.step_code,
            step.name,
            step.description,
            step.department_id,
            step.requires_approval,
            step.planned_minutes, designId, step.approver_user_id,
          ]
        );

        taskIds.set(
          step.id,
          taskResult.rows[0].id
        );
      }

      // Save dependencies between actual order tasks.
      for (const pair of effective) {
        const [childId, parentId] = pair.split(":");

        const childTaskId = taskIds.get(childId);
        const parentTaskId = taskIds.get(parentId);

        if (!childTaskId || !parentTaskId) {
          throw new Error(
            "Unable to resolve production task dependency."
          );
        }

        await client.query(
          `INSERT INTO public.production_task_dependencies
           (
             order_id,
             task_id,
             prerequisite_task_id, design_id
           )
           VALUES ($1,$2,$3,$4)`,
          [
            order.id,
            childTaskId,
            parentTaskId, designId,
          ]
        );
      }

      if (master) await logEvent(client, req, order.id, null, "master_evidence_inherited", null, null, {
        master_id: approvedId ? null : masterIds[index], approved_record_id: approvedId, production_design_id: designId, artwork_revision: master.artwork_revision,
        sample_revision: master.sample_revision, customer_po_number: register.customer_po_number,
        omitted_operations: [...inheritedCodes].filter(code => allCodes.has(code))
      });
      // Make tasks with no outstanding dependencies ready.
      await unlockAndFinish(client, order.id, designId);
      taskCount += included.length;
      dependencyCount += effective.size;
      }

      await logEvent(
        client,
        req,
        order.id,
        null,
        "order_created",
        null,
        "active",
        {
          designs: createdDesigns.map(d => ({ id: d.id, design_number: d.design_number })),
          template_version: template.version,
          generated_dependencies: dependencyCount,
          register,
        }
      );

      for (const [index, master] of masters.entries()) {
        await client.query(`INSERT INTO public.pre_order_production_links
          (master_id, production_order_id, artwork_revision, sample_revision, customer_po_number, created_by, approved_record_id, production_design_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [approvedId ? null : masterIds[index], order.id, master.artwork_revision, master.sample_revision, register.customer_po_number, req.user!.userId, approvedId, createdDesigns[index].id]);
      }
      await client.query("COMMIT");

      return res.status(201).json({
        success: true,
        order,
        task_count: taskCount, designs: createdDesigns,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      return errorResponse(res, error);
    } finally {
      client.release();
    }
  }
);

// =====================================================
// GET ORDER DETAILS
// GET /api/production/orders/:id
// =====================================================

router.get("/orders/:id", requireRole("admin"), async (req, res) => {
  const orderId = String(req.params.id);

  if (!uuid.test(orderId)) {
    return fail(res, 400, "Invalid order ID.");
  }

  try {
    // Check permission before returning order details.
    const access = await pool.query(
      `SELECT o.*, TO_CHAR(o.order_date, 'YYYY-MM-DD') AS order_date, TO_CHAR(o.delivery_date, 'YYYY-MM-DD') AS delivery_date, (SELECT concat_ws(' ', e.first_name, e.last_name) FROM public.employees e WHERE e.id=o.owner_employee_id) AS owner_name
       FROM public.production_orders o
       WHERE o.id = $1
         AND (
           $2::boolean
           OR EXISTS (
             SELECT 1
             FROM public.production_order_tasks t
             JOIN public.employees e
               ON e.id = $3::uuid
              AND e.employment_status = 'active'
             WHERE t.order_id = o.id
               AND (
                 t.assigned_employee_id = e.id
                 OR (
                   t.assigned_employee_id IS NULL
                   AND t.department_id IS NOT NULL
                   AND ${departmentMatchSql(
                     "e",
                     "t.department_id"
                   )}
                 )
               )
           )
         )`,
      [
        orderId,
        req.user!.role === "admin",
        req.user!.employeeId,
      ]
    );

    if (!access.rowCount) {
      return fail(
        res,
        404,
        "Order not found or access denied."
      );
    }

    const [tasks, dependencies, designs] = await Promise.all([
      pool.query(
        `SELECT
           t.*,
           d.name AS department_name,
           e.employee_code,
           e.first_name,
           e.last_name
         FROM public.production_order_tasks t
         LEFT JOIN public.workflow_departments d
           ON d.id = t.department_id
         LEFT JOIN public.employees e
           ON e.id = t.assigned_employee_id
         WHERE t.order_id = $1
         ORDER BY t.created_at, t.step_name`,
        [orderId]
      ),
      pool.query(
        `SELECT task_id, prerequisite_task_id, design_id
         FROM public.production_task_dependencies
         WHERE order_id = $1`,
        [orderId]
      ),
     pool.query(`SELECT pd.*, pd.xmin::text AS wg_read_version, EXISTS (SELECT 1 FROM public.wg_read_legacy_versions b WHERE b.scope='production-product' AND b.record_key=pd.id::text AND b.version=pd.xmin::text) AS wg_read_legacy, (SELECT MAX(pt.updated_at) FROM public.production_order_tasks pt WHERE pt.design_id=pd.id) AS read_changed_at, (SELECT COUNT(*)::int FROM public.production_order_tasks t WHERE t.design_id=pd.id) AS total_tasks, (SELECT COUNT(*)::int FROM public.production_order_tasks t WHERE t.design_id=pd.id AND t.status IN ('completed','skipped')) AS completed_tasks FROM public.production_designs pd WHERE pd.order_id=$1 ORDER BY pd.design_number`, [orderId]),
    ]);

    return res.json({
      success: true,
      order: access.rows[0],
      designs: designs.rows,
      tasks: tasks.rows,
      dependencies: dependencies.rows,
    });
  } catch (error) {
    return errorResponse(res, error);
  }
});

// =====================================================
// GET ORDER AUDIT HISTORY
// GET /api/production/orders/:id/history
// =====================================================

router.get(
  "/orders/:id/history",
  requireRole("admin"),
  async (req, res) => {
    const orderId = String(req.params.id);

    if (!uuid.test(orderId)) {
      return fail(res, 400, "Invalid order ID.");
    }

    try {
      const access = await pool.query(
        `SELECT 1
         FROM public.production_orders o
         WHERE o.id = $1
           AND (
             $2::boolean
             OR EXISTS (
               SELECT 1
               FROM public.production_order_tasks t
               JOIN public.employees e
                 ON e.id = $3::uuid
                AND e.employment_status = 'active'
               WHERE t.order_id = o.id
                 AND (
                   t.assigned_employee_id = e.id
                   OR (
                     t.assigned_employee_id IS NULL
                     AND t.department_id IS NOT NULL
                     AND ${departmentMatchSql(
                       "e",
                       "t.department_id"
                     )}
                   )
                 )
             )
           )`,
        [
          orderId,
          req.user!.role === "admin",
          req.user!.employeeId,
        ]
      );

      if (!access.rowCount) {
        return fail(
          res,
          403,
          "Order not found or access denied."
        );
      }

      const result = await pool.query(
        `SELECT *
         FROM public.workflow_task_events
         WHERE order_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT 500`,
        [orderId]
      );

      return res.json({
        success: true,
        events: result.rows,
      });
    } catch (error) {
      return errorResponse(res, error);
    }
  }
);

// Individual task audit, independent of the order history limit.
router.get("/tasks/:id/history", async (req,res) => {
  const id=String(req.params.id);
  if(!uuid.test(id)) return fail(res,400,"Invalid task ID.");
  const client=await pool.connect();
  try {
    const r=await client.query("SELECT * FROM public.production_order_tasks WHERE id=$1",[id]);
    const task=r.rows[0];
    if(!task || !(await canActOnTask(client,req,task))) return fail(res,403,"Task access denied.");
    const events=await client.query(`SELECT ev.*,u.username AS actor_name FROM public.workflow_task_events ev LEFT JOIN public.app_users u ON u.id=ev.actor_user_id WHERE ev.task_id=$1 ORDER BY ev.created_at DESC,ev.id DESC`,[id]);
    return res.json({success:true,events:events.rows});
  } catch(error) {return errorResponse(res,error);} finally {client.release();}
});

// =====================================================
// START OR CLAIM TASK
// PATCH /api/production/tasks/:id/start
// =====================================================

router.patch(
  "/tasks/:id/start",
  async (req, res) => {
    const taskId = String(req.params.id);

    if (!uuid.test(taskId)) {
      return fail(res, 400, "Invalid task ID.");
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const found = await lockedTask(client, taskId);

      if (!found) {
        await client.query("ROLLBACK");
        return fail(res, 404, "Task not found.");
      }

      const { order, task } = found;

      if (
        order.status !== "active" ||
        task.status !== "ready"
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          409,
          task.assigned_employee_id && task.assigned_employee_id !== req.user!.employeeId && req.user!.role === "employee" ? "This job has already been taken. Please wait for the next available job." : "Task is not ready to start."
        );
      }

      if (!(await canActOnTask(client, req, task))) {
        await client.query("ROLLBACK");

        return fail(
          res,
          403,
          "You cannot start this task."
        );
      }

      // Verify dependencies again while holding the
      // order and task locks.
      const blocked = await client.query(
        `SELECT 1
         FROM public.production_task_dependencies d
         JOIN public.production_order_tasks p
           ON p.id = d.prerequisite_task_id
         WHERE d.task_id = $1
           AND (p.status NOT IN ('completed', 'skipped') OR (p.step_code IN ('PLATE_VERIFICATION','MASTER_VERIFICATION','DIGITAL_SETUP_VERIFICATION','WL_SETUP_VERIFICATION','FIRST_PRINT_VERIFICATION') AND p.status <> 'completed'))
         LIMIT 1`,
        [task.id]
      );

      if (blocked.rowCount) {
        await client.query("ROLLBACK");

        return fail(
          res,
          409,
          "Previous operations are not completed."
        );
      }

      const employeeId =
        task.assignment_mode === "department" && !task.assigned_employee_id && req.user!.role === "employee"
          ? req.user!.employeeId
          : task.assigned_employee_id;

      const result = await client.query(
        `UPDATE public.production_order_tasks
         SET
           status = 'in_progress',
           assigned_employee_id = $2,
           started_at = COALESCE(started_at, NOW()),
           updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [task.id, employeeId]
      );

      await logEvent(
        client,
        req,
        order.id,
        task.id,
        "task_started",
        task.status,
        "in_progress",
        { employee_id: employeeId, claimed_from_queue: task.assigned_employee_id == null && employeeId != null }
      );

      await client.query("COMMIT");

      return res.json({
        success: true,
        task: result.rows[0],
      });
    } catch (error) {
      await client.query("ROLLBACK");
      return errorResponse(res, error);
    } finally {
      client.release();
    }
  }
);

// =====================================================
// COMPLETE OR SUBMIT TASK
// PATCH /api/production/tasks/:id/complete
// =====================================================

router.patch("/orders/:id/tasks/batch", async (req, res) => {
  const orderId = String(req.params.id);
  const ids: string[] = Array.isArray(req.body?.task_ids) ? req.body.task_ids.map(String) : [];
  const action = req.body?.action;
  if (!uuid.test(orderId) || ids.length < 2 || ids.length > 100 || new Set(ids).size !== ids.length || ids.some(id => !uuid.test(id)) || !["start", "complete"].includes(action)) return fail(res,400,"Invalid batch selection.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const reject = async (status:number,message:string) => { await client.query("ROLLBACK"); return fail(res,status,message); };
    const order = await client.query("SELECT * FROM public.production_orders WHERE id=$1 FOR UPDATE",[orderId]);
    if (!order.rowCount || order.rows[0].status !== "active") return await reject(409,"Order is not active.");
    const found = await client.query("SELECT * FROM public.production_order_tasks WHERE order_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE",[orderId,ids]);
    const tasks = found.rows;
    if (tasks.length !== ids.length || tasks.some(t=>!t.design_id || t.step_code!==tasks[0].step_code || t.department_id!==tasks[0].department_id) || new Set(tasks.map(t=>t.design_id)).size!==ids.length) return await reject(400,"Select the same operation on distinct products of this order.");
    for (const task of tasks) {
      if (!(await canActOnTask(client,req,task)) || (action === "complete" && req.user!.role !== "admin" && task.assignment_mode !== "department" && task.assigned_employee_id !== req.user!.employeeId)) return await reject(403,"A selected task is not authorized.");
      if (action === "start" ? task.status !== "ready" : !["in_progress","needs_correction"].includes(task.status)) return await reject(409,"A selected task is no longer eligible.");
      const blocked = await client.query(`SELECT 1 FROM public.production_task_dependencies d JOIN public.production_order_tasks p ON p.id=d.prerequisite_task_id WHERE d.task_id=$1 AND (p.status NOT IN ('completed','skipped') OR (p.step_code IN ('PLATE_VERIFICATION','MASTER_VERIFICATION','DIGITAL_SETUP_VERIFICATION','WL_SETUP_VERIFICATION','FIRST_PRINT_VERIFICATION') AND p.status <> 'completed')) LIMIT 1`,[task.id]);
      if (blocked.rowCount) return await reject(409,"A selected task has unfinished prerequisites.");
    }
    if(action === "complete" && tasks.some(verificationTask)) return await reject(400,"Verification must be submitted individually with evidence.");
    const note = asText(req.body?.note,2000)||null;
    for (const task of tasks) {
      const next = action === "start" ? "in_progress" : task.requires_approval ? "awaiting_approval" : "completed";
      const employeeId = action === "start" && task.assignment_mode === "department" && !task.assigned_employee_id && req.user!.role === "employee" ? req.user!.employeeId : task.assigned_employee_id;
      if (action === "start") await client.query("UPDATE public.production_order_tasks SET status='in_progress',assigned_employee_id=$2,assignment_mode=CASE WHEN $2::uuid IS NOT NULL AND assignment_mode <> 'team' THEN 'individual' ELSE assignment_mode END,started_at=COALESCE(started_at,NOW()),updated_at=NOW() WHERE id=$1",[task.id,employeeId]);
      else await client.query("UPDATE public.production_order_tasks SET status=$2::varchar,completion_note=$3,completed_at=CASE WHEN $2::varchar='completed' THEN NOW() ELSE NULL END,updated_at=NOW() WHERE id=$1",[task.id,next,note]);
      await logEvent(client,req,orderId,task.id,action === "start" ? "task_started" : "task_submitted",task.status,next,{note,employee_id:employeeId,batch_task_ids:ids});
    }
    if (action === "complete") for (const task of tasks) if (!task.requires_approval) await unlockAndFinish(client,orderId,task.design_id);
    await client.query("COMMIT");
    return res.json({success:true,count:tasks.length});
  } catch(error) { await client.query("ROLLBACK"); return errorResponse(res,error); } finally {client.release();}
});

router.patch(
  "/tasks/:id/complete",
  async (req, res) => {
    const taskId = String(req.params.id);

    if (!uuid.test(taskId)) {
      return fail(res, 400, "Invalid task ID.");
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const found = await lockedTask(client, taskId);

      if (!found) {
        await client.query("ROLLBACK");
        return fail(res, 404, "Task not found.");
      }

      const { order, task } = found;

      if (
        order.status !== "active" ||
        !["in_progress", "needs_correction"].includes(
          task.status
        )
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          409,
          "Task must be in progress or under correction."
        );
      }

      if (
        (req.user!.role !== "admin" && task.assignment_mode !== "department" && (!task.assigned_employee_id || task.assigned_employee_id !== req.user!.employeeId)) ||
        !(await canActOnTask(client, req, task))
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          403,
          "You cannot complete this task."
        );
      }

      if ((await client.query(`SELECT 1 FROM public.production_task_dependencies d JOIN public.production_order_tasks p ON p.id=d.prerequisite_task_id WHERE d.task_id=$1 AND (p.status NOT IN ('completed','skipped') OR (p.step_code IN ('PLATE_VERIFICATION','MASTER_VERIFICATION','DIGITAL_SETUP_VERIFICATION','WL_SETUP_VERIFICATION','FIRST_PRINT_VERIFICATION') AND p.status <> 'completed')) LIMIT 1`,[task.id])).rowCount) {
        await client.query("ROLLBACK"); return fail(res,409,"Previous operations are not completed.");
      }
      if (verificationTask(task) && !(await saveVerification(client,req,task))) { await client.query("ROLLBACK"); return fail(res,400,"Complete all six checks, add remarks and attach valid evidence (maximum 400 KB)."); }
      const nextStatus = task.requires_approval ? "awaiting_approval" : "completed";
      const result = await client.query(
        `UPDATE public.production_order_tasks SET status=$2::varchar, completion_note=$3,
          completed_at=CASE WHEN $2::varchar='completed' THEN NOW() ELSE NULL END, updated_at=NOW()
          WHERE id=$1 RETURNING *`,
        [task.id,nextStatus,asText(req.body?.note,2000)||null]
      );
      await logEvent(client,req,order.id,task.id,"task_submitted",task.status,nextStatus,
        {note:asText(req.body?.note,2000)||null, employee_id:task.assigned_employee_id, started_at:task.started_at});
      if(nextStatus === "completed") await unlockAndFinish(client,order.id,task.design_id);

      await client.query("COMMIT");

      return res.json({
        success: true,
        task: result.rows[0],
      });
    } catch (error) {
      await client.query("ROLLBACK");
      return errorResponse(res, error);
    } finally {
      client.release();
    }
  }
);

// =====================================================
// ADMIN APPROVAL OR REJECTION
// PATCH /api/production/tasks/:id/review
// =====================================================

router.patch(
  "/tasks/:id/review",
  requireRole("admin", "employee"),
  async (req, res) => {
    const taskId = String(req.params.id);

    if (!uuid.test(taskId)) {
      return fail(res, 400, "Invalid task ID.");
    }

    const decision = req.body?.decision;

    if (!["approved", "rejected"].includes(decision)) {
      return fail(
        res,
        400,
        "Decision must be approved or rejected."
      );
    }

    const comment = asText(req.body?.comment, 2000);

    if (decision === "rejected" && !comment) {
      return fail(
        res,
        400,
        "Rejection comment is required."
      );
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const found = await lockedTask(client, taskId);

      if (!found) {
        await client.query("ROLLBACK");
        return fail(res, 404, "Task not found.");
      }

      const { order, task } = found;
      if(req.user!.role!=="admin"){const eligible=await client.query("SELECT id FROM public.employees WHERE id=$1 AND employment_status='active'",[req.user!.employeeId]);if(task.approver_user_id!==req.user!.userId||!eligible.rowCount){await client.query("ROLLBACK");return fail(res,403,"You are not the designated approver.");}}


      if (
        order.status !== "active" ||
        task.status !== "awaiting_approval"
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          409,
          "Task is not awaiting approval."
        );
      }

      if (verificationTask(task)) {
        if (task.approver_user_id !== req.user!.userId) { await client.query("ROLLBACK"); return fail(res,403,"Only the designated approver may review verification."); }
        if (decision === "approved" && !(await client.query("SELECT 1 FROM public.production_verification_evidence WHERE task_id=$1 LIMIT 1",[task.id])).rowCount) { await client.query("ROLLBACK"); return fail(res,409,"Verification evidence missing; reject and request resubmission."); }
      }
      const nextStatus =
        decision === "approved"
          ? "completed"
          : "needs_correction";

    const result = await client.query(
  `UPDATE public.production_order_tasks
   SET
     status = $2::varchar,
     completed_at = CASE
       WHEN $2::varchar = 'completed' THEN NOW()
       ELSE NULL
     END,
     updated_at = NOW()
   WHERE id = $1
   RETURNING *`,
  [task.id, nextStatus]
);

      await logEvent(
        client,
        req,
        order.id,
        task.id,
        `task_${decision}`,
        task.status,
        nextStatus,
        { comment }
      );

      if (nextStatus === "completed") {
        await unlockAndFinish(client, order.id, task.design_id);
      }

      await client.query("COMMIT");

      return res.json({
        success: true,
        task: result.rows[0],
      });
    } catch (error) {
      await client.query("ROLLBACK");
      return errorResponse(res, error);
    } finally {
      client.release();
    }
  }
);

// =====================================================
// ADMIN EMPLOYEE REASSIGNMENT
// PATCH /api/production/tasks/:id/reassign
// =====================================================

router.patch(
  "/tasks/:id/reassign",
  requireRole("admin"),
  async (req, res) => {
    const taskId = String(req.params.id);

    if (!uuid.test(taskId)) {
      return fail(res, 400, "Invalid task ID.");
    }

    const employeeId = req.body?.employee_id;

    if (
      employeeId !== null &&
      (
        typeof employeeId !== "string" ||
        !uuid.test(employeeId)
      )
    ) {
      return fail(
        res,
        400,
        "Provide employee_id UUID or null for department queue."
      );
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const found = await lockedTask(client, taskId);

      if (!found) {
        await client.query("ROLLBACK");
        return fail(res, 404, "Task not found.");
      }

      const { order, task } = found;

      if (
        order.status !== "active" ||
        [
          "completed",
          "skipped",
          "awaiting_approval",
        ].includes(task.status)
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          409,
          "Cannot reassign this task in its current state."
        );
      }

      if (
        employeeId &&
        !(await employeeEligible(
          client,
          employeeId,
          task.department_id
        ))
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          400,
          "Employee is not active or does not belong to this workflow department."
        );
      }

      if (employeeId === null && !["ready", "blocked"].includes(task.status)) {
        await client.query("ROLLBACK");
        return fail(res, 409, "Assign active work to another eligible employee instead of returning it to the queue.");
      }

      if (
        employeeId === null &&
        !task.department_id
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          400,
          "This task has no department queue."
        );
      }

      const result = await client.query(
        `UPDATE public.production_order_tasks
         SET
           assigned_employee_id = $2,
           updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [task.id, employeeId]
      );

      await logEvent(
        client,
        req,
        order.id,
        task.id,
        "task_reassigned",
        task.status,
        task.status,
        {
          previous_employee_id:
            task.assigned_employee_id,
          new_employee_id: employeeId,
        }
      );

      await client.query("COMMIT");

      return res.json({
        success: true,
        task: result.rows[0],
      });
    } catch (error) {
      await client.query("ROLLBACK");
      return errorResponse(res, error);
    } finally {
      client.release();
    }
  }
);
// =====================================================
// GET ELIGIBLE EMPLOYEES FOR AN OPERATION
// =====================================================

router.get(
  "/tasks/:id/eligible-employees",
  requireRole("admin"),
  async (req, res) => {
    const taskId = String(req.params.id);

    if (!uuid.test(taskId)) {
      return fail(res, 400, "Invalid task ID.");
    }

    try {
      const taskResult = await pool.query(
        `SELECT id, department_id
         FROM public.production_order_tasks
         WHERE id = $1`,
        [taskId]
      );

      if (!taskResult.rowCount) {
        return fail(res, 404, "Operation not found.");
      }

      const task = taskResult.rows[0];

      const result = await pool.query(
        `SELECT
           e.id,
           e.employee_code,
           e.first_name,
           e.last_name,
           e.department
         FROM public.employees e
         WHERE e.employment_status = 'active'
           AND (
             $1::uuid IS NULL
             OR ${departmentMatchSql("e", "$1::uuid")}
           )
         ORDER BY e.first_name, e.last_name`,
        [task.department_id]
      );

      return res.json({
        success: true,
        employees: result.rows,
      });
    } catch (error) {
      return errorResponse(res, error);
    }
  }
);

// =====================================================
// ADMIN OPERATION INSTRUCTIONS
// =====================================================

router.patch(
  "/tasks/:id/instructions",
  requireRole("admin"),
  async (req, res) => {
    const taskId = String(req.params.id);

    if (!uuid.test(taskId)) {
      return fail(res, 400, "Invalid task ID.");
    }

    const raw = req.body?.admin_instructions;

    if (raw !== null && typeof raw !== "string") {
      return fail(res, 400, "Invalid instructions.");
    }

    if (typeof raw === "string" && raw.length > 10000) {
      return fail(
        res,
        400,
        "Instructions cannot exceed 10,000 characters."
      );
    }

    const instructions =
      typeof raw === "string"
        ? raw.trim() || null
        : null;

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const found = await lockedTask(client, taskId);

      if (!found) {
        await client.query("ROLLBACK");
        return fail(res, 404, "Operation not found.");
      }

      const { order, task } = found;

      if (
        order.status !== "active" ||
        ["completed", "skipped"].includes(task.status)
      ) {
        await client.query("ROLLBACK");

        return fail(
          res,
          409,
          "Instructions cannot be changed for closed operations."
        );
      }

      const result = await client.query(
        `UPDATE public.production_order_tasks
         SET
           admin_instructions = $2,
           instructions_updated_at = NOW(),
           updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [taskId, instructions]
      );

      await logEvent(
        client,
        req,
        order.id,
        task.id,
        instructions
          ? "instructions_updated"
          : "instructions_removed",
        task.status,
        task.status,
        {
          previous_instructions:
            task.admin_instructions ?? null,
          new_instructions: instructions,
        }
      );

      await client.query("COMMIT");

      return res.json({
        success: true,
        message: instructions
          ? "Instructions saved successfully."
          : "Instructions removed successfully.",
        task: result.rows[0],
      });
    } catch (error) {
      await client.query("ROLLBACK");
      return errorResponse(res, error);
    } finally {
      client.release();
    }
  }
);
// Edit register metadata without changing task status or assignments.
router.patch("/orders/:id/register", requireRole("admin"), async (req, res) => {
  const id = String(req.params.id);
  if (!uuid.test(id)) return fail(res, 400, "Invalid order ID.");
  let fields: Record<string, string | null>;
 try {
  fields = registerFields(req.body);

  for (const key of ["customer_name", "product_name"] as const) {
    const value = req.body?.[key];

    if (value === undefined) continue;

    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.trim().length > 250
    ) {
      throw new Error(`Invalid ${key} (1–250 characters required).`);
    }

    fields[key] = value.trim();
  }

  if (req.body?.priority !== undefined) {
    if (!["normal", "high", "urgent"].includes(req.body.priority)) {
      throw new Error("Invalid priority.");
    }

    fields.priority = req.body.priority;
  }
}
  catch (error) { return fail(res, 400, (error as Error).message); }
  const keys = Object.keys(fields);
  if (!keys.length) return fail(res, 400, "No register fields supplied.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(`SELECT *, TO_CHAR(order_date, 'YYYY-MM-DD') AS order_date, TO_CHAR(delivery_date, 'YYYY-MM-DD') AS delivery_date FROM public.production_orders WHERE id=$1 FOR UPDATE`, [id]);
    if (!found.rowCount) { await client.query("ROLLBACK"); return fail(res, 404, "Order not found."); }
    const before = found.rows[0];
    if (!["draft", "active", "on_hold"].includes(before.status)) {
      await client.query("ROLLBACK"); return fail(res, 409, "Closed order cannot be edited.");
    }
    if (!(await validRegisterOwner(client, fields.owner_employee_id))) {
      await client.query("ROLLBACK"); return fail(res, 400, "Order owner must be an active employee.");
    }
    const linked = await client.query("SELECT 1 FROM public.pre_order_production_links WHERE production_order_id=$1",[id]);
    if (linked.rowCount && ["customer_name","product_name","customer_po_number","print_method","order_source"].some(key => key in fields && fields[key] !== before[key])) {
      await client.query("ROLLBACK"); return fail(res,409,"Master-linked customer, product, PO, print method and source cannot be changed.");
    }
    // Keys originate only from the fixed registerFields whitelist.
    const result = await client.query(`UPDATE public.production_orders SET ${keys.map((key, i) => `${key}=$${i+2}`).join(", ")}, updated_at=NOW() WHERE id=$1 RETURNING *, TO_CHAR(order_date, 'YYYY-MM-DD') AS order_date, TO_CHAR(delivery_date, 'YYYY-MM-DD') AS delivery_date`, [id, ...keys.map(key => fields[key])]);
    await logEvent(client, req, id, null, "order_register_updated", before.status, before.status, {
      previous: Object.fromEntries(keys.map(key => [key, before[key]])),
      updated: fields,
    });
    await client.query("COMMIT");
    return res.json({success:true, order:result.rows[0]});
  } catch (error) { await client.query("ROLLBACK"); return errorResponse(res,error); }
  finally { client.release(); }
});

router.delete("/orders/:id", requireRole("admin"), async (req,res)=>{
  const id=String(req.params.id);
  if(!uuid.test(id)) return fail(res,400,"Invalid order ID.");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const found=await client.query("SELECT order_number FROM public.production_orders WHERE id=$1 FOR UPDATE",[id]);
    if(!found.rowCount){await client.query("ROLLBACK");return fail(res,404,"Order not found.");}
    if(req.body?.confirmation!==found.rows[0].order_number){await client.query("ROLLBACK");return fail(res,400,"Order number confirmation does not match.");}
    await client.query("DELETE FROM public.production_notifications WHERE order_id=$1 OR task_id IN (SELECT id FROM public.production_order_tasks WHERE order_id=$1)",[id]);
    await client.query("DELETE FROM public.workflow_task_events WHERE order_id=$1 OR task_id IN (SELECT id FROM public.production_order_tasks WHERE order_id=$1)",[id]);
    await client.query("DELETE FROM public.production_task_assignments WHERE task_id IN (SELECT id FROM public.production_order_tasks WHERE order_id=$1)",[id]);
    await client.query("DELETE FROM public.production_task_dependencies WHERE task_id IN (SELECT id FROM public.production_order_tasks WHERE order_id=$1) OR prerequisite_task_id IN (SELECT id FROM public.production_order_tasks WHERE order_id=$1)",[id]);
    await client.query("DELETE FROM public.production_verification_evidence WHERE task_id IN (SELECT id FROM public.production_order_tasks WHERE order_id=$1)",[id]);
    await client.query("DELETE FROM public.production_order_tasks WHERE order_id=$1",[id]);
    await client.query("DELETE FROM public.production_designs WHERE order_id=$1",[id]);
    await client.query("DELETE FROM public.pre_order_production_links WHERE production_order_id=$1",[id]);
    await client.query("DELETE FROM public.production_orders WHERE id=$1",[id]);
    await client.query("COMMIT");return res.json({success:true});
  } catch(error){await client.query("ROLLBACK");return errorResponse(res,error);} finally{client.release();}
});

// Recover notifications for existing ready jobs without changing workflow state.
// Use the same deduplication key as unlockAndFinish.
async function recoverReadyNotifications() {
  let recovered = 0;
  let checked = 0;
  try {
    const orders = await pool.query(`SELECT id FROM public.production_orders WHERE status = 'active' ORDER BY id`);
    for (const candidate of orders.rows) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const order = await client.query(`SELECT id FROM public.production_orders WHERE id = $1 AND status = 'active' FOR UPDATE`, [candidate.id]);
        let inserted = 0;
        if (order.rowCount) {
          const tasks = await client.query(`SELECT t.* FROM public.production_order_tasks t WHERE t.order_id = $1 AND t.status = 'ready' AND NOT EXISTS (SELECT 1 FROM public.production_task_dependencies d JOIN public.production_order_tasks p ON p.id = d.prerequisite_task_id WHERE d.task_id = t.id AND (p.status NOT IN ('completed', 'skipped') OR (p.step_code IN ('PLATE_VERIFICATION','MASTER_VERIFICATION','DIGITAL_SETUP_VERIFICATION','WL_SETUP_VERIFICATION','FIRST_PRINT_VERIFICATION') AND p.status <> 'completed'))) ORDER BY t.id FOR UPDATE OF t`, [candidate.id]);
          for (const task of tasks.rows) {
            inserted += await notifyReady(client, task, `${task.id}:ready`);
          }
          checked += tasks.rows.length;
        }
        await client.query("COMMIT");
        recovered += inserted;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
    console.info(`[Production notifications] Recovery complete: ${checked} ready jobs checked, ${recovered} notifications created.`);
  } catch (error) {
    console.error("[Production notifications] Recovery failed:", error);
  }
}

// Repair legacy self-claims without changing their original start time.
async function recoverLegacyOwnership() {
  const candidates = await pool.query(`SELECT t.id FROM public.production_order_tasks t
    JOIN public.production_orders o ON o.id=t.order_id
    WHERE o.status='active' AND t.assigned_employee_id IS NULL
      AND t.assignment_mode='department' AND t.status IN ('in_progress','needs_correction','awaiting_approval')`);
  for (const candidate of candidates.rows) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const found = await lockedTask(client,candidate.id);
      if (found && found.order.status==='active' && !found.task.assigned_employee_id &&
          found.task.assignment_mode==='department' && ['in_progress','needs_correction','awaiting_approval'].includes(found.task.status)) {
        const task = found.task;
        const history = await client.query(`SELECT ev.id,ev.action,ev.actor_user_id,ev.details,u.employee_id,u.role,u.is_active
          FROM public.workflow_task_events ev LEFT JOIN public.app_users u ON u.id=ev.actor_user_id
          WHERE ev.task_id=$1 AND ev.action IN ('task_started','task_reassigned','task_ownership_recovered')
          ORDER BY ev.created_at DESC,ev.id DESC LIMIT 1`,[task.id]);
        const event = history.rows[0];
        if (event?.action==='task_started' && event.role==='employee' && event.is_active && event.employee_id &&
            (!event.details?.employee_id || event.details.employee_id===event.employee_id) &&
            await employeeEligible(client,event.employee_id,task.department_id)) {
          const conflicting = await client.query(`SELECT 1 FROM public.production_task_assignments WHERE task_id=$1 AND employee_id<>$2 AND assignment_status<>'removed' LIMIT 1`,[task.id,event.employee_id]);
          if (!conflicting.rowCount) {
            await client.query(`UPDATE public.production_order_tasks SET assigned_employee_id=$2,assignment_mode='individual',updated_at=NOW() WHERE id=$1`,[task.id,event.employee_id]);
            await client.query(`INSERT INTO public.production_task_assignments (task_id,employee_id,assignment_role,assignment_source,assignment_status) VALUES ($1,$2,'lead','self_claim','in_progress') ON CONFLICT(task_id,employee_id) DO UPDATE SET assignment_role='lead',assignment_status='in_progress',removed_at=NULL,updated_at=NOW()`,[task.id,event.employee_id]);
            await client.query(`INSERT INTO public.workflow_task_events (order_id,task_id,actor_user_id,action,previous_status,new_status,details) VALUES ($1,$2,NULL,'task_ownership_recovered',$3,$3,$4::jsonb)`,[task.order_id,task.id,task.status,JSON.stringify({employee_id:event.employee_id,source_event_id:event.id,source_actor_user_id:event.actor_user_id})]);
          }
        }
      }
      await client.query("COMMIT");
    } catch(error) {
      await client.query("ROLLBACK");
      console.error("[Production ownership] Recovery failed for task",candidate.id,error);
    } finally { client.release(); }
  }
}
void recoverLegacyOwnership().catch(error=>console.error("[Production ownership] Recovery failed",error));

console.info("[Production notifications] Starting ready-job recovery...");
void recoverReadyNotifications();

// Independent department manual; never modifies production tasks.
router.get("/manual/:department", async (req,res)=>{
 try {
 const result=await pool.query(`SELECT i.* FROM public.department_manual_instructions i JOIN public.workflow_departments d ON d.id=i.department_id WHERE lower(d.name)=lower($1) AND d.is_active AND ($2::boolean OR EXISTS (SELECT 1 FROM public.employees e WHERE e.id=$3::uuid AND e.employment_status='active' AND ${departmentMatchSql("e","d.id")})) ORDER BY i.display_order,i.created_at`,[req.params.department,req.user!.role==='admin',req.user!.employeeId]);
 return res.json({success:true,instructions:result.rows});
 }catch(error){return errorResponse(res,error);}
});
router.post("/manual/:department",requireRole("admin"),async(req,res)=>{
 const title=asText(req.body?.title,200), instruction=asText(req.body?.instruction,10000);
 if(!title||!instruction)return fail(res,400,"Title and instruction required.");
 try{const r=await pool.query(`INSERT INTO public.department_manual_instructions(department_id,title,instruction,created_by,updated_by) SELECT id,$2,$3,$4,$4 FROM public.workflow_departments WHERE lower(name)=lower($1) AND is_active RETURNING *`,[req.params.department,title,instruction,req.user!.userId]); if(!r.rowCount)return fail(res,404,"Department not found.");return res.status(201).json({success:true,instruction:r.rows[0]});}catch(error){return errorResponse(res,error);}
});
router.patch("/manual/:department/:id",requireRole("admin"),async(req,res)=>{
 const title=asText(req.body?.title,200), instruction=asText(req.body?.instruction,10000);if(!title||!instruction||!uuid.test(String(req.params.id)))return fail(res,400,"Invalid instruction.");
 try{const r=await pool.query(`UPDATE public.department_manual_instructions i SET title=$3,instruction=$4,updated_by=$5,updated_at=NOW() FROM public.workflow_departments d WHERE i.department_id=d.id AND lower(d.name)=lower($1) AND i.id=$2 RETURNING i.*`,[req.params.department,req.params.id,title,instruction,req.user!.userId]);if(!r.rowCount)return fail(res,404,"Instruction not found.");return res.json({success:true,instruction:r.rows[0]});}catch(error){return errorResponse(res,error);}
});
router.delete("/manual/:department/:id",requireRole("admin"),async(req,res)=>{
 if(!uuid.test(String(req.params.id)))return fail(res,400,"Invalid ID.");try{const r=await pool.query(`DELETE FROM public.department_manual_instructions i USING public.workflow_departments d WHERE i.department_id=d.id AND lower(d.name)=lower($1) AND i.id=$2`,[req.params.department,req.params.id]);if(!r.rowCount)return fail(res,404,"Instruction not found.");return res.json({success:true});}catch(error){return errorResponse(res,error);}
});
export default router;
