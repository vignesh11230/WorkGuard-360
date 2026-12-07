"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const preOrderFiles_1 = __importDefault(require("./preOrderFiles"));
const router = (0, express_1.Router)();
router.use(authMiddleware_1.authenticateToken);
router.use(preOrderFiles_1.default);
const clean = (v) => typeof v === 'string' ? v.trim().slice(0, 4000) : '';
router.get('/employees', (0, authMiddleware_1.requireRole)('admin'), async (_req, res) => {
    const result = await db_1.pool.query("SELECT id, first_name, last_name FROM public.employees WHERE employment_status='active' ORDER BY first_name");
    res.json(result.rows);
});
router.get('/', async (req, res) => {
    const result = await db_1.pool.query(`SELECT p.*, r.customer,r.reference,r.instructions,r.created_at, 'REQ-' || extract(year from r.created_at)::int || '-' || lpad(r.id::text, greatest(4,length(r.id::text)), '0') AS request_number,
 (SELECT coalesce(json_agg(e ORDER BY e.id DESC),'[]'::json) FROM public.pre_order_events e WHERE e.product_id=p.id) AS events
 FROM public.pre_order_products p JOIN public.pre_order_requests r ON r.id=p.request_id WHERE $1::boolean OR p.designer_id=$2 OR p.reviewer_id=$2 ORDER BY p.updated_at DESC`, [req.user.role === 'admin', req.user.employeeId]);
    res.json(result.rows);
});
router.post('/', (0, authMiddleware_1.requireRole)('admin'), async (req, res) => {
    const { customer, reference, instructions, products } = req.body;
    if (!clean(customer) || !Array.isArray(products) || !products.length || products.length > 50) {
        res.status(400).json({ message: 'Customer and 1–50 products required' });
        return;
    }
    const client = await db_1.pool.connect();
    try {
        await client.query('BEGIN');
        const r = await client.query('INSERT INTO public.pre_order_requests(customer,reference,instructions,created_by) VALUES($1,$2,$3,$4) RETURNING id', [clean(customer), clean(reference), clean(instructions), req.user.userId]);
        for (const p of products) {
            const d = clean(p.designer_id), v = clean(p.reviewer_id);
            if (!clean(p.product) || !['OP', 'DP', 'WL'].includes(p.method) || !d || !v || d === v)
                throw new Error('Product, method and two different employees required');
            const eligible = await client.query("SELECT id FROM public.employees WHERE id::text=ANY($1::text[]) AND employment_status='active'", [[d, v]]);
            if (eligible.rowCount !== 2)
                throw new Error('Select active employees');
            const item = await client.query('INSERT INTO public.pre_order_products(request_id,product,method,designer_id,reviewer_id) VALUES($1,$2,$3,$4,$5) RETURNING id', [r.rows[0].id, clean(p.product), p.method, d, v]);
            await client.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,1,$2,$3,$4)', [item.rows[0].id, 'created', clean(instructions), req.user.username]);
        }
        await client.query('COMMIT');
        res.status(201).json({ id: r.rows[0].id });
    }
    catch (e) {
        await client.query('ROLLBACK');
        res.status(400).json({ message: e instanceof Error ? e.message : 'Unable to create request' });
    }
    finally {
        client.release();
    }
});
router.post('/:id/action', async (req, res) => {
    const action = clean(req.body.action), note = clean(req.body.note), user = req.user;
    if (!/^\d+$/.test(req.params.id) || !note) {
        res.status(400).json({ message: 'Valid product and evidence or correction note required' });
        return;
    }
    const c = await db_1.pool.connect();
    try {
        await c.query('BEGIN');
        const r = await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE', [req.params.id]);
        const p = r.rows[0];
        if (!p)
            throw new Error('Product not found');
        if (Number(req.body.revision) !== p.revision || req.body.stage !== p.stage)
            throw new Error('Request changed. Refresh and try again.');
        let next = '', rev = p.revision;
        if (p.stage === 'artwork' && action === 'submit' && String(user.employeeId || '') === p.designer_id)
            next = 'internal_review';
        if (p.stage === 'internal_review' && String(user.employeeId || '') === p.reviewer_id && String(user.employeeId || '') !== p.designer_id) {
            if (action === 'approve')
                next = 'customer_review';
            if (action === 'correct') {
                next = 'artwork';
                rev++;
            }
        }
        if (p.stage === 'customer_review' && user.role === 'admin') {
            if (action === 'approve')
                next = 'artwork_approved';
            if (action === 'correct') {
                next = 'artwork';
                rev++;
            }
        }
        if (!next)
            throw new Error('Action not permitted for this stage or employee');
        if (action === 'submit' || (action === 'approve' && p.stage === 'internal_review')) {
            const table = action === 'submit' ? 'pre_order_artwork_checks' : 'pre_order_review_checks';
            const check = await c.query(`SELECT 1 FROM public.${table} WHERE product_id=$1 AND revision=$2 AND customer_requirements AND dimensions AND text_spelling AND logo_colours AND finishing_positions AND source_preview_match`, [p.id, p.revision]);
            if (!check.rowCount)
                throw Error('Complete and save all six verification checks');
            const files = await c.query("SELECT count(DISTINCT file_type)::int AS n FROM public.pre_order_files WHERE product_id=$1 AND revision=$2 AND file_type IN ('artwork_source','artwork_preview')", [p.id, p.revision]);
            if (files.rows[0].n !== 2)
                throw Error('Upload source artwork and PDF preview for this revision');
        }
        if (action === 'approve' && p.stage === 'customer_review') {
            const evidence = await c.query("SELECT 1 FROM public.pre_order_files WHERE product_id=$1 AND revision=$2 AND file_type='approval_evidence'", [p.id, p.revision]);
            if (!evidence.rowCount)
                throw Error('Upload customer approval evidence');
        }
        await c.query('UPDATE public.pre_order_products SET stage=$1,revision=$2,updated_at=now() WHERE id=$3', [next, rev, p.id]);
        await c.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,$2,$3,$4,$5)', [p.id, p.revision, `${p.stage}:${action}`, note, user.username]);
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
exports.default = router;
