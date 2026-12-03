"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
router.use(authMiddleware_1.authenticateToken);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const validDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const access = `($2::boolean OR EXISTS (SELECT 1 FROM public.employees e CROSS JOIN LATERAL regexp_split_to_table(COALESCE(e.department,''),',') m(name) WHERE e.id=$3::uuid AND e.employment_status='active' AND (lower(trim(m.name)) IN (lower(trim(d.name)),lower(trim(d.code))) OR EXISTS (SELECT 1 FROM public.workflow_department_mappings x WHERE x.workflow_department_id=d.id AND lower(trim(x.employee_department))=lower(trim(m.name))))))`;
const args = (req, id) => [id, req.user.role === 'admin', req.user.employeeId ?? null];
const error = (res, e) => { console.error('Daily report:', e); return res.status(500).json({ success: false, message: 'Daily report request failed.' }); };
router.get('/departments', async (req, res) => { try {
    const r = await db_1.pool.query(`SELECT d.id,d.name,d.code FROM public.workflow_departments d WHERE d.is_active AND $1::text IS NULL AND ${access} ORDER BY d.name`, args(req, null));
    return res.json({ success: true, departments: r.rows });
}
catch (e) {
    return error(res, e);
} });
router.get('/departments/:id', async (req, res) => {
    const id = String(req.params.id), date = String(req.query.date ?? today());
    if (!uuid.test(id) || !validDate(date))
        return res.status(400).json({ success: false, message: 'Invalid department or date.' });
    try {
        const d = await db_1.pool.query(`SELECT d.id,d.name,d.code FROM public.workflow_departments d WHERE d.id=$1 AND d.is_active AND ${access}`, args(req, id));
        if (!d.rowCount)
            return res.status(403).json({ success: false, message: 'Department access denied.' });
        const [events, output, checklist, review] = await Promise.all([
            db_1.pool.query(`SELECT e.id,e.action,e.previous_status,e.new_status,e.created_at,t.id AS task_id,t.step_name,COALESCE(o.nlp_number,o.order_number) AS order_number,u.username AS updated_by FROM public.workflow_task_events e JOIN public.production_order_tasks t ON t.id=e.task_id JOIN public.production_orders o ON o.id=t.order_id LEFT JOIN public.app_users u ON u.id=e.actor_user_id WHERE t.department_id=$1 AND e.created_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND e.created_at < (($2::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata') UNION ALL SELECT h.source_event_id AS id,h.action,h.details->>'previous_status',h.details->>'new_status',h.created_at,(h.details->>'task_id')::uuid,h.details->>'step_name',h.details->>'order_number',h.details->>'updated_by' FROM public.daily_report_events h WHERE h.department_id=$1 AND h.work_date=$2::date AND h.source_event_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.workflow_task_events e WHERE e.id=h.source_event_id) ORDER BY created_at DESC`, [id, date]),
            db_1.pool.query(`SELECT p.*,COALESCE((SELECT SUM(c.quantity) FROM public.daily_employee_contributions c WHERE c.output_id=p.id),0) AS attributed_quantity FROM public.daily_production_output p WHERE p.department_id=$1 AND p.work_date=$2::date ORDER BY p.updated_at DESC`, [id, date]),
            db_1.pool.query(`SELECT t.id,t.title,t.scope,t.frequency,t.input_type,t.mandatory,t.employee_id,e.id AS entry_id,COALESCE(e.status,'pending') AS status,e.quantity,e.remarks FROM public.daily_checklist_templates t LEFT JOIN public.daily_checklist_entries e ON e.template_id=t.id AND e.period_start=CASE t.frequency WHEN 'weekly' THEN date_trunc('week',$2::date::timestamp)::date WHEN 'monthly' THEN date_trunc('month',$2::date::timestamp)::date ELSE $2::date END WHERE t.department_id=$1 AND t.effective_from <= $2::date AND (t.effective_until IS NULL OR t.effective_until >= $2::date) AND ($3::boolean OR t.scope='department' OR t.employee_id=$4::uuid) ORDER BY t.display_order,t.title`, [id, date, req.user.role === 'admin', req.user.employeeId ?? null]),
            db_1.pool.query(`SELECT * FROM public.daily_department_reviews WHERE department_id=$1 AND work_date=$2::date`, [id, date])
        ]);
        return res.json({ success: true, department: d.rows[0], date, events: events.rows, output: output.rows, checklist: checklist.rows, review: review.rows[0] ?? null });
    }
    catch (e) {
        return error(res, e);
    }
});
// All writes are transactional; output row locks serialize contribution changes.
class ReportError extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
const reject = (status, message) => { throw new ReportError(status, message); };
const qty = (v, positive = false) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || (positive && v === 0))
    reject(400, 'Invalid quantity.'); return v; };
