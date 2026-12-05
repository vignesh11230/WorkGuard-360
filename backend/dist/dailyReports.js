"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
router.use(authMiddleware_1.authenticateToken);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()); const part = (type) => parts.find(p => p.type === type)?.value; return `${part('year')}-${part('month')}-${part('day')}`; };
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
            db_1.pool.query(`SELECT t.id,t.title,t.scope,t.frequency,t.input_type,t.mandatory,t.employee_id,t.effective_until,t.created_by,creator.username AS created_by_name,finisher.username AS updated_by_name,( $3::boolean OR t.created_by=$5::uuid ) AS can_manage,e.id AS entry_id,COALESCE(e.status,'pending') AS status,e.quantity,e.remarks FROM public.daily_checklist_templates t LEFT JOIN public.app_users creator ON creator.id=t.created_by LEFT JOIN public.daily_checklist_entries e ON e.template_id=t.id AND e.period_start=CASE t.frequency WHEN 'weekly' THEN date_trunc('week',$2::date::timestamp)::date WHEN 'monthly' THEN date_trunc('month',$2::date::timestamp)::date ELSE $2::date END AND e.work_date<=$2::date LEFT JOIN public.app_users finisher ON finisher.id=e.updated_by WHERE t.department_id=$1 AND t.effective_from <= $2::date AND (t.effective_until IS NULL OR t.effective_until >= $2::date) AND (t.deleted_on IS NULL OR t.deleted_on > $2::date) AND ($3::boolean OR t.scope='department' OR t.employee_id=$4::uuid) ORDER BY t.display_order,t.title`, [id, date, req.user.role === 'admin', req.user.employeeId ?? null, req.user.userId]),
            db_1.pool.query(`SELECT * FROM public.daily_department_reviews WHERE department_id=$1 AND work_date=$2::date`, [id, date])
        ]);
        return res.json({ success: true, department: d.rows[0], date, can_configure: date === today(), events: events.rows, output: output.rows, checklist: checklist.rows, review: review.rows[0] ?? null });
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
    const b = req.body ?? {}, id = String(b.departmentId ?? ''), title = text(b.title, 200), scope = b.scope, frequency = b.frequency ?? 'daily', input = b.inputType ?? 'checkbox';
    await authorize(req, c, id);
    if (!title || !['department', 'individual'].includes(scope) || !['daily', 'weekly', 'monthly'].includes(frequency) || !['checkbox', 'quantity', 'remarks'].includes(input))
        reject(400, 'Invalid checklist template.');
    const employee = scope === 'individual' ? String(req.user.role === 'admin' ? b.employeeId ?? '' : req.user.employeeId ?? '') : null;
    if (employee && !uuid.test(employee) || scope === 'individual' && !employee)
        reject(400, 'Employee required.');
    if (employee) {
        const a = await c.query(`SELECT d.id FROM public.workflow_departments d WHERE d.id=$1 AND ${access}`, [id, false, employee]);
        if (!a.rowCount)
            reject(400, 'Employee is not in this department.');
    }
    const r = await c.query(`INSERT INTO public.daily_checklist_templates(department_id,employee_id,title,scope,frequency,input_type,mandatory,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [id, employee, title, scope, frequency, input, b.mandatory !== false, req.user.userId]);
    await audit(req, c, id, today(), 'template_created', r.rows[0]);
    return r.rows[0];
}));
router.post('/checklist/entries', write(async (req, c) => {
    const b = req.body ?? {}, id = String(b.templateId ?? ''), date = dateOf(b.date), status = b.status;
    if (!uuid.test(id) || !['pending', 'completed', 'not_applicable'].includes(status))
        reject(400, 'Invalid checklist entry.');
    const r = await c.query(`SELECT *,CASE frequency WHEN 'weekly' THEN date_trunc('week',$2::date::timestamp)::date WHEN 'monthly' THEN date_trunc('month',$2::date::timestamp)::date ELSE $2::date END AS period FROM public.daily_checklist_templates WHERE id=$1 AND deleted_on IS NULL AND effective_from<=$2::date AND (effective_until IS NULL OR effective_until >=$2::date) FOR UPDATE`, [id, date]);
    const t = r.rows[0];
    if (!t)
        reject(404, 'Checklist not available.');
    await authorize(req, c, t.department_id);
    if (t.scope === 'individual' && req.user.role !== 'admin' && t.employee_id !== req.user.employeeId)
        reject(403, 'Individual checklist access denied.');
    const remarks = status === 'pending' ? '' : text(b.remarks), quantity = status === 'pending' || b.quantity == null ? null : qty(b.quantity);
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
            db_1.pool.query(`SELECT t.id,t.title,t.frequency,d.name AS department,COALESCE(e.status,'pending') AS status,e.quantity,e.remarks FROM public.daily_checklist_templates t JOIN public.workflow_departments d ON d.id=t.department_id LEFT JOIN public.daily_checklist_entries e ON e.template_id=t.id AND e.period_start=CASE t.frequency WHEN 'weekly' THEN date_trunc('week',$2::date::timestamp)::date WHEN 'monthly' THEN date_trunc('month',$2::date::timestamp)::date ELSE $2::date END AND e.work_date<=$2::date WHERE t.employee_id=$1 AND t.scope='individual' AND t.effective_from<=$2::date AND (t.effective_until IS NULL OR t.effective_until>=$2::date) AND (t.deleted_on IS NULL OR t.deleted_on > $2::date) ORDER BY d.name,t.display_order,t.title`, [id, date]),
            db_1.pool.query(`SELECT t.id,t.title,t.frequency,d.name AS department,COALESCE(e.status,'pending') AS status,e.quantity,e.remarks FROM public.daily_checklist_templates t JOIN public.workflow_departments d ON d.id=t.department_id LEFT JOIN public.daily_checklist_entries e ON e.template_id=t.id AND e.period_start=CASE t.frequency WHEN 'weekly' THEN date_trunc('week',$2::date::timestamp)::date WHEN 'monthly' THEN date_trunc('month',$2::date::timestamp)::date ELSE $2::date END AND e.work_date<=$2::date WHERE t.scope='department' AND t.effective_from<=$2::date AND (t.effective_until IS NULL OR t.effective_until>=$2::date) AND (t.deleted_on IS NULL OR t.deleted_on > $2::date) AND EXISTS(SELECT 1 FROM public.employees emp CROSS JOIN LATERAL regexp_split_to_table(COALESCE(emp.department,''),',') m(name) WHERE emp.id=$1 AND (lower(trim(m.name)) IN(lower(trim(d.name)),lower(trim(d.code))) OR EXISTS(SELECT 1 FROM public.workflow_department_mappings x WHERE x.workflow_department_id=d.id AND lower(trim(x.employee_department))=lower(trim(m.name))))) ORDER BY d.name,t.display_order,t.title`, [id, date])
        ]);
        return res.json({ success: true, employee: employee.rows[0], date, events: events.rows, contributions: contributions.rows, checklist: checklist.rows, sharedChecklist: shared.rows });
    }
    catch (e) {
        return error(res, e);
    }
});
router.post('/checklist/templates/retire', write(async (req, c) => {
    const id = String(req.body?.templateId ?? '');
    if (!uuid.test(id))
        reject(400, 'Invalid template.');
    const r = await c.query(`SELECT * FROM public.daily_checklist_templates WHERE id=$1 AND deleted_on IS NULL AND effective_until IS NULL AND effective_from<=$2::date FOR UPDATE`, [id, today()]);
    const t = r.rows[0];
    if (!t)
        reject(409, 'Template already changed or unavailable.');
    await authorize(req, c, t.department_id);
    if (req.user.role !== 'admin' && t.created_by !== req.user.userId)
        reject(403, 'Only the creator or admin can manage this responsibility.');
    await c.query(`UPDATE public.daily_checklist_templates SET is_active=false,effective_until=$2::date,deleted_on=$2::date WHERE id=$1`, [id, today()]);
    await audit(req, c, t.department_id, today(), 'template_retired', { id });
    return { id };
}));
router.post('/checklist/templates/edit', write(async (req, c) => {
    const b = req.body ?? {}, id = String(b.templateId ?? ''), title = text(b.title, 200), frequency = b.frequency, input = b.inputType;
    if (!uuid.test(id) || !title || !['daily', 'weekly', 'monthly'].includes(frequency) || !['checkbox', 'quantity', 'remarks'].includes(input))
        reject(400, 'Invalid template.');
    const r = await c.query(`SELECT * FROM public.daily_checklist_templates WHERE id=$1 AND deleted_on IS NULL AND effective_until IS NULL AND effective_from<=$2::date FOR UPDATE`, [id, today()]);
    const t = r.rows[0];
    if (!t)
        reject(409, 'Template already changed or unavailable.');
    await authorize(req, c, t.department_id);
    if (req.user.role !== 'admin' && t.created_by !== req.user.userId)
        reject(403, 'Only the creator or admin can manage this responsibility.');
    await c.query(`UPDATE public.daily_checklist_templates SET is_active=false,effective_until=$2::date WHERE id=$1`, [id, today()]);
    const n = await c.query(`INSERT INTO public.daily_checklist_templates(department_id,employee_id,title,scope,frequency,input_type,mandatory,display_order,effective_from,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::date+1,$10) RETURNING *`, [t.department_id, t.employee_id, title, t.scope, frequency, input, t.mandatory, t.display_order, today(), t.created_by]);
    await audit(req, c, t.department_id, today(), 'template_replaced', { oldId: id, newId: n.rows[0].id });
    return n.rows[0];
}));
// Independent employee checklist
router.get('/responsibilities', async (req, res) => {
    try {
        const employee = String(req.user.role === 'admin' ? req.query.employeeId ?? '' : req.user.employeeId ?? '');
        if (!uuid.test(employee))
            reject(400, 'Select an employee.');
        const date = dateOf(req.query.date);
        const r = await db_1.pool.query(`SELECT t.id,CASE WHEN $2::date < $3::date THEN COALESCE(e.title_snapshot,t.title) ELSE t.title END AS title,t.input_type,COALESCE(e.completed,false) AS completed,COALESCE(e.entry_text,e.quantity::text) AS quantity FROM public.employee_responsibilities t LEFT JOIN public.employee_responsibility_entries e ON e.responsibility_id=t.id AND e.work_date=$2::date WHERE t.employee_id=$1 AND t.created_on<=$2::date AND (t.deleted_on IS NULL OR t.deleted_on>$2::date) ORDER BY t.created_on,t.title,t.id`, [employee, date, today()]);
        return res.json({ success: true, items: r.rows });
    }
    catch (e) {
        if (e instanceof ReportError)
            return res.status(e.status).json({ success: false, message: e.message });
        return error(res, e);
    }
});
router.post('/responsibilities/create', write(async (req, c) => {
    const b = req.body ?? {}, employee = String(req.user.role === 'admin' ? b.employeeId ?? '' : req.user.employeeId ?? ''), title = text(b.title, 200), input = b.inputType;
    if (!uuid.test(employee) || !title || !['checkbox', 'quantity'].includes(input))
        reject(400, 'Invalid responsibility.');
    const emp = await c.query(`SELECT id FROM public.employees WHERE id=$1 AND employment_status='active'`, [employee]);
    if (!emp.rowCount)
        reject(400, 'Active employee required.');
    const r = await c.query(`INSERT INTO public.employee_responsibilities(employee_id,title,input_type,created_by) VALUES($1,$2,$3,$4) RETURNING *`, [employee, title, input, req.user.userId]);
    return r.rows[0];
}));
router.post('/responsibilities/update', write(async (req, c) => {
    const b = req.body ?? {}, id = String(b.id ?? ''), action = b.action;
    if (!uuid.test(id))
        reject(400, 'Invalid responsibility.');
    const r = await c.query(`SELECT * FROM public.employee_responsibilities WHERE id=$1 AND deleted_on IS NULL FOR UPDATE`, [id]);
    const t = r.rows[0];
    if (!t)
        reject(404, 'Responsibility unavailable.');
    if (req.user.role !== 'admin' && t.employee_id !== req.user.employeeId)
        reject(403, 'Access denied.');
    if (action === 'rename') {
        const title = text(b.title, 200), input = b.inputType === undefined ? t.input_type : b.inputType;
        if (!title || !['checkbox', 'quantity'].includes(input))
            reject(400, 'Invalid name or input type.');
        if (input === t.input_type) {
            await c.query(`UPDATE public.employee_responsibilities SET title=$2 WHERE id=$1`, [id, title]);
            return { id };
        }
        const date = today();
        // Retire the old definition so historical reports retain the original input type.
        await c.query(`UPDATE public.employee_responsibilities SET deleted_on=$2::date WHERE id=$1`, [id, date]);
        const replacement = await c.query(`INSERT INTO public.employee_responsibilities(employee_id,title,input_type,created_by,created_on) VALUES($1,$2,$3,$4,$5::date) RETURNING id`, [t.employee_id, title, input, t.created_by, date]);
        return { id: replacement.rows[0].id };
    }
    if (action === 'delete') {
        await c.query(`UPDATE public.employee_responsibilities SET deleted_on=$2 WHERE id=$1`, [id, today()]);
        return { id };
    }
    if (!['save', 'reset'].includes(action))
        reject(400, 'Invalid action.');
    const date = dateOf(b.date);
    if (date !== today())
        reject(400, 'Only current day entries can be changed.');
    const completed = action === 'save';
    const raw = b.quantity;
    const entryText = completed && t.input_type === 'quantity' ? (typeof raw === 'string' ? raw.trim() : typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : '') : null;
    if (completed && t.input_type === 'quantity' && (!entryText || entryText.length > 2000))
        reject(400, 'Enter text or number (maximum 2000 characters).');
    await c.query(`INSERT INTO public.employee_responsibility_entries(responsibility_id,work_date,title_snapshot,completed,quantity,entry_text,updated_by) VALUES($1,$2,$3,$4,NULL,$5,$6) ON CONFLICT(responsibility_id,work_date) DO UPDATE SET completed=EXCLUDED.completed,quantity=EXCLUDED.quantity,entry_text=EXCLUDED.entry_text,updated_by=EXCLUDED.updated_by,updated_at=now()`, [id, date, t.title, completed, entryText, req.user.userId]);
    return { id };
}));
router.get('/employee-summary/:id', async (req, res) => {
    if (req.user.role !== 'admin')
        return res.status(403).json({ success: false, message: 'Admin access required.' });
    const id = String(req.params.id), date = String(req.query.date ?? today());
    if (!uuid.test(id) || !validDate(date) || date > today())
        return res.status(400).json({ success: false, message: 'Invalid employee or date.' });
    try {
        const employee = await db_1.pool.query(`SELECT id,employee_code,concat_ws(' ',first_name,last_name) AS name,department FROM public.employees WHERE id=$1`, [id]);
        if (!employee.rowCount)
            return res.status(404).json({ success: false, message: 'Employee not found.' });
        const [events, attendance, fiveS, checklist] = await Promise.allSettled([
            db_1.pool.query(`SELECT e.id,e.action,e.created_at,t.step_name,d.name AS department,COALESCE(o.nlp_number,o.order_number) AS order_number FROM public.workflow_task_events e JOIN public.app_users u ON u.id=e.actor_user_id JOIN public.production_order_tasks t ON t.id=e.task_id JOIN public.production_orders o ON o.id=t.order_id LEFT JOIN public.workflow_departments d ON d.id=t.department_id WHERE u.employee_id=$1 AND e.created_at>=($2::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND e.created_at<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata') UNION ALL SELECT h.source_event_id,h.action,h.created_at,h.details->>'step_name',d.name,h.details->>'order_number' FROM public.daily_report_events h JOIN public.app_users u ON u.id=h.actor_user_id LEFT JOIN public.workflow_departments d ON d.id=h.department_id WHERE u.employee_id=$1 AND h.work_date=$2::date AND h.source_event_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.workflow_task_events e WHERE e.id=h.source_event_id) ORDER BY created_at DESC`, [id, date]),
            db_1.pool.query(`SELECT check_in,check_out,status FROM public.attendance WHERE employee_id=$1 AND attendance_date=$2::date`, [id, date]),
            db_1.pool.query(`SELECT j.id,j.title,j.category,j.schedule_type,d.status,d.completion_remarks FROM public.five_s_jobs j JOIN public.five_s_daily_submissions d ON d.job_id=j.id WHERE j.assigned_employee_id=$1 AND d.work_date=$2::date AND (j.deleted_at IS NULL OR (j.deleted_at AT TIME ZONE 'Asia/Kolkata')::date>$2::date) ORDER BY j.title`, [id, date]),
            db_1.pool.query(`SELECT t.id,CASE WHEN $2::date<$3::date THEN COALESCE(e.title_snapshot,t.title) ELSE t.title END AS title,t.input_type,COALESCE(e.completed,false) AS completed,COALESCE(e.entry_text,e.quantity::text) AS quantity FROM public.employee_responsibilities t LEFT JOIN public.employee_responsibility_entries e ON e.responsibility_id=t.id AND e.work_date=$2::date WHERE t.employee_id=$1 AND t.created_on<=$2::date AND (t.deleted_on IS NULL OR t.deleted_on>$2::date) ORDER BY t.title`, [id, date, today()])
        ]);
        const rows = (r) => { if (r.status === 'fulfilled')
            return r.value.rows; console.error('Employee summary section', r.reason); return null; };
        // Single assignments have no reliable daily completion history; report due dates with current status separately.
        const single = await db_1.pool.query(`SELECT id,title,category,status,schedule_type,completion_remarks FROM public.five_s_jobs WHERE assigned_employee_id=$1 AND schedule_type='single' AND deleted_at IS NULL AND (due_at AT TIME ZONE 'Asia/Kolkata')::date=$2::date ORDER BY title`, [id, date]).then(r => r.rows).catch(e => { console.error(e); return null; });
        return res.json({ success: true, employee: employee.rows[0], date, events: rows(events), attendance: rows(attendance), fiveS: rows(fiveS), single, checklist: rows(checklist) });
    }
    catch (e) {
        return error(res, e);
    }
});
exports.default = router;
