import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { pool } from './db';
import { artworkPreview } from './artworkPreview';

const router = Router(); // mounted after authentication in preOrderWorkflow
const storage = path.resolve(process.env.PRE_ORDER_STORAGE_DIR || './storage/pre-order');
mkdirSync(storage, { recursive: true });
const upload = multer({ storage: multer.diskStorage({destination: storage, filename: (_r,_f,cb)=>cb(null,randomUUID())}), limits:{fileSize:100*1024*1024,files:1,fields:2,fieldSize:128,parts:3} });
const keys = ['customer_requirements','dimensions','text_spelling','logo_colours','finishing_positions','source_preview_match'] as const;
const allowedTypes = new Set(['customer_reference','artwork_source','artwork_preview','approval_evidence']);
const blockedExtensions = new Set(['.exe','.msi','.bat','.cmd','.com','.scr','.ps1','.vbs','.js','.jse','.wsf','.hta','.dll','.jar','.lnk','.reg','.sh','.apk','.cpl']);
const isAllowedFile = (name:string) => !blockedExtensions.has(path.extname(name).toLowerCase());
export const referenceUpload = multer({storage:multer.diskStorage({destination:storage,filename:(_r,_f,cb)=>cb(null,randomUUID())}),limits:{fileSize:100*1024*1024,files:10,fields:1,fieldSize:1024*1024,parts:11},fileFilter:(_r,file,cb)=>{if(!isAllowedFile(file.originalname))return cb(new Error('Executable file types are not permitted'));cb(null,true);}}).array('references',10);
const referenceAccess=(p:any,u:any)=>u.role==='admin'||String(u.employeeId||'')===String(p.stage==='artwork_approved'?(p.responsible_employee_id||p.designer_id):p.designer_id)||(p.stage==='internal_review'&&String(u.employeeId||'')===String(p.reviewer_id));

// Match the request-list policy: reviewers cannot read an unsubmitted revision.
const access = (p:any,u:any)=>u.role==='admin'
 || String(u.employeeId||'')===String(p.stage==='artwork_approved'?(p.responsible_employee_id||p.designer_id):p.designer_id)
 || (String(u.employeeId||'')===String(p.reviewer_id)
     && p.stage==='internal_review');
