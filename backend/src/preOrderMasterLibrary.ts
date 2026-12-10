





import path from 'node:path';
import { Router } from 'express';
import { pool } from './db';
import { authenticateToken, requireRole } from './authMiddleware';

const router = Router();
router.use(authenticateToken);
router.use(requireRole('admin', 'employee'));

router.get('/', async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 200) : '';
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    if (!['all', 'ready_for_po', 'archived'].includes(status)) {
      res.status(400).json({ message: 'Invalid master status' });
      return;
    }
    const result = await pool.query(`
      SELECT * FROM public.pre_order_master_library
      WHERE ($1 = '' OR customer ILIKE '%' || $1 || '%'
        OR product ILIKE '%' || $1 || '%'
        OR request_number ILIKE '%' || $1 || '%')
      AND ($2 = 'all' OR master_status = $2)
      ORDER BY filed_at DESC, master_id DESC
    `, [search, status]);
    res.json(result.rows);
  } catch (error) {
    console.error('Master Library error:', error);
    res.status(500).json({ message: 'Unable to load Master Library' });
  }
});

router.get('/orders', async (_req,res) => {
  try {
    const [legacy,direct]=await Promise.all([
      pool.query(`SELECT m.*, 'sample:'||m.master_id AS library_key, true AS sample_required FROM public.pre_order_master_library m`),
      pool.query(`SELECT a.id::text AS master_id, 'artwork:'||a.id AS library_key, a.product_id, p.request_id, 'REQ-'||extract(year from r.created_at)::int||'-'||lpad(r.id::text,greatest(4,length(r.id::text)),'0') AS request_number, r.customer,p.product,p.method AS print_method,a.artwork_revision,a.sample_required,a.filed_at, CASE WHEN p.stage='artwork_approved' AND p.revision=a.artwork_revision AND NOT EXISTS(SELECT 1 FROM public.pre_order_events e WHERE e.product_id=p.id AND e.action='request_deleted') THEN 'ready_for_po' ELSE 'archived' END AS master_status FROM public.pre_order_approved_records a JOIN public.pre_order_products p ON p.id=a.product_id JOIN public.pre_order_requests r ON r.id=p.request_id WHERE NOT a.sample_required`)
    ]);
    res.json([...legacy.rows,...direct.rows]);
  } catch(e){console.error(e);res.status(500).json({message:'Unable to load Order Library'});}
});
const storage=path.resolve(process.env.PRE_ORDER_STORAGE_DIR || './storage/pre-order');
async function documents(kind:string,id:string){
  if(kind==='artwork') return (await pool.query(`SELECT f.id,f.file_type,f.original_name,f.stored_name FROM public.pre_order_approved_files af JOIN public.pre_order_files f ON f.id=af.file_id JOIN public.pre_order_approved_records a ON a.id=af.approved_record_id WHERE a.id=$1 AND NOT a.sample_required`,[id])).rows;
  if(kind==='sample') return (await pool.query(`SELECT f.id,f.file_type,f.original_name,f.stored_name FROM public.pre_order_master_library m JOIN public.pre_order_products p ON p.id=m.product_id JOIN public.pre_order_products owner ON owner.request_id=p.request_id JOIN public.pre_order_files f ON f.product_id=owner.id WHERE m.master_id=$1 AND (f.file_type='customer_reference' OR (f.product_id=p.id AND f.revision=m.artwork_revision AND f.file_type IN ('artwork_source','artwork_preview','approval_evidence')))`,[id])).rows;
  return [];
}
router.get('/orders/:kind/:id/files',async(req,res)=>{
  if(!/^\d{1,18}$/.test(req.params.id)||!['artwork','sample'].includes(req.params.kind)){res.sendStatus(400);return;}
  try{res.json((await documents(req.params.kind,req.params.id)).map(({id,file_type,original_name})=>({id,file_type,original_name})));}catch(e){console.error(e);res.sendStatus(500);}
});
router.get('/orders/:kind/:id/files/:fid',async(req,res)=>{
  if(!/^\d{1,18}$/.test(req.params.id)||!/^\d{1,18}$/.test(req.params.fid)||!['artwork','sample'].includes(req.params.kind)){res.sendStatus(400);return;}
  try{const f=(await documents(req.params.kind,req.params.id)).find(x=>String(x.id)===req.params.fid);if(!f||! /^[a-f0-9-]{36}$/.test(f.stored_name)){res.sendStatus(404);return;}res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.type('application/octet-stream');res.download(path.join(storage,f.stored_name),f.original_name);}catch(e){console.error(e);res.sendStatus(500);}
});
router.get('/:id', async (req, res) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      res.status(400).json({ message: 'Invalid master ID' });
      return;
    }
    const result = await pool.query(`
      SELECT * FROM public.pre_order_master_library WHERE master_id = $1
    `, [id]);
    if (!result.rows.length) {
      res.status(404).json({ message: 'Master record not found' });
      return;
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Master detail error:', error);
    res.status(500).json({ message: 'Unable to load master record' });
  }
});
export default router;



