"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const db_1 = require("./db");
const router = (0, express_1.Router)(); // mounted after authentication in preOrderWorkflow
const storage = node_path_1.default.resolve(process.env.PRE_ORDER_STORAGE_DIR || './storage/pre-order');
(0, node_fs_1.mkdirSync)(storage, { recursive: true });
const upload = (0, multer_1.default)({ storage: multer_1.default.diskStorage({ destination: storage, filename: (_r, _f, cb) => cb(null, (0, node_crypto_1.randomUUID)()) }), limits: { fileSize: 100 * 1024 * 1024, files: 1, fields: 2, fieldSize: 128, parts: 3 } });
const keys = ['customer_requirements', 'dimensions', 'text_spelling', 'logo_colours', 'finishing_positions', 'source_preview_match'];
const allowed = { customer_reference: ['.pdf', '.png', '.jpg', '.jpeg', '.cdr', '.ai'], artwork_source: ['.cdr', '.ai'], artwork_preview: ['.pdf'], approval_evidence: ['.pdf', '.png', '.jpg', '.jpeg'] };
const access = (p, u) => u.role === 'admin' || String(u.employeeId || '') === p.designer_id || String(u.employeeId || '') === p.reviewer_id;
const designer = (p, u) => p.stage === 'artwork' && String(u.employeeId || '') === p.designer_id;
const reviewer = (p, u) => p.stage === 'internal_review' && String(u.employeeId || '') === p.reviewer_id && p.designer_id !== p.reviewer_id;
const validId = (id) => typeof id === 'string' && /^\d{1,18}$/.test(id);
router.get('/:id/studio', async (req, res) => {
    if (!validId(req.params.id)) {
        res.sendStatus(400);
        return;
    }
    const p = (await db_1.pool.query('SELECT * FROM public.pre_order_products WHERE id=$1', [req.params.id])).rows[0];
    if (!p || !access(p, req.user)) {
        res.sendStatus(404);
        return;
    }
    const [files, checks, reviews] = await Promise.all([
        db_1.pool.query('SELECT id,revision,file_type,original_name,file_size,uploaded_by,created_at FROM public.pre_order_files WHERE product_id=$1 ORDER BY id DESC', [p.id]),
        db_1.pool.query('SELECT * FROM public.pre_order_artwork_checks WHERE product_id=$1 ORDER BY revision DESC', [p.id]),
        db_1.pool.query('SELECT * FROM public.pre_order_review_checks WHERE product_id=$1 ORDER BY revision DESC', [p.id])
    ]);
    res.json({ files: files.rows, checks: checks.rows, reviews: reviews.rows });
});
router.post('/:id/files', async (req, res, next) => {
    if (!validId(req.params.id)) {
        res.sendStatus(400);
        return;
    }
    const p = (await db_1.pool.query('SELECT * FROM public.pre_order_products WHERE id=$1', [req.params.id])).rows[0];
    if (!p || !(designer(p, req.user) || (req.user.role === 'admin' && ['artwork', 'customer_review'].includes(p.stage)))) {
        res.sendStatus(403);
        return;
    }
    next();
}, (req, res, next) => upload.single('file')(req, res, e => { if (e) {
    res.status(400).json({ message: 'Upload rejected: check file size and format' });
    return;
} next(); }), async (req, res) => {
    const f = req.file;
    if (!f) {
        res.status(400).json({ message: 'File required' });
        return;
    }
    let c;
    let committed = false;
    try {
        c = await db_1.pool.connect();
        await c.query('BEGIN');
        const p = (await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
        const u = req.user, type = String(req.body.file_type || '');
        if (!p || Number(req.body.revision) !== p.revision)
            throw Error('Revision changed');
        const permitted = (designer(p, u) && ['artwork_source', 'artwork_preview'].includes(type)) || (u.role === 'admin' && p.stage === 'artwork' && type === 'customer_reference') || (u.role === 'admin' && p.stage === 'customer_review' && type === 'approval_evidence');
        if (!permitted || !allowed[type]?.includes(node_path_1.default.extname(f.originalname).toLowerCase()) || !f.size)
            throw Error('File type or action not permitted');
        await c.query('INSERT INTO public.pre_order_files(product_id,revision,file_type,original_name,stored_name,mime_type,file_size,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [p.id, p.revision, type, node_path_1.default.basename(f.originalname), f.filename, 'application/octet-stream', f.size, u.username]);
        if (type !== 'approval_evidence')
            await c.query('UPDATE public.pre_order_artwork_checks SET customer_requirements=false,dimensions=false,text_spelling=false,logo_colours=false,finishing_positions=false,source_preview_match=false,updated_at=now() WHERE product_id=$1 AND revision=$2', [p.id, p.revision]);
        await c.query('COMMIT');
        committed = true;
        res.status(201).json({ success: true });
    }
    catch (e) {
        if (c)
            await c.query('ROLLBACK');
        res.status(400).json({ message: e instanceof Error ? e.message : 'Upload failed' });
    }
    finally {
        c?.release();
        if (!committed)
            await (0, promises_1.unlink)(f.path).catch(() => { });
    }
});
router.get('/:id/files/:fileId', async (req, res) => {
    if (!validId(req.params.id) || !validId(req.params.fileId)) {
        res.sendStatus(400);
        return;
    }
    const p = (await db_1.pool.query('SELECT * FROM public.pre_order_products WHERE id=$1', [req.params.id])).rows[0];
    if (!p || !access(p, req.user)) {
        res.sendStatus(404);
        return;
    }
    const f = (await db_1.pool.query('SELECT * FROM public.pre_order_files WHERE id=$1 AND product_id=$2', [req.params.fileId, p.id])).rows[0];
    if (!f || !/^[a-f0-9-]{36}$/.test(f.stored_name)) {
        res.sendStatus(404);
        return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.type('application/octet-stream');
    res.download(node_path_1.default.join(storage, f.stored_name), f.original_name);
});
router.post('/:id/checks', async (req, res) => {
    if (!validId(req.params.id)) {
        res.sendStatus(400);
        return;
    }
    const c = await db_1.pool.connect();
    try {
        await c.query('BEGIN');
        const p = (await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
        const u = req.user;
        if (!p || Number(req.body.revision) !== p.revision)
            throw Error('Revision changed');
        const table = designer(p, u) ? 'pre_order_artwork_checks' : reviewer(p, u) ? 'pre_order_review_checks' : null;
        if (!table || !keys.every(k => typeof req.body.checks?.[k] === 'boolean'))
            throw Error('Invalid checklist or permission');
        await c.query(`INSERT INTO public.${table}(product_id,revision,${keys.join(',')},checked_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(product_id,revision) DO UPDATE SET ${keys.map(k => `${k}=EXCLUDED.${k}`).join(',')},checked_by=EXCLUDED.checked_by,updated_at=now()`, [p.id, p.revision, ...keys.map(k => req.body.checks[k]), u.username]);
        await c.query('COMMIT');
        res.json({ success: true });
    }
    catch (e) {
        await c.query('ROLLBACK');
        res.status(400).json({ message: e instanceof Error ? e.message : 'Checklist failed' });
    }
    finally {
        c.release();
    }
});
exports.default = router;