const designer = (p:any,u:any)=>u.role!=='admin'&&p.stage==='artwork'&&String(u.employeeId||'')===String(p.designer_id);
const reviewer = (p:any,u:any)=>u.role!=='admin'&&p.stage==='internal_review'&&String(u.employeeId||'')===String(p.reviewer_id)&&p.designer_id!==p.reviewer_id;
const customerApproval = (p:any,u:any)=>u.role!=='admin'&&p.stage==='customer_review'&&String(u.employeeId||'')===String(p.designer_id);
const validId=(id:unknown)=>typeof id==='string'&&/^\d{1,18}$/.test(id);
router.get('/:id/studio',async(req,res)=>{
 if(!validId(req.params.id)){res.sendStatus(400);return;}
 const p=(await pool.query(`SELECT * FROM public.pre_order_products p WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM public.pre_order_events z WHERE z.product_id=p.id AND z.action='request_deleted')`,[req.params.id])).rows[0];
 if(!p||!referenceAccess(p,req.user!)){res.sendStatus(404);return;}
 const full=access(p,req.user!);
 const [files,checks,reviews]=await Promise.all([
 pool.query('SELECT id,revision,file_type,original_name,file_size,uploaded_by,created_at FROM public.pre_order_files WHERE (product_id=$1 AND $3::boolean) OR (file_type=\'customer_reference\' AND product_id IN (SELECT id FROM public.pre_order_products WHERE request_id=$2)) ORDER BY id DESC',[p.id,p.request_id,full]),
 pool.query('SELECT * FROM public.pre_order_artwork_checks WHERE product_id=$1 AND $2::boolean ORDER BY revision DESC',[p.id,full]),
 pool.query('SELECT * FROM public.pre_order_review_checks WHERE product_id=$1 AND $2::boolean ORDER BY revision DESC',[p.id,full])]);
 res.json({files:files.rows,checks:checks.rows,reviews:reviews.rows});
});
router.post('/:id/files',async(req,res,next)=>{
 if(!validId(req.params.id)){res.sendStatus(400);return;}
 const p=(await pool.query(`SELECT * FROM public.pre_order_products p WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM public.pre_order_events z WHERE z.product_id=p.id AND z.action='request_deleted')`,[req.params.id])).rows[0];
 if(!p||!(designer(p,req.user!)||customerApproval(p,req.user!)||(req.user!.role==='admin'&&p.stage==='artwork'))){res.sendStatus(403);return;}
 next();
},(req,res,next)=>upload.single('file')(req,res,e=>{if(e){res.status(400).json({message:e.message||'Upload rejected',code:e.code||'UPLOAD_ERROR',field:e.field||null});return;}next();}),async(req,res)=>{
 const f=req.file; if(!f){res.status(400).json({message:'File required'});return;}
 let c;let committed=false;
 try{
 c=await pool.connect();await c.query('BEGIN');
 const p=(await c.query(`SELECT * FROM public.pre_order_products p WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM public.pre_order_events z WHERE z.product_id=p.id AND z.action='request_deleted') FOR UPDATE`,[req.params.id])).rows[0];
 const u=req.user!, type=String(req.body.file_type||'');
 if(!p||Number(req.body.revision)!==Number(p.revision))throw Error('Revision changed');
 const permitted=(designer(p,u)&&['artwork_source','artwork_preview'].includes(type))||(u.role==='admin'&&p.stage==='artwork'&&type==='customer_reference')||(customerApproval(p,u)&&type==='approval_evidence');
 if(!allowedTypes.has(type))throw Error('Invalid document category');
 if(!permitted)throw Error('Upload not permitted for category '+type+' at stage '+p.stage);
 if(type==='approval_evidence'){
 const received=await c.query("SELECT 1 FROM public.pre_order_events WHERE product_id=$1 AND revision=$2 AND action IN ('customer_review:sent','customer_review:received_approved','customer_review:received_correction')",[p.id,p.revision]);
 if(!received.rowCount)throw Error('Record sending before uploading evidence');
 }
 if(!f.size)throw Error('Selected file is empty');
 if(!isAllowedFile(f.originalname))throw Error('Executable file types are not permitted');
 await c.query('INSERT INTO public.pre_order_files(product_id,revision,file_type,original_name,stored_name,mime_type,file_size,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[p.id,p.revision,type,path.basename(f.originalname),f.filename,'application/octet-stream',f.size,u.username]);
 if(type!=='approval_evidence')await c.query('UPDATE public.pre_order_artwork_checks SET customer_requirements=false,dimensions=false,text_spelling=false,logo_colours=false,finishing_positions=false,source_preview_match=false,updated_at=now() WHERE product_id=$1 AND revision=$2',[p.id,p.revision]);
 await c.query('COMMIT');committed=true;res.status(201).json({success:true});
 }catch(e){if(c)await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Upload failed'});}finally{c?.release();if(!committed)await unlink(f.path).catch(()=>{});}
});
router.get('/:id/files/:fileId/preview',async(req,res)=>{
 try {
  if(!validId(req.params.id)||!validId(req.params.fileId)){res.sendStatus(400);return;}
  const p=(await pool.query(`SELECT * FROM public.pre_order_products p WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM public.pre_order_events z WHERE z.product_id=p.id AND z.action='request_deleted')`,[req.params.id])).rows[0];
  if(!p||!referenceAccess(p,req.user!)){res.sendStatus(404);return;}
  const f=(await pool.query(`SELECT * FROM public.pre_order_files WHERE id=$1 AND ((product_id=$2 AND $4::boolean) OR (file_type='customer_reference' AND product_id IN (SELECT id FROM public.pre_order_products WHERE request_id=$3)))`,[req.params.fileId,p.id,p.request_id,access(p,req.user!)])).rows[0];
  if(!f){res.sendStatus(404);return;}
  const preview=await artworkPreview(storage,f.stored_name,f.original_name);
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','private, no-store');
  res.type('image/png').sendFile(preview);
 } catch(e){res.status(422).json({message:e instanceof Error?e.message:'Preview unavailable'});}
});
router.get('/:id/files/:fileId',async(req,res)=>{
 if(!validId(req.params.id)||!validId(req.params.fileId)){res.sendStatus(400);return;}
 const p=(await pool.query(`SELECT * FROM public.pre_order_products p WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM public.pre_order_events z WHERE z.product_id=p.id AND z.action='request_deleted')`,[req.params.id])).rows[0];
 if(!p||!referenceAccess(p,req.user!)){res.sendStatus(404);return;}
 const f=(await pool.query(`SELECT * FROM public.pre_order_files WHERE id=$1 AND ((product_id=$2 AND $4::boolean) OR (file_type='customer_reference' AND product_id IN (SELECT id FROM public.pre_order_products WHERE request_id=$3)))`,[req.params.fileId,p.id,p.request_id,access(p,req.user!)])).rows[0];
 if(!f||! /^[a-f0-9-]{36}$/.test(f.stored_name)){res.sendStatus(404);return;}
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','private, no-store');res.type('application/octet-stream');res.download(path.join(storage,f.stored_name),f.original_name);
});
router.post('/:id/checks',async(req,res)=>{
 if(!validId(req.params.id)){res.sendStatus(400);return;}
 const c=await pool.connect();try{await c.query('BEGIN');
 const p=(await c.query(`SELECT * FROM public.pre_order_products p WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM public.pre_order_events z WHERE z.product_id=p.id AND z.action='request_deleted') FOR UPDATE`,[req.params.id])).rows[0];
 const u=req.user!;if(!p||Number(req.body.revision)!==Number(p.revision))throw Error('Revision changed');
 const table=designer(p,u)?'pre_order_artwork_checks':reviewer(p,u)?'pre_order_review_checks':null;
 if(!table||!keys.every(k=>typeof req.body.checks?.[k]==='boolean'))throw Error('Invalid checklist or permission');
 await c.query(`INSERT INTO public.${table}(product_id,revision,${keys.join(',')},checked_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(product_id,revision) DO UPDATE SET ${keys.map(k=>`${k}=EXCLUDED.${k}`).join(',')},checked_by=EXCLUDED.checked_by,updated_at=now()`,[p.id,p.revision,...keys.map(k=>req.body.checks[k]),u.username]);
 await c.query('COMMIT');res.json({success:true});
 }catch(e){await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Checklist failed'});}finally{c.release();}
});
router.delete('/:id/files/:fileId',async(req,res)=>{
 if(!validId(req.params.id)||!validId(req.params.fileId)){res.sendStatus(400);return;}
 const c=await pool.connect();try{await c.query('BEGIN');
 const p=(await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
 if(!p||(await c.query("SELECT 1 FROM public.pre_order_events WHERE product_id=$1 AND action='request_deleted'",[p.id])).rowCount)throw Error('Product unavailable');
 const f=(await c.query('SELECT * FROM public.pre_order_files WHERE id=$1 AND product_id=$2 FOR UPDATE',[req.params.fileId,p.id])).rows[0];
 const u=req.user!;if(f?.file_type==='customer_reference')throw Error('Shared customer references are retained for the entire request');if(!f||Number(f.revision)!==Number(p.revision)||!((designer(p,u)&&['artwork_source','artwork_preview'].includes(f.file_type))||(u.role==='admin'&&p.stage==='artwork'&&f.file_type==='customer_reference')||(customerApproval(p,u)&&f.file_type==='approval_evidence')))throw Error('File is protected');
 await c.query('DELETE FROM public.pre_order_files WHERE id=$1',[f.id]);
 if(f.file_type!=='approval_evidence')await c.query(`UPDATE public.pre_order_artwork_checks SET ${keys.map(k=>k+'=false').join(',')},updated_at=now() WHERE product_id=$1 AND revision=$2`,[p.id,p.revision]);
 await c.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,$2,$3,$4,$5)',[p.id,p.revision,'file_deleted',f.original_name,u.username]);
 await c.query('COMMIT');res.json({success:true});
 }catch(e){await c.query('ROLLBACK');res.status(409).json({message:e instanceof Error?e.message:'Delete failed'});}finally{c.release();}
});
export default router;