const text = (v, max = 2000) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const write = (fn) => async (req, res) => {
    try {
        const c = await db_1.pool.connect();
        try {
            await c.query('BEGIN');
            const result = await fn(req, c);
            await c.query('COMMIT');
            return res.json({ success: true, result });
        }
        catch (e) {
            await c.query('ROLLBACK');
            throw e;
        }
        finally {
            c.release();
        }
    }
    catch (e) {
        if (e instanceof ReportError)
            return res.status(e.status).json({ success: false, message: e.message });
        return error(res, e);
    }
};
async function authorize(req, c, id) { if (!uuid.test(id))
    reject(400, 'Invalid department.'); const r = await c.query(`SELECT d.id FROM public.workflow_departments d WHERE d.id=$1 AND d.is_active AND ${access}`, args(req, id)); if (!r.rowCount)
    reject(403, 'Department access denied.'); }
function admin(req) { if (req.user.role !== 'admin')
    reject(403, 'Admin access required.'); }
function dateOf(v) { const d = String(v ?? today()); if (!validDate(d) || d > today())
    reject(400, 'Invalid work date.'); return d; }
async function audit(req, c, id, date, action, details) { await c.query(`INSERT INTO public.daily_report_events(department_id,work_date,actor_user_id,action,details) VALUES($1,$2,$3,$4,$5::jsonb)`, [id, date, req.user.userId, action, JSON.stringify(details)]); }
router.post('/output', write(async (req, c) => {
    const b = req.body ?? {}, task = String(b.taskId ?? ''), date = dateOf(b.date), quantity = qty(b.quantity);
    if (!uuid.test(task))
        reject(400, 'Invalid task.');
    const r = await c.query(`SELECT t.id,t.department_id,t.order_id,t.step_name,COALESCE(o.nlp_number,o.order_number) AS order_number,o.unit FROM public.production_order_tasks t JOIN public.production_orders o ON o.id=t.order_id WHERE t.id=$1 FOR UPDATE OF t`, [task]);
    const t = r.rows[0];
    if (!t)
        reject(404, 'Task not found.');
    await authorize(req, c, t.department_id);
    const unit = t.unit || 'pieces';
    const p = await c.query(`INSERT INTO public.daily_production_output(department_id,task_id,order_id,order_number,operation_name,work_date,quantity,unit,remarks,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(task_id,work_date,unit) DO UPDATE SET quantity=EXCLUDED.quantity,remarks=EXCLUDED.remarks,updated_by=EXCLUDED.updated_by,updated_at=now() RETURNING *`, [t.department_id, task, t.order_id, t.order_number, t.step_name, date, quantity, unit, text(b.remarks), req.user.userId]);
    const row = p.rows[0];
    const sum = await c.query(`SELECT COALESCE(SUM(quantity),0)>$2::numeric AS exceeded FROM public.daily_employee_contributions WHERE output_id=$1`, [row.id, quantity]);
    if (sum.rows[0].exceeded)
        reject(409, 'Output cannot be less than recorded contributions.');
    await audit(req, c, t.department_id, date, 'output_saved', row);
    return row;
}));
router.post('/contributions', write(async (req, c) => {
    const b = req.body ?? {}, id = String(b.outputId ?? ''), employee = req.user.employeeId, quantity = qty(b.quantity, true);
    if (!uuid.test(id) || !employee)
        reject(400, 'Valid output and employee account required.');
    const p = await c.query('SELECT * FROM public.daily_production_output WHERE id=$1 FOR UPDATE', [id]);
    const row = p.rows[0];
    if (!row)
        reject(404, 'Output not found.');
    await authorize(req, c, row.department_id);
    const sum = await c.query(`SELECT COALESCE(SUM(quantity),0)+$3::numeric > (SELECT quantity FROM public.daily_production_output WHERE id=$1) AS exceeded FROM public.daily_employee_contributions WHERE output_id=$1 AND employee_id<>$2`, [id, employee, quantity]);
    if (sum.rows[0].exceeded)
        reject(409, 'Contribution exceeds department output.');
    const r = await c.query(`INSERT INTO public.daily_employee_contributions(output_id,employee_id,quantity,remarks,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(output_id,employee_id) DO UPDATE SET quantity=EXCLUDED.quantity,remarks=EXCLUDED.remarks,updated_by=EXCLUDED.updated_by,updated_at=now() RETURNING *`, [id, employee, quantity, text(b.remarks), req.user.userId]);
    await audit(req, c, row.department_id, String(row.work_date instanceof Date ? row.work_date.toISOString().slice(0, 10) : row.work_date), 'contribution_saved', r.rows[0]);
    return r.rows[0];
}));
router.post('/checklist/templates', write(async (req, c) => {
    admin(req);
    const b = req.body ?? {}, id = String(b.departmentId ?? ''), title = text(b.title, 200), scope = b.scope, frequency = b.frequency ?? 'daily', input = b.inputType ?? 'checkbox';
    await authorize(req, c, id);
    if (!title || !['department', 'individual'].includes(scope) || !['daily', 'weekly', 'monthly'].includes(frequency) || !['checkbox', 'quantity', 'remarks'].includes(input))
        reject(400, 'Invalid checklist template.');
    const employee = scope === 'individual' ? String(b.employeeId ?? '') : null;
    if (employee && !uuid.test(employee) || scope === 'individual' && !employee)
        reject(400, 'Employee required.');
    if (employee) {
        const a = await c.query(`SELECT d.id FROM public.workflow_departments d WHERE d.id=$1 AND ${access}`, [id, false, employee]);
        if (!a.rowCount)
            reject(400, 'Employee is not in this department.');
    }
    const r = await c.query(`INSERT INTO public.daily_checklist_templates(department_id,employee_id,title,scope,frequency,input_type,mandatory) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [id, employee, title, scope, frequency, input, b.mandatory !== false]);
    await audit(req, c, id, today(), 'template_created', r.rows[0]);
    return r.rows[0];
}));
router.post('/checklist/entries', write(async (req, c) => {
    const b = req.body ?? {}, id = String(b.templateId ?? ''), date = dateOf(b.date), status = b.status;
    if (!uuid.test(id) || !['pending', 'completed', 'not_applicable'].includes(status))
        reject(400, 'Invalid checklist entry.');
    const r = await c.query(`SELECT *,CASE frequency WHEN 'weekly' THEN date_trunc('week',$2::date::timestamp)::date WHEN 'monthly' THEN date_trunc('month',$2::date::timestamp)::date ELSE $2::date END AS period FROM public.daily_checklist_templates WHERE id=$1 AND effective_from<=$2::date AND (effective_until IS NULL OR effective_until >=$2::date) FOR UPDATE`, [id, date]);
    const t = r.rows[0];
    if (!t)
        reject(404, 'Checklist not available.');
    await authorize(req, c, t.department_id);
    if (t.scope === 'individual' && req.user.role !== 'admin' && t.employee_id !== req.user.employeeId)
        reject(403, 'Individual checklist access denied.');
    const remarks = text(b.remarks), quantity = b.quantity == null ? null : qty(b.quantity);
    if (status === 'completed' && ((t.input_type === 'quantity' && quantity === null) || (t.input_type === 'remarks' && !remarks)))
        reject(400, 'Required checklist input missing.');
    if (status === 'not_applicable' && !remarks)
        reject(400, 'Reason required.');
    const entry = await c.query(`INSERT INTO public.daily_checklist_entries(template_id,period_start,work_date,title_snapshot,status,quantity,remarks,updated_by) VALUES($1,CASE $2 WHEN 'weekly' THEN date_trunc('week',$3::date::timestamp)::date WHEN 'monthly' THEN date_trunc('month',$3::date::timestamp)::date ELSE $3::date END,$3,$4,$5,$6,$7,$8) ON CONFLICT(template_id,period_start) DO UPDATE SET work_date=EXCLUDED.work_date,status=EXCLUDED.status,quantity=EXCLUDED.quantity,remarks=EXCLUDED.remarks,updated_by=EXCLUDED.updated_by,updated_at=now() RETURNING *`, [id, t.frequency, date, t.title, status, quantity, remarks, req.user.userId]);
    await audit(req, c, t.department_id, date, 'checklist_saved', entry.rows[0]);
    return entry.rows[0];
}));
router.post('/reviews', write(async (req, c) => {
    admin(req);
    const b = req.body ?? {}, id = String(b.departmentId ?? ''), date = dateOf(b.date), status = b.status;
    await authorize(req, c, id);
    if (!['pending', 'reviewed', 'needs_correction'].includes(status))
        reject(400, 'Invalid review status.');
    const r = await c.query(`INSERT INTO public.daily_department_reviews(department_id,work_date,status,remarks,reviewed_by,reviewed_at) VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT(department_id,work_date) DO UPDATE SET status=EXCLUDED.status,remarks=EXCLUDED.remarks,reviewed_by=EXCLUDED.reviewed_by,reviewed_at=now() RETURNING *`, [id, date, status, text(b.remarks), req.user.userId]);
    await audit(req, c, id, date, 'review_saved', r.rows[0]);
    return r.rows[0];
}));
// Admin-only employee reporting. Actor activity is not personal production credit.
router.get('/employees', async (req, res) => {
    if (req.user.role !== 'admin')
        return res.status(403).json({ success: false, message: 'Admin access required.' });
    try {
        const r = await db_1.pool.query(`SELECT id,employee_code,concat_ws(' ',first_name,last_name) AS name,department,employment_status FROM public.employees ORDER BY first_name,last_name`);
        return res.json({ success: true, employees: r.rows });
    }
    catch (e) {
        return error(res, e);
    }
});
router.get('/employees/:id', async (req, res) => {
    if (req.user.role !== 'admin')
        return res.status(403).json({ success: false, message: 'Admin access required.' });
    const id = String(req.params.id), date = String(req.query.date ?? today());
    if (!uuid.test(id) || !validDate(date) || date > today())
        return res.status(400).json({ success: false, message: 'Invalid employee or date.' });
    try {
        const employee = await db_1.pool.query(`SELECT id,employee_code,concat_ws(' ',first_name,last_name) AS name,department,employment_status FROM public.employees WHERE id=$1`, [id]);
        if (!employee.rowCount)
            return res.status(404).json({ success: false, message: 'Employee not found.' });
        const [events, contributions, checklist, shared] = await Promise.all([
            db_1.pool.query(`SELECT e.id,e.action,e.created_at,t.step_name,d.name AS department,COALESCE(o.nlp_number,o.order_number) AS order_number FROM public.workflow_task_events e JOIN public.app_users u ON u.id=e.actor_user_id JOIN public.production_order_tasks t ON t.id=e.task_id JOIN public.production_orders o ON o.id=t.order_id LEFT JOIN public.workflow_departments d ON d.id=t.department_id WHERE u.employee_id=$1 AND e.created_at>=($2::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND e.created_at<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata') UNION ALL SELECT h.source_event_id,h.action,h.created_at,h.details->>'step_name',d.name,h.details->>'order_number' FROM public.daily_report_events h JOIN public.app_users u ON u.id=h.actor_user_id LEFT JOIN public.workflow_departments d ON d.id=h.department_id WHERE u.employee_id=$1 AND h.work_date=$2::date AND h.source_event_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.workflow_task_events e WHERE e.id=h.source_event_id) ORDER BY created_at DESC`, [id, date]),
            db_1.pool.query(`SELECT c.id,c.quantity,c.remarks,p.order_number,p.operation_name,p.unit,d.name AS department FROM public.daily_employee_contributions c JOIN public.daily_production_output p ON p.id=c.output_id JOIN public.workflow_departments d ON d.id=p.department_id WHERE c.employee_id=$1 AND p.work_date=$2::date ORDER BY p.order_number,p.operation_name`, [id, date]),
            db_1.pool.query(`SELECT t.id,t.title,t.frequency,d.name AS department,COALESCE(e.status,'pending') AS status,e.quantity,e.remarks FROM public.daily_checklist_templates t JOIN public.workflow_departments d ON d.id=t.department_id LEFT JOIN public.daily_checklist_entries e ON e.template_id=t.id AND e.period_start=CASE t.frequency WHEN 'weekly' THEN date_trunc('week',$2::date::timestamp)::date WHEN 'monthly' THEN date_trunc('month',$2::date::timestamp)::date ELSE $2::date END AND e.work_date<=$2::date WHERE t.employee_id=$1 AND t.scope='individual' AND t.effective_from<=$2::date AND (t.effective_until IS NULL OR t.effective_until>=$2::date) ORDER BY d.name,t.display_order,t.title`, [id, date]),
            db_1.pool.query(`SELECT t.id,t.title,t.frequency,d.name AS department,COALESCE(e.status,'pending') AS status,e.quantity,e.remarks FROM public.daily_checklist_templates t JOIN public.workflow_departments d ON d.id=t.department_id LEFT JOIN public.daily_checklist_entries e ON e.template_id=t.id AND e.period_start=CASE t.frequency WHEN 'weekly' THEN date_trunc('week',$2::date::timestamp)::date WHEN 'monthly' THEN date_trunc('month',$2::date::timestamp)::date ELSE $2::date END AND e.work_date<=$2::date WHERE t.scope='department' AND t.effective_from<=$2::date AND (t.effective_until IS NULL OR t.effective_until>=$2::date) AND EXISTS(SELECT 1 FROM public.employees emp CROSS JOIN LATERAL regexp_split_to_table(COALESCE(emp.department,''),',') m(name) WHERE emp.id=$1 AND (lower(trim(m.name)) IN(lower(trim(d.name)),lower(trim(d.code))) OR EXISTS(SELECT 1 FROM public.workflow_department_mappings x WHERE x.workflow_department_id=d.id AND lower(trim(x.employee_department))=lower(trim(m.name))))) ORDER BY d.name,t.display_order,t.title`, [id, date])
        ]);
        return res.json({ success: true, employee: employee.rows[0], date, events: events.rows, contributions: contributions.rows, checklist: checklist.rows, sharedChecklist: shared.rows });
    }
    catch (e) {
        return error(res, e);
    }
});
exports.default = router;
