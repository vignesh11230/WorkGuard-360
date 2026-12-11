"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
const db_1 = require("./db");
const authMiddleware_1 = require("./authMiddleware");
const router = (0, express_1.Router)();
router.use(authMiddleware_1.authenticateToken);
router.use((0, authMiddleware_1.requireRole)('admin', 'employee'));
router.get('/', async (req, res) => {
    try {
        const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 200) : '';
        const status = typeof req.query.status === 'string' ? req.query.status : 'all';
        if (!['all', 'ready_for_po', 'archived'].includes(status)) {
            res.status(400).json({ message: 'Invalid master status' });
            return;
        }
        const result = await db_1.pool.query(`
      SELECT * FROM public.pre_order_master_library
      WHERE ($1 = '' OR customer ILIKE '%' || $1 || '%'
        OR product ILIKE '%' || $1 || '%'
        OR request_number ILIKE '%' || $1 || '%')
      AND ($2 = 'all' OR master_status = $2) AND NOT EXISTS (SELECT 1 FROM public.pre_order_library_removals z WHERE z.kind='sample' AND z.record_id=master_id)
      ORDER BY filed_at DESC, master_id DESC
    `, [search, status]);
        res.json(result.rows);
    }
    catch (error) {
        console.error('Master Library error:', error);
        res.status(500).json({ message: 'Unable to load Master Library' });
    }
});
router.get('/orders', async (req, res) => {
    try {
        const [legacy, direct] = await Promise.all([
            db_1.pool.query(`SELECT m.*, 'sample:'||m.master_id AS library_key, true AS sample_required FROM public.pre_order_master_library m`),
            db_1.pool.query(`SELECT a.id::text AS master_id, 'artwork:'||a.id AS library_key, a.product_id, p.request_id, 'REQ-'||extract(year from r.created_at)::int||'-'||lpad(r.id::text,greatest(4,length(r.id::text)),'0') AS request_number, r.customer,p.product,p.method AS print_method,a.artwork_revision,a.sample_required,a.filed_at, CASE WHEN p.stage='artwork_approved' AND p.revision=a.artwork_revision AND NOT EXISTS(SELECT 1 FROM public.pre_order_events e WHERE e.product_id=p.id AND e.action='request_deleted') THEN 'ready_for_po' ELSE 'archived' END AS master_status FROM public.pre_order_approved_records a JOIN public.pre_order_products p ON p.id=a.product_id JOIN public.pre_order_requests r ON r.id=p.request_id WHERE NOT a.sample_required`)
        ]);
        const removed = await db_1.pool.query('SELECT kind,record_id FROM public.pre_order_library_removals');
        const hidden = new Set(removed.rows.map(x => `${x.kind}:${x.record_id}`));
        const links = await db_1.pool.query('SELECT master_id,approved_record_id FROM public.pre_order_production_links');
        const linked = new Set(links.rows.map(x => x.approved_record_id != null ? `artwork:${x.approved_record_id}` : `sample:${x.master_id}`));
        res.json([...legacy.rows, ...direct.rows].filter(x => !hidden.has(x.library_key)).map(x => ({ ...x, can_delete: req.user.role === 'admin' && x.master_status === 'archived' && !linked.has(x.library_key), production_linked: linked.has(x.library_key) })));
    }
    catch (e) {
        console.error(e);
        res.status(500).json({ message: 'Unable to load Order Library' });
    }
});
router.delete('/orders/:kind/:id', (0, authMiddleware_1.requireRole)('admin'), async (req, res) => {
    const kind = String(req.params.kind ?? "");
    const id = String(req.params.id ?? "");
    if (!['artwork', 'sample'].includes(kind) || !/^[1-9]\d{0,17}$/.test(id)) {
        res.status(400).json({ message: 'Invalid record' });
        return;
    }
    const c = await db_1.pool.connect();
    try {
        await c.query('BEGIN');
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [(kind === 'artwork' ? 'pre-order-artwork:' : 'pre-order-master:') + id]);
        const record = await c.query(kind === 'artwork' ? `SELECT * FROM (SELECT a.id::text AS master_id, 'artwork:'||a.id AS library_key, a.product_id, p.request_id, 'REQ-'||extract(year from r.created_at)::int||'-'||lpad(r.id::text,greatest(4,length(r.id::text)),'0') AS request_number, r.customer,p.product,p.method AS print_method,a.artwork_revision,a.sample_required,a.filed_at, CASE WHEN p.stage='artwork_approved' AND p.revision=a.artwork_revision AND NOT EXISTS(SELECT 1 FROM public.pre_order_events e WHERE e.product_id=p.id AND e.action='request_deleted') THEN 'ready_for_po' ELSE 'archived' END AS master_status FROM public.pre_order_approved_records a JOIN public.pre_order_products p ON p.id=a.product_id JOIN public.pre_order_requests r ON r.id=p.request_id WHERE NOT a.sample_required) q WHERE master_id=$1::text` : `SELECT * FROM public.pre_order_master_library WHERE master_id=$1`, [id]);
        if (!record.rows.length || record.rows[0].master_status !== 'archived') {
            await c.query('ROLLBACK');
            res.status(409).json({ message: 'Only archived records can be removed' });
            return;
        }
        const links = await c.query(kind === 'artwork' ? 'SELECT 1 FROM public.pre_order_production_links WHERE approved_record_id=$1' : 'SELECT 1 FROM public.pre_order_production_links WHERE master_id=$1 OR approved_record_id IN (SELECT id FROM public.pre_order_approved_records WHERE sample_id=$1)', [id]);
        if (links.rowCount) {
            await c.query('ROLLBACK');
            res.status(409).json({ message: 'Record is linked to production and cannot be removed' });
            return;
        }
        await c.query('INSERT INTO public.pre_order_library_removals(kind,record_id,removed_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [kind, id, req.user.userId]);
        await c.query('COMMIT');
        res.json({ message: 'Archived record removed' });
    }
    catch (e) {
        await c.query('ROLLBACK');
        console.error(e);
        res.status(500).json({ message: 'Unable to remove archived record' });
    }
    finally {
        c.release();
    }
});
const storage = node_path_1.default.resolve(process.env.PRE_ORDER_STORAGE_DIR || './storage/pre-order');
async function documents(kind, id) {
    if ((await db_1.pool.query("SELECT 1 FROM public.pre_order_library_removals WHERE kind=$1 AND record_id=$2", [kind, id])).rowCount)
        return [];
    if (kind === 'artwork')
        return (await db_1.pool.query(`SELECT f.id,f.file_type,f.original_name,f.stored_name FROM public.pre_order_approved_files af JOIN public.pre_order_files f ON f.id=af.file_id JOIN public.pre_order_approved_records a ON a.id=af.approved_record_id WHERE a.id=$1 AND NOT a.sample_required`, [id])).rows;
    if (kind === 'sample')
        return (await db_1.pool.query(`SELECT f.id,f.file_type,f.original_name,f.stored_name FROM public.pre_order_master_library m JOIN public.pre_order_products p ON p.id=m.product_id JOIN public.pre_order_products owner ON owner.request_id=p.request_id JOIN public.pre_order_files f ON f.product_id=owner.id WHERE m.master_id=$1 AND (f.file_type='customer_reference' OR (f.product_id=p.id AND f.revision=m.artwork_revision AND f.file_type IN ('artwork_source','artwork_preview','approval_evidence')))`, [id])).rows;
    return [];
}
router.get('/orders/:kind/:id/files', async (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.id) || !['artwork', 'sample'].includes(req.params.kind)) {
        res.sendStatus(400);
        return;
    }
    try {
        res.json((await documents(req.params.kind, req.params.id)).map(({ id, file_type, original_name }) => ({ id, file_type, original_name })));
    }
    catch (e) {
        console.error(e);
        res.sendStatus(500);
    }
});
router.get('/orders/:kind/:id/files/:fid', async (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.id) || !/^\d{1,18}$/.test(req.params.fid) || !['artwork', 'sample'].includes(req.params.kind)) {
        res.sendStatus(400);
        return;
    }
    try {
        const f = (await documents(req.params.kind, req.params.id)).find(x => String(x.id) === req.params.fid);
        if (!f || !/^[a-f0-9-]{36}$/.test(f.stored_name)) {
            res.sendStatus(404);
            return;
        }
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.type('application/octet-stream');
        res.download(node_path_1.default.join(storage, f.stored_name), f.original_name);
    }
    catch (e) {
        console.error(e);
        res.sendStatus(500);
    }
});
router.get('/:id', async (req, res) => {
    try {
        const id = req.params.id;
        if (!/^\d+$/.test(id)) {
            res.status(400).json({ message: 'Invalid master ID' });
            return;
        }
        const result = await db_1.pool.query(`
      SELECT * FROM public.pre_order_master_library WHERE master_id = $1 AND NOT EXISTS (SELECT 1 FROM public.pre_order_library_removals z WHERE z.kind='sample' AND z.record_id=master_id)
    `, [id]);
        if (!result.rows.length) {
            res.status(404).json({ message: 'Master record not found' });
            return;
        }
        res.json(result.rows[0]);
    }
    catch (error) {
        console.error('Master detail error:', error);
        res.status(500).json({ message: 'Unable to load master record' });
    }
});
exports.default = router;
