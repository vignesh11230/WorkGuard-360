


import { Router } from 'express';
import { pool } from './db';
import multer from 'multer';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
const router = Router(); // mount after authenticateToken
const storage = path.resolve(process.env.PRE_ORDER_STORAGE_DIR || './storage/pre-order', 'samples');
mkdirSync(storage,{recursive:true});
const upload=multer({storage:multer.diskStorage({destination:storage,filename:(_r,_f,cb)=>cb(null,randomUUID())}),limits:{fileSize:20*1024*1024,files:1,fields:1,parts:2}});
const keys=['artwork_match','dimensions','material_gsm','print_quality','finishing_quality','quantity_verified'] as const;
const text=(v:unknown)=>typeof v==='string'?v.trim().slice(0,4000):'';
const id=(v:unknown)=>typeof v==='string'&&/^\d{1,18}$/.test(v);
const qty=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=1000000;
const admin=(u:any)=>u.role==='admin';
const emp=(u:any)=>String(u.employeeId||'');
const access=(s:any,u:any)=>admin(u)||[s.assigned_employee_id,s.quality_employee_id].includes(emp(u));
const fail=(message:string):never=>{throw new Error(message);};
router.get('/sample-eligible-products',async(req,res)=>{try{const r=await pool.query(`SELECT p.id::text AS id,p.product,p.stage,r.customer FROM public.pre_order_products p JOIN public.pre_order_requests r ON r.id=p.request_id LEFT JOIN LATERAL (SELECT s.* FROM public.pre_order_samples s WHERE s.product_id=p.id ORDER BY s.sample_revision DESC LIMIT 1) s ON true WHERE p.stage='artwork_approved' AND NOT (p.sample_required IS FALSE AND p.sample_decision_revision IS NOT DISTINCT FROM p.revision) AND NOT EXISTS (SELECT 1 FROM public.pre_order_events e WHERE e.product_id=p.id AND e.action='request_deleted') AND (s.id IS NULL OR s.status IN ('needs_correction','artwork_correction') OR EXISTS (SELECT 1 FROM public.pre_order_sample_events e WHERE e.sample_id=s.id AND e.action='sample_deleted')) ORDER BY r.customer,p.product`);res.json(r.rows);}catch(e){console.error(e);res.status(500).json({message:'Unable to load eligible products'});}});
router.get('/samples',async(req,res)=>{
 const u=req.user!;
 const r=await pool.query(`SELECT s.*,p.product,p.stage AS artwork_stage,p.revision AS current_artwork_revision,r.customer FROM public.pre_order_samples s JOIN public.pre_order_products p ON p.id=s.product_id JOIN public.pre_order_requests r ON r.id=p.request_id WHERE NOT EXISTS (SELECT 1 FROM public.pre_order_sample_events e WHERE e.sample_id=s.id AND e.action='sample_deleted') AND NOT EXISTS (SELECT 1 FROM public.pre_order_samples newer WHERE newer.product_id=s.product_id AND newer.sample_revision>s.sample_revision) AND ($1::boolean OR s.assigned_employee_id=$2 OR s.quality_employee_id=$2) ORDER BY s.id DESC`,[admin(u),emp(u)]);
 res.json(r.rows);
});
router.get('/samples/:sid',async(req,res)=>{
 if(!id(req.params.sid)){res.sendStatus(400);return;}
 const s=(await pool.query('SELECT * FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];
 if(!s||!access(s,req.user!)){res.sendStatus(404);return;}
 const [checks,events,files]=await Promise.all([pool.query('SELECT * FROM public.pre_order_sample_checks WHERE sample_id=$1',[s.id]),pool.query('SELECT * FROM public.pre_order_sample_events WHERE sample_id=$1 ORDER BY id DESC',[s.id]),pool.query('SELECT id,file_type,original_name,file_size,uploaded_by,created_at FROM public.pre_order_sample_files WHERE sample_id=$1 ORDER BY id DESC',[s.id])]);
 res.json({sample:s,checks:checks.rows[0]||null,events:events.rows,files:files.rows});
});
router.post('/:id/samples',async(req,res)=>{
 if(!id(req.params.id)){res.sendStatus(403);return;}
 const b=req.body||{},a=text(b.assigned_employee_id),q=text(b.quality_employee_id),method=text(b.sample_method);
 for(const key of ['material_details','finishing_details']){if(b[key]!==undefined&&(typeof b[key]!=='string'||b[key].length>4000)){res.status(400).json({message:'Invalid or oversized '+key});return;}}
 const c=await pool.connect();try{await c.query('BEGIN');
 const p=(await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
 if(p && (await c.query("SELECT 1 FROM public.pre_order_events WHERE product_id=$1 AND action='request_deleted'",[p.id])).rowCount)fail('Request removed');
 if(!p||p.stage!=='artwork_approved')fail('Approved artwork required');
  if(p.sample_required===false && Number(p.sample_decision_revision)===Number(p.revision))fail('Digital sample not required for this revision');
 if(!qty(b.requested_quantity)||!a||!q||a===q||!['Digital printing','Offset proof','Woven label sample','External sample'].includes(method))fail('Valid method, quantity and two different employees required');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(text(b.target_date)))fail('Target date required');
 const eligible=await c.query("SELECT id FROM public.employees WHERE id::text=ANY($1::text[]) AND employment_status='active'",[[a,q]]);if(eligible.rowCount!==2)fail('Select active employees');
 const last=(await c.query('SELECT * FROM public.pre_order_samples WHERE product_id=$1 ORDER BY sample_revision DESC LIMIT 1',[p.id])).rows[0];
 if(last&&!['needs_correction','artwork_correction'].includes(last.status)&&!(await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[last.id])).rowCount)fail('An active or filed sample already exists');
 const r=await c.query(`INSERT INTO public.pre_order_samples(product_id,artwork_revision,sample_revision,sample_method,requested_quantity,assigned_employee_id,quality_employee_id,target_date,material_details,finishing_details,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,[p.id,p.revision,Number(last?.sample_revision||0)+1,method,b.requested_quantity,a,q,b.target_date,text(b.material_details),text(b.finishing_details),req.user!.username]);
 await c.query('INSERT INTO public.pre_order_sample_events(sample_id,action,note,actor) VALUES($1,$2,$3,$4)',[r.rows[0].id,'created','Sample planned',req.user!.username]);await c.query('COMMIT');res.status(201).json(r.rows[0]);
 }catch(e){await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Planning failed'});}finally{c.release();}
});
router.post('/samples/:sid/action',async(req,res)=>{
 if(!id(req.params.sid)){res.sendStatus(400);return;}
 const b=req.body||{},u=req.user!,action=text(b.action),note=text(b.note);const c=await pool.connect();
 try{await c.query('BEGIN');
 const ref=(await c.query('SELECT product_id FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];if(!ref)fail('Sample not found');
 const p=(await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[ref.product_id])).rows[0];
 const s=(await c.query('SELECT * FROM public.pre_order_samples WHERE id=$1 FOR UPDATE',[req.params.sid])).rows[0];
 if(!s||(await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[s.id])).rowCount||!access(s,u)||s.status!==b.status||p.stage!=='artwork_approved'||p.revision!==s.artwork_revision||!note)fail('Permission, current status, approved revision and note required');
 const has=async(type:string)=>!!(await c.query('SELECT 1 FROM public.pre_order_sample_files WHERE sample_id=$1 AND file_type=$2',[s.id,type])).rowCount;
 let next='';
 if(s.status==='planning'&&action==='start'&&emp(u)===s.assigned_employee_id)next='preparation';
 if(s.status==='preparation'&&action==='submit'&&emp(u)===s.assigned_employee_id){if(!qty(b.prepared_quantity)||b.prepared_quantity<s.requested_quantity||!await has('sample_photo'))fail('Prepared quantity and sample photo required');await c.query('UPDATE public.pre_order_samples SET prepared_quantity=$2 WHERE id=$1',[s.id,b.prepared_quantity]);next='quality_check';}
 if(s.status==='quality_check'&&emp(u)===s.quality_employee_id){if(action==='correct')next='needs_correction';if(action==='approve'){if(!keys.every(k=>b.checks?.[k]===true))fail('All six checks required');await c.query(`INSERT INTO public.pre_order_sample_checks(sample_id,${keys.join(',')},checked_by) VALUES($1,true,true,true,true,true,true,$2)`,[s.id,u.username]);next='ready_for_delivery';}}
 if(s.status==='ready_for_delivery'&&admin(u)&&action==='deliver'){if(!qty(b.delivered_quantity)||b.delivered_quantity>s.prepared_quantity||!text(b.delivered_to)||!/^\d{4}-\d{2}-\d{2}$/.test(text(b.delivery_date)))fail('Valid delivery details required');await c.query('UPDATE public.pre_order_samples SET delivered_quantity=$2,delivered_to=$3,delivery_date=$4 WHERE id=$1',[s.id,b.delivered_quantity,text(b.delivered_to),b.delivery_date]);next='customer_review';}
 if(s.status==='customer_review'&&admin(u)){if(action==='approve'){if(!await has('approval_evidence'))fail('Upload customer approval evidence');next='approved';}if(action==='correct')next='needs_correction';if(action==='artwork_correct'){next='artwork_correction';await c.query("UPDATE public.pre_order_products SET stage='artwork',revision=revision+1,updated_at=now() WHERE id=$1",[p.id]);await c.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,$2,$3,$4,$5)',[p.id,p.revision,'sample:artwork_correction',note,u.username]);}if(next)await c.query('UPDATE public.pre_order_samples SET approval_note=$2 WHERE id=$1',[s.id,note]);}
 if(s.status==='approved'&&admin(u)&&action==='file'){if(!text(b.physical_location)||!text(b.master_sample_reference)||b.retained!==true||!await has('master_sample_photo'))fail('Retained master sample, location, reference and photo required');await c.query('UPDATE public.pre_order_samples SET physical_location=$2,master_sample_reference=$3 WHERE id=$1',[s.id,text(b.physical_location),text(b.master_sample_reference)]);next='filed';}
 if(!next)fail('Action not permitted');
 await c.query('UPDATE public.pre_order_samples SET status=$2,updated_at=now() WHERE id=$1',[s.id,next]);await c.query('INSERT INTO public.pre_order_sample_events(sample_id,action,note,actor) VALUES($1,$2,$3,$4)',[s.id,action,note,u.username]);await c.query('COMMIT');res.json({success:true,status:next});
 }catch(e){await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Action failed'});}finally{c.release();}
});
const permitted=(s:any,u:any,t:string)=>(s.status==='preparation'&&emp(u)===s.assigned_employee_id&&t==='sample_photo')||(s.status==='quality_check'&&emp(u)===s.quality_employee_id&&t==='quality_evidence')||(admin(u)&&((s.status==='ready_for_delivery'&&t==='delivery_evidence')||(s.status==='customer_review'&&t==='approval_evidence')||(s.status==='approved'&&t==='master_sample_photo')));
router.post('/samples/:sid/files',async(req,res,next)=>{if(!id(req.params.sid)){res.sendStatus(400);return;}const s=(await pool.query('SELECT * FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];if(!s||!access(s,req.user!)||!['preparation','quality_check','ready_for_delivery','customer_review','approved'].includes(s.status)){res.sendStatus(403);return;}next();},upload.single('file'),async(req,res)=>{
 const f=req.file;if(!f){res.status(400).json({message:'File required'});return;}let c;let committed=false;
 try{c=await pool.connect();await c.query('BEGIN');const s=(await c.query('SELECT * FROM public.pre_order_samples WHERE id=$1 FOR UPDATE',[req.params.sid])).rows[0];const t=text(req.body.file_type);if(!s||(await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[s.id])).rowCount||!permitted(s,req.user!,t)||!f.size||!['.png','.jpg','.jpeg','.pdf'].includes(path.extname(f.originalname).toLowerCase()))fail('Invalid file or permission');await c.query('INSERT INTO public.pre_order_sample_files(sample_id,file_type,original_name,stored_name,mime_type,file_size,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[s.id,t,path.basename(f.originalname),f.filename,'application/octet-stream',f.size,req.user!.username]);await c.query('COMMIT');committed=true;res.status(201).json({success:true});}catch(e){if(c)await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Upload failed'});}finally{c?.release();if(!committed)await unlink(f.path).catch(()=>{});}
});
router.get('/samples/:sid/files/:fid',async(req,res)=>{if(!id(req.params.sid)||!id(req.params.fid)){res.sendStatus(400);return;}const s=(await pool.query('SELECT * FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];if(!s||!access(s,req.user!)){res.sendStatus(404);return;}const f=(await pool.query('SELECT * FROM public.pre_order_sample_files WHERE id=$1 AND sample_id=$2',[req.params.fid,s.id])).rows[0];if(!f||! /^[a-f0-9-]{36}$/.test(f.stored_name)){res.sendStatus(404);return;}res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.type('application/octet-stream');res.download(path.join(storage,f.stored_name),f.original_name);});

// Retire a sample without destroying its evidence. Serialize against master conversion.
async function retireSample(c:any,s:any,actor:string,note:string){
 const masters=(await c.query('SELECT master_id FROM public.pre_order_master_library WHERE product_id=$1 AND artwork_revision=$2 AND sample_revision=$3',[s.product_id,s.artwork_revision,s.sample_revision])).rows;
 for(const m of masters){
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",['pre-order-master:'+m.master_id]);
  if((await c.query('SELECT 1 FROM public.pre_order_production_links WHERE master_id=$1',[m.master_id])).rowCount)fail('This master is linked to production. Its approved record must remain unchanged.');
 }
 await c.query('INSERT INTO public.pre_order_sample_events(sample_id,action,note,actor) VALUES($1,$2,$3,$4)',[s.id,'sample_deleted',note,actor]);
 if(s.status==='filed'){
  await c.query("UPDATE public.pre_order_samples SET status='needs_correction',updated_at=now() WHERE id=$1",[s.id]);
  if((await c.query("SELECT 1 FROM public.pre_order_master_library WHERE product_id=$1 AND artwork_revision=$2 AND sample_revision=$3 AND master_status='ready_for_po'",[s.product_id,s.artwork_revision,s.sample_revision])).rowCount)fail('Master Library still exposes this record. Removal cancelled for safety.');
 }
}
router.patch('/samples/:sid',async(req,res)=>{
 if(!admin(req.user!)||!id(req.params.sid)){res.sendStatus(403);return;}
 const b=req.body||{},a=text(b.assigned_employee_id),q=text(b.quality_employee_id),method=text(b.sample_method);
 const c=await pool.connect();try{await c.query('BEGIN');
 const ref=(await c.query('SELECT product_id FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];if(!ref)fail('Sample not found');
 const p=(await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[ref.product_id])).rows[0];
 const s=(await c.query('SELECT * FROM public.pre_order_samples WHERE id=$1 FOR UPDATE',[req.params.sid])).rows[0];
 if(!s||s.status!==b.status||p.stage!=='artwork_approved'||p.revision!==s.artwork_revision||(await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[s.id])).rowCount)fail('Sample changed or approved artwork revision is unavailable');
 if(!qty(b.requested_quantity)||!a||!q||a===q||!['Digital printing','Offset proof','Woven label sample','External sample'].includes(method)||!/^\d{4}-\d{2}-\d{2}$/.test(text(b.target_date)))fail('Valid method, quantity, date and two different employees required');
 for(const k of ['material_details','finishing_details'])if(typeof b[k]!=='string'||b[k].length>4000)fail('Invalid specifications');
 if((await c.query("SELECT id FROM public.employees WHERE id::text=ANY($1::text[]) AND employment_status='active'",[[a,q]])).rowCount!==2)fail('Select active employees');
 if((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND sample_revision>$2',[s.product_id,s.sample_revision])).rowCount)fail('Only the latest sample revision can be edited');
 if(s.status!=='planning'){
  await retireSample(c,s,req.user!.username,'Superseded by edited plan; previous status: '+s.status);
  const created=await c.query(`INSERT INTO public.pre_order_samples(product_id,artwork_revision,sample_revision,sample_method,requested_quantity,assigned_employee_id,quality_employee_id,target_date,material_details,finishing_details,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,[s.product_id,s.artwork_revision,Number(s.sample_revision)+1,method,b.requested_quantity,a,q,b.target_date,b.material_details,b.finishing_details,req.user!.username]);
  await c.query('INSERT INTO public.pre_order_sample_events(sample_id,action,note,actor) VALUES($1,$2,$3,$4)',[created.rows[0].id,'created','Replanned from sample '+s.id,req.user!.username]);
  await c.query('COMMIT');res.json({success:true,id:created.rows[0].id});return;
 }
 await c.query('UPDATE public.pre_order_samples SET sample_method=$2,requested_quantity=$3,assigned_employee_id=$4,quality_employee_id=$5,target_date=$6,material_details=$7,finishing_details=$8,updated_at=now() WHERE id=$1',[s.id,method,b.requested_quantity,a,q,b.target_date,b.material_details,b.finishing_details]);
 await c.query('INSERT INTO public.pre_order_sample_events(sample_id,action,note,actor) VALUES($1,$2,$3,$4)',[s.id,'plan_edited',JSON.stringify({previous:{method:s.sample_method,quantity:s.requested_quantity,assigned:s.assigned_employee_id,quality:s.quality_employee_id,date:s.target_date,material:s.material_details,finishing:s.finishing_details}}),req.user!.username]);
 await c.query('COMMIT');res.json({success:true});
 }catch(e){await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Edit failed'});}finally{c.release();}
});
router.delete('/samples/:sid',async(req,res)=>{
 if(!id(req.params.sid)){res.sendStatus(403);return;}
 const c=await pool.connect();try{await c.query('BEGIN');
 const ref=(await c.query('SELECT product_id FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];if(!ref)fail('Sample not found');
 await c.query('SELECT id FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[ref.product_id]);
 const s=(await c.query('SELECT * FROM public.pre_order_samples WHERE id=$1 FOR UPDATE',[req.params.sid])).rows[0];
 if(!s||s.status!==req.body?.status)fail('Protected sample or changed status');
 if(!admin(req.user!) && (String(s.assigned_employee_id)!==emp(req.user!) || ['approved','filed'].includes(s.status)))fail('Only assigned preparation employee may remove an unapproved sample');
 if((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND sample_revision>$2',[s.product_id,s.sample_revision])).rowCount)fail('Historical revisions cannot be removed');
 if((await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[s.id])).rowCount)fail('Sample already removed');
 await retireSample(c,s,req.user!.username,'Removal confirmed by '+req.user!.username+'; previous status: '+s.status);
 await c.query('COMMIT');res.json({success:true});
 }catch(e){await c.query('ROLLBACK');res.status(409).json({message:e instanceof Error?e.message:'Removal failed'});}finally{c.release();}
});

export default router;



