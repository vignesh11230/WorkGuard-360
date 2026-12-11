"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const preOrderFiles_1 = __importStar(require("./preOrderFiles"));
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const preOrderSamples_1 = __importDefault(require("./preOrderSamples"));
const router = (0, express_1.Router)();
router.use(authMiddleware_1.authenticateToken);
router.use(preOrderSamples_1.default);
router.use(preOrderFiles_1.default);
const clean = (v) => typeof v === 'string' ? v.trim().slice(0, 4000) : '';
// Deliver a general notification without making artwork availability depend on
// the notification table's configuration. No draft content is included.
async function notifyArtwork(c, employeeId, title, message) {
    await c.query('SAVEPOINT artwork_notification');
    try {
        await c.query(`INSERT INTO public.notifications(user_id,title,message,notification_type)
     SELECT id,$2,$3,'pre_order' FROM public.app_users
     WHERE employee_id::text=$1 AND role='employee' AND is_active=TRUE`, [String(employeeId), title, message]);
    }
    catch (error) {
        await c.query('ROLLBACK TO SAVEPOINT artwork_notification');
        console.error('[Artwork notification] Delivery failed; task remains available in My Pre-Orders.', error);
    }
    await c.query('RELEASE SAVEPOINT artwork_notification');
}
router.get('/employees', async (_req, res) => {
    const result = await db_1.pool.query("SELECT id, first_name, last_name FROM public.employees WHERE employment_status='active' ORDER BY first_name");
    res.json(result.rows);
});
router.get('/shared-references', async (req, res) => {
    try {
        const result = await db_1.pool.query(`SELECT p.id,p.product,r.customer,r.reference,r.instructions,r.created_at,
 (SELECT e.actor FROM public.pre_order_events e WHERE e.product_id=p.id AND e.action='created' ORDER BY e.id LIMIT 1) AS created_by
 FROM public.pre_order_products p JOIN public.pre_order_requests r ON r.id=p.request_id
 WHERE p.designer_id=$1 AND p.reviewer_id=$1 AND p.stage='artwork' AND NOT EXISTS(SELECT 1 FROM public.pre_order_events e WHERE e.product_id=p.id AND e.action='request_deleted') ORDER BY r.created_at DESC`, [req.user.employeeId || null]);
        res.json(result.rows);
    }
    catch (e) {
        console.error(e);
        res.status(500).json({ message: 'Unable to load shared references' });
    }
});
router.get('/', async (req, res) => {
    try {
        const result = await db_1.pool.query(`SELECT p.*, NULLIF(trim(concat_ws(' ', d.first_name, d.last_name)), '') AS designer_name, NULLIF(trim(concat_ws(' ', v.first_name, v.last_name)), '') AS reviewer_name, r.customer,r.reference,r.instructions,r.created_at, (SELECT e.actor FROM public.pre_order_events e WHERE e.product_id=p.id AND e.action='created' ORDER BY e.id LIMIT 1) AS created_by, 'REQ-' || extract(year from r.created_at)::int || '-' || lpad(r.id::text, greatest(4,length(r.id::text)), '0') AS request_number,
 (SELECT coalesce(json_agg(e ORDER BY e.id DESC),'[]'::json) FROM public.pre_order_events e WHERE e.product_id=p.id) AS events
 FROM public.pre_order_products p JOIN public.pre_order_requests r ON r.id=p.request_id LEFT JOIN public.employees d ON d.id::text=p.designer_id::text LEFT JOIN public.employees v ON v.id::text=p.reviewer_id::text WHERE NOT EXISTS (SELECT 1 FROM public.pre_order_events z WHERE z.product_id=p.id AND z.action='request_deleted') AND ($1::boolean OR (CASE WHEN p.stage='artwork_approved' THEN coalesce(p.responsible_employee_id,p.designer_id) ELSE p.designer_id END)=$2 OR (p.reviewer_id=$2 AND p.stage='internal_review')) ORDER BY p.updated_at DESC`, [req.user.role === 'admin', req.user.employeeId]);
        res.json(result.rows);
    }
    catch (error) {
        console.error("[Pre-order list]", error);
        res.status(500).json({ message: "Unable to load pre-order requests. Check backend terminal." });
    }
});
router.post('/', (req, res, next) => {
    if (!req.is('multipart/form-data'))
        return next();
    (0, preOrderFiles_1.referenceUpload)(req, res, async (error) => {
        if (error) {
            await Promise.all((req.files || []).map(f => (0, promises_1.unlink)(f.path).catch(() => { })));
            res.status(400).json({ message: error.message || 'Reference upload failed' });
            return;
        }
        try {
            req.body = JSON.parse(req.body.request);
            next();
        }
        catch {
            await Promise.all((req.files || []).map(f => (0, promises_1.unlink)(f.path).catch(() => { })));
            res.status(400).json({ message: 'Invalid request data' });
        }
    });
}, async (req, res) => {
    const uploads = (req.files || []);
    let committed = false;
    const { customer, reference, instructions, products } = req.body || {};
    if (!clean(customer) || !Array.isArray(products) || !products.length || products.length > 50) {
        await Promise.all(uploads.map(f => (0, promises_1.unlink)(f.path).catch(() => { })));
        res.status(400).json({ message: 'Customer and 1–50 products required' });
        return;
    }
    let client;
    try {
        client = await db_1.pool.connect();
        await client.query('BEGIN');
        const r = await client.query('INSERT INTO public.pre_order_requests(customer,reference,instructions,created_by) VALUES($1,$2,$3,$4) RETURNING id', [clean(customer), clean(reference), clean(instructions), req.user.userId]);
        let anchorId;
        for (const p of products) {
            const d = clean(p.designer_id), v = clean(p.reviewer_id);
            if (!clean(p.product) || !['OP', 'DP', 'WL'].includes(p.method) || !d || !v || d === v)
                throw new Error('Product, method and two different employees required');
            const eligible = await client.query("SELECT id FROM public.employees WHERE id::text=ANY($1::text[]) AND employment_status='active'", [[d, v]]);
            if (eligible.rowCount !== 2)
                throw new Error('Select active employees');
            const item = await client.query('INSERT INTO public.pre_order_products(request_id,product,method,designer_id,reviewer_id) VALUES($1,$2,$3,$4,$5) RETURNING id', [r.rows[0].id, clean(p.product), p.method, d, v]);
            await client.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,1,$2,$3,$4)', [item.rows[0].id, 'created', clean(instructions), req.user.username]);
            anchorId ||= item.rows[0].id;
            await notifyArtwork(client, d, 'Artwork assigned', 'A new artwork task is available in My Pre-Orders.');
        }
        for (const f of uploads) {
            if (!f.size)
                throw Error('Empty reference file');
            await client.query('INSERT INTO public.pre_order_files(product_id,revision,file_type,original_name,stored_name,mime_type,file_size,uploaded_by) VALUES($1,1,$2,$3,$4,$5,$6,$7)', [anchorId, 'customer_reference', node_path_1.default.basename(f.originalname), f.filename, 'application/octet-stream', f.size, req.user.username]);
        }
        await client.query('COMMIT');
        committed = true;
        res.status(201).json({ id: r.rows[0].id });
    }
    catch (e) {
        if (client)
            await client.query('ROLLBACK');
        res.status(400).json({ message: e instanceof Error ? e.message : 'Unable to create request' });
    }
    finally {
        client?.release();
        if (!committed)
            await Promise.all(uploads.map(f => (0, promises_1.unlink)(f.path).catch(() => { })));
    }
});
router.post('/:id/handover', async (req, res) => {
    const u = req.user, target = clean(req.body?.employee_id), reason = clean(req.body?.reason);
    if (!/^\d+$/.test(req.params.id) || !target || !reason || (u.role !== 'admin' && req.body?.permission !== true)) {
        res.status(400).json({ message: 'Designer, reason and permission confirmation required' });
        return;
    }
    const c = await db_1.pool.connect();
    try {
        await c.query('BEGIN');
        const p = (await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
        if (!p || p.stage !== 'artwork_approved' || Number(p.revision) !== Number(req.body.revision))
            throw Error('Current approved artwork required');
        const owner = String(p.responsible_employee_id || p.designer_id);
        if (u.role !== 'admin' && owner !== String(u.employeeId || ''))
            throw Error('Only current responsible designer may hand over');
        if (target === owner)
            throw Error('Select another designer');
        if ((await c.query("SELECT 1 FROM public.pre_order_events WHERE product_id=$1 AND action='request_deleted'", [p.id])).rowCount)
            throw Error('Request removed');
        if ((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1', [p.id])).rowCount || (await c.query('SELECT 1 FROM public.pre_order_approved_records WHERE product_id=$1', [p.id])).rowCount)
            throw Error('Handover after sample creation or filing is not supported yet');
        if (!(await c.query("SELECT 1 FROM public.employees WHERE id::text=$1 AND employment_status='active'", [target])).rowCount)
            throw Error('Select active employee');
        await c.query('UPDATE public.pre_order_products SET responsible_employee_id=$1,updated_at=now() WHERE id=$2', [target, p.id]);
        await c.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,$2,$3,$4,$5)', [p.id, p.revision, 'job_handover', JSON.stringify({ from: owner, to: target, reason, permission_confirmed: req.body.permission === true, admin_override: u.role === 'admin' }), u.username]);
        await notifyArtwork(c, target, 'Job handed over', 'Approved artwork is ready for your next action.');
        await c.query('COMMIT');
        res.json({ ok: true });
    }
    catch (e) {
        await c.query('ROLLBACK');
        res.status(400).json({ message: e instanceof Error ? e.message : 'Handover failed' });
    }
    finally {
        c.release();
    }
});
router.get('/:id/sample-decision', async (req, res) => {
    try {
        const p = (await db_1.pool.query("SELECT id,revision,stage,designer_id,reviewer_id,responsible_employee_id,sample_required,sample_decision_revision FROM public.pre_order_products WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM public.pre_order_events e WHERE e.product_id=pre_order_products.id AND e.action='request_deleted')", [req.params.id])).rows[0];
        const u = req.user;
        if (!p || !(u.role === 'admin' || (String(p.responsible_employee_id || p.designer_id) === String(u.employeeId || '') || (p.stage === 'internal_review' && String(p.reviewer_id) === String(u.employeeId || ''))))) {
            res.sendStatus(404);
            return;
        }
        res.json({ required: Number(p.sample_decision_revision) === Number(p.revision) ? p.sample_required : null, revision: p.revision, filed_id: (await db_1.pool.query('SELECT id FROM public.pre_order_approved_records WHERE product_id=$1 AND artwork_revision=$2 AND sample_required=false', [p.id, p.revision])).rows[0]?.id || null });
    }
    catch (e) {
        console.error(e);
        res.status(400).json({ message: 'Unable to load sample decision' });
    }
});
router.post('/:id/sample-decision', async (req, res) => {
    if (!/^\d+$/.test(req.params.id) || typeof req.body?.required !== 'boolean') {
        res.status(400).json({ message: 'Select Yes or No' });
        return;
    }
    const c = await db_1.pool.connect();
    try {
        await c.query('BEGIN');
        const p = (await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
        const u = req.user;
        if (!p || p.stage !== 'artwork_approved' || Number(p.revision) !== Number(req.body.revision) || !(u.role === 'admin' || String(p.responsible_employee_id || p.designer_id) === String(u.employeeId || '')))
            throw Error('Current approved artwork and permission required');
        if ((await c.query("SELECT 1 FROM public.pre_order_events WHERE product_id=$1 AND action='request_deleted'", [p.id])).rowCount)
            throw Error('Request removed');
        if ((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND artwork_revision=$2', [p.id, p.revision])).rowCount)
            throw Error('Sample already exists for this revision');
        if ((await c.query('SELECT 1 FROM public.pre_order_approved_records WHERE product_id=$1 AND artwork_revision=$2', [p.id, p.revision])).rowCount)
            throw Error('Order already filed');
        await c.query('UPDATE public.pre_order_products SET sample_required=$1,sample_decision_revision=$2,updated_at=now() WHERE id=$3', [req.body.required, p.revision, p.id]);
        await c.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,$2,$3,$4,$5)', [p.id, p.revision, 'sample_decision', req.body.required ? 'Digital sample required' : 'Digital sample not required', u.username]);
        await c.query('COMMIT');
        res.json({ required: req.body.required, revision: p.revision });
    }
    catch (e) {
        await c.query('ROLLBACK');
        res.status(400).json({ message: e instanceof Error ? e.message : 'Decision failed' });
    }
    finally {
        c.release();
    }
});
router.post('/:id/file-approved-artwork', async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) {
        res.sendStatus(400);
        return;
    }
    const c = await db_1.pool.connect();
    try {
        await c.query('BEGIN');
        const p = (await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0], u = req.user;
        if (!p || p.stage !== 'artwork_approved' || Number(p.revision) !== Number(req.body?.revision) || !(u.role === 'admin' || String(p.responsible_employee_id || p.designer_id) === String(u.employeeId || '')))
            throw Error('Current approved artwork and permission required');
        if ((await c.query("SELECT 1 FROM public.pre_order_events WHERE product_id=$1 AND action='request_deleted'", [p.id])).rowCount)
            throw Error('Request removed');
        if (p.sample_required !== false || Number(p.sample_decision_revision) !== Number(p.revision))
            throw Error('Select No — sample not required first');
        const existing = (await c.query('SELECT id FROM public.pre_order_approved_records WHERE product_id=$1 AND artwork_revision=$2 AND sample_required=false', [p.id, p.revision])).rows[0];
        if (existing) {
            await c.query('COMMIT');
            res.json({ id: existing.id });
            return;
        }
        if ((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND artwork_revision=$2', [p.id, p.revision])).rowCount)
            throw Error('A sample already exists for this revision');
        const files = (await c.query(`SELECT f.id,f.file_type FROM public.pre_order_files f JOIN public.pre_order_products fp ON fp.id=f.product_id WHERE (fp.request_id=$1 AND f.file_type='customer_reference') OR (f.product_id=$2 AND f.revision=$3 AND f.file_type IN ('artwork_source','artwork_preview','approval_evidence')) ORDER BY f.id FOR SHARE OF f`, [p.request_id, p.id, p.revision])).rows;
        if (!files.some(f => f.file_type === 'artwork_source') || !files.some(f => f.file_type === 'approval_evidence'))
            throw Error('Approved artwork source and customer approval evidence required');
        const record = (await c.query('INSERT INTO public.pre_order_approved_records(product_id,artwork_revision,sample_required,filed_by) VALUES($1,$2,false,$3) RETURNING id', [p.id, p.revision, u.username])).rows[0];
        for (const f of files)
            await c.query('INSERT INTO public.pre_order_approved_files(approved_record_id,file_id) VALUES($1,$2)', [record.id, f.id]);
        await c.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,$2,$3,$4,$5)', [p.id, p.revision, 'approved_artwork_filed', 'Approved record ' + record.id + '; sample not required', u.username]);
        await c.query('COMMIT');
        res.status(201).json({ id: record.id });
    }
    catch (e) {
        await c.query('ROLLBACK');
        res.status(400).json({ message: e instanceof Error ? e.message : 'Filing failed' });
    }
    finally {
        c.release();
    }
});
router.post('/:id/action', async (req, res) => {
    const action = clean(req.body.action), note = clean(req.body.note), user = req.user;
    if (!/^\d+$/.test(req.params.id) || (!note && !['sent', 'received_approved', 'approve'].includes(action))) {
        res.status(400).json({ message: 'Valid product and evidence or correction note required' });
        return;
    }
    const c = await db_1.pool.connect();
    try {
        await c.query('BEGIN');
        const r = await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE', [req.params.id]);
        const p = r.rows[0];
        if (!p || (await c.query("SELECT 1 FROM public.pre_order_events WHERE product_id=$1 AND action='request_deleted'", [p.id])).rowCount)
            throw new Error('Product not found');
        if (Number(req.body.revision) !== Number(p.revision) || req.body.stage !== p.stage)
            throw new Error('Request changed. Refresh and try again.');
        let next = '', rev = p.revision;
        if (!note && !(p.stage === 'customer_review' && ['sent', 'received_approved', 'approve'].includes(action)))
            throw Error('Note required');
        let combined = false;
        if (p.stage === 'artwork' && action === 'submit' && user.role !== 'admin' && String(user.employeeId || '') === String(p.designer_id))
            next = 'internal_review';
        if (p.stage === 'internal_review' && user.role !== 'admin' && String(user.employeeId || '') === String(p.reviewer_id) && String(user.employeeId || '') !== String(p.designer_id)) {
            if (action === 'approve')
                next = 'customer_review';
            if (action === 'correct') {
                next = 'artwork';
                rev++;
            }
        }
        if (p.stage === 'customer_review' && user.role !== 'admin' && String(user.employeeId || '') === String(p.designer_id)) {
            const history = await c.query("SELECT action FROM public.pre_order_events WHERE product_id=$1 AND revision=$2 AND action IN ('customer_review:sent','customer_review:received_approved','customer_review:received_correction') ORDER BY id DESC", [p.id, p.revision]);
            const last = history.rows[0]?.action;
            if (action === 'sent' && !last) {
                if (!['WhatsApp', 'Email', 'Other'].includes(req.body.method))
                    throw Error('Select communication method');
                next = p.stage;
            }
            if (['received_approved', 'received_correction'].includes(action) && last === 'customer_review:sent') {
                combined = true;
                next = action === 'received_approved' ? 'artwork_approved' : 'artwork';
                if (action === 'received_correction')
                    rev++;
            }
            if (action === 'approve' && last === 'customer_review:received_approved')
                next = 'artwork_approved';
            if (action === 'correct' && last === 'customer_review:received_correction') {
                next = 'artwork';
                rev++;
            }
        }
        if (!next)
            throw new Error('Action not permitted for this stage or employee');
        if (action === 'submit' || (action === 'approve' && p.stage === 'internal_review')) {
            const files = await c.query("SELECT count(DISTINCT file_type)::int AS n FROM public.pre_order_files WHERE product_id=$1 AND revision=$2 AND file_type='artwork_source'", [p.id, p.revision]);
            if (files.rows[0].n !== 1)
                throw Error('Upload source artwork for this revision');
        }
        if (next === 'artwork_approved' && p.stage === 'customer_review') {
            const evidence = await c.query("SELECT 1 FROM public.pre_order_files WHERE product_id=$1 AND revision=$2 AND file_type='approval_evidence' AND created_at >= (SELECT max(created_at) FROM public.pre_order_events WHERE product_id=$1 AND revision=$2 AND action IN ('customer_review:sent','customer_review:received_approved'))", [p.id, p.revision]);
            if (!evidence.rowCount)
                throw Error('Upload customer approval evidence');
        }
        await c.query('UPDATE public.pre_order_products SET stage=$1,revision=$2,updated_at=now() WHERE id=$3', [next, rev, p.id]);
        await c.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,$2,$3,$4,$5)', [p.id, p.revision, `${p.stage}:${action}`, action === 'sent' ? `Via ${req.body.method}: ${note}` : (note || 'Customer approved'), user.username]);
        if (combined)
            await c.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,$2,$3,$4,$5)', [p.id, p.revision, `customer_review:${next === 'artwork_approved' ? 'approve' : 'correct'}`, note || 'Customer approved', user.username]);
        // Notify only the next responsible employee after the validated stage transition.
        if (p.stage === 'artwork' && action === 'submit') {
            await notifyArtwork(c, p.reviewer_id, 'Artwork ready for review', `Revision A${p.revision} has been submitted. Open My Pre-Orders to review the artwork.`);
        }
        else if (p.stage === 'internal_review' && action === 'correct') {
            await notifyArtwork(c, p.designer_id, 'Artwork correction required', `Revision A${rev} is ready for correction. Open My Pre-Orders for the reviewer notes.`);
        }
        else if (p.stage === 'internal_review' && action === 'approve') {
            await notifyArtwork(c, p.designer_id, 'Artwork internally approved', 'Artwork is ready for customer communication. Open My Pre-Orders.');
        }
        else if (p.stage === 'customer_review' && next === 'artwork') {
            await notifyArtwork(c, p.designer_id, 'Customer artwork correction', `Revision A${rev} is ready for correction in My Pre-Orders.`);
        }
        await c.query('COMMIT');
        res.json({ success: true });
    }
    catch (e) {
        await c.query('ROLLBACK');
        res.status(400).json({ message: e instanceof Error ? e.message : 'Action failed' });
    }
    finally {
        c.release();
    }
});
router.delete('/:id', async (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.id)) {
        res.sendStatus(400);
        return;
    }
    const c = await db_1.pool.connect();
    try {
        await c.query('BEGIN');
        const p = (await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
        if (!p)
            throw Error('Product not found');
        if (req.user.role !== 'admin' && (req.query.scope === 'request' || String(p.designer_id) !== String(req.user.employeeId || '')))
            throw Error('Only the assigned designer may remove this product.');
        await c.query('SELECT id FROM public.pre_order_requests WHERE id=$1 FOR UPDATE', [p.request_id]);
        const items = req.query.scope === 'request' ? (await c.query('SELECT * FROM public.pre_order_products WHERE request_id=$1 ORDER BY id FOR UPDATE', [p.request_id])).rows : [p];
        for (const x of items) {
            if ((await c.query("SELECT 1 FROM public.pre_order_events WHERE product_id=$1 AND action='request_deleted'", [x.id])).rowCount)
                continue;
            const protectedProduct = !['artwork', 'internal_review', 'customer_review'].includes(x.stage) || Boolean((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1', [x.id])).rowCount);
            if (protectedProduct && req.user.role !== 'admin')
                throw Error('Approved or sampled products require administrator removal.');
            if (protectedProduct && req.query.confirm !== 'true') {
                await c.query('ROLLBACK');
                return res.status(409).json({ code: 'CONFIRM_APPROVED_DELETE', message: 'Approved or sampled products require additional confirmation.' });
            }
            await c.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,$2,$3,$4,$5)', [x.id, x.revision, 'request_deleted', protectedProduct ? 'Approved or sampled product removal confirmed by administrator; records retained' : 'Removed from active requests; records retained', req.user.username]);
        }
        await c.query('COMMIT');
        res.json({ success: true });
    }
    catch (e) {
        await c.query('ROLLBACK');
        res.status(409).json({ message: e instanceof Error ? e.message : 'Delete failed' });
    }
    finally {
        c.release();
    }
});
exports.default = router;
