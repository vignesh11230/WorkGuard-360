


import { Router } from 'express';
import type { PoolClient } from 'pg';
import { pool } from './db';
import { recordSamplePlanAlteration } from './jobInstructions';
import multer from 'multer';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
const router = Router(); // mount after authenticateToken
const storage = path.resolve(process.env.PRE_ORDER_STORAGE_DIR || './storage/pre-order', 'samples');
mkdirSync(storage,{recursive:true});
const upload=multer({storage:multer.diskStorage({destination:storage,filename:(_r,_f,cb)=>cb(null,randomUUID())}),limits:{fileSize:20*1024*1024,files:1,fields:1,parts:2}});
const text=(v:unknown)=>typeof v==='string'?v.trim().slice(0,4000):'';
const id=(v:unknown)=>typeof v==='string'&&/^\d{1,18}$/.test(v);
const qty=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=1000000;
const admin=(u:any)=>u.role==='admin';
const emp=(u:any)=>String(u.employeeId||'');
const access=(s:any,u:any)=>admin(u)||String(s.assigned_employee_id)===emp(u);

async function notifySample(c: PoolClient, employeeId: unknown, title: string, message: string, target: string, admins = false) {
 await c.query('SAVEPOINT sample_notification');
 try {
  const [kind, recordId] = target.split(':');
  const context = (await c.query(kind==='sample'
   ? `SELECT r.customer,p.product FROM public.pre_order_samples s JOIN public.pre_order_products p ON p.id=s.product_id
      JOIN public.pre_order_requests r ON r.id=p.request_id WHERE s.id=$1`
   : `SELECT r.customer,p.product FROM public.pre_order_products p
      JOIN public.pre_order_requests r ON r.id=p.request_id WHERE p.id=$1`, [recordId])).rows[0];
  const label = context ? [context.customer,context.product].filter(Boolean).join(' · ') : '';
  await c.query(`INSERT INTO public.notifications(user_id,title,message,notification_type)
   SELECT id,$2,$3,'pre_order' FROM public.app_users
   WHERE is_active=TRUE AND ((role='employee' AND employee_id::text=$1) OR ($4::boolean AND role='admin'))`,
   [String(employeeId ?? ''),title,`${label ? label + ': ' : ''}${message} [preorder:${target}]`,admins]);
 } catch (error) {
  await c.query('ROLLBACK TO SAVEPOINT sample_notification');
  console.error('[Sample notification] Delivery failed; sample workflow remains available.',error);
 }
 await c.query('RELEASE SAVEPOINT sample_notification');
}
const fail=(message:string):never=>{throw new Error(message);};
// DS process confirmation: derive requirements only from the saved sample plan.
// A plan fingerprint prevents a stale workspace from confirming changed specifications.
type SampleProcessRequirement = { id:string; label:string; detail?:string };
const sampleProcessNames = new Set([
 'Varnish','Lamination','UV finish','Foil','Emboss','Cutting','Hole punching',
 'Scoring','Folding','Pasting','Die cutting'
]);
function sampleProcessChecklist(s: {
 id:unknown; sample_revision:unknown; artwork_revision:unknown; sample_method:unknown;
 material_details:unknown; finishing_details:unknown; requested_quantity:unknown;
}) {
 const method=String(s.sample_method??'');
 const finishing=String(s.finishing_details??'');
 const fingerprint=createHash('sha256').update(JSON.stringify([
  String(s.id),String(s.sample_revision),String(s.artwork_revision),method,
  String(s.material_details??''),finishing,String(s.requested_quantity)
 ])).digest('hex');
 const marker=`[[sample-process-v1:${fingerprint}]]`;
 const steps:Array<{label:string;detail?:string}>=[];
 const additional:string[]=[];
 const seen=new Set<string>();
 for(const raw of finishing.split('; ')) {
  const part=raw.trim();
  if(!part||part.toLowerCase()==='none'||seen.has(part))continue;
  seen.add(part);
  const [name,...rest]=part.split(' — ');
  const detail=rest.join(' — ').trim();
  // Washcare printing method is a specification, not a selected finishing operation.
  if(name==='Washcare printing')continue;
  if(name==='Die cutting'){
   if(detail&&detail!=='Not required')steps.push({label:detail,detail:'Die cutting'});
   continue;
  }
  if(sampleProcessNames.has(name)) steps.push({label:name,...(detail?{detail}:{})});
  else additional.push(part);
 }
 if(additional.length)steps.push({label:'Additional finishing instructions completed',detail:additional.join('; ')});
 const requirements:SampleProcessRequirement[]=steps.map((step,index)=>({
  id:createHash('sha256').update(`${fingerprint}:selected-finishing-v2:${index}`).digest('hex'),...step
 }));
 return {requirements,marker};
}
function validateSampleProcessConfirmation(checklist:ReturnType<typeof sampleProcessChecklist>, submitted:unknown, note:string) {
 const required=checklist.requirements;
 // No planned finishing operation means no checklist and no extra delivery restriction.
 if(required.length===0){
  if(submitted!==undefined&&(!Array.isArray(submitted)||submitted.length!==0))fail('The sample plan changed. Reopen the sample before delivery.');
  return '';
 }
 if(!Array.isArray(submitted)||submitted.length!==required.length||
    submitted.some(v=>typeof v!=='string')||
    new Set(submitted).size!==required.length||
    required.some(step=>!submitted.includes(step.id))) {
  fail('Confirm every required process before recording client delivery. If the plan changed, reopen the sample.');
 }
 const labels=required.map(step=>step.label+(step.detail&&step.label!=='Additional finishing instructions completed'?' — '+step.detail.slice(0,100):''));
 const eventNote=`Process checklist confirmed: ${labels.join('; ')}.${note?' Note: '+note:''} ${checklist.marker}`;
 if(eventNote.length>4000)fail('The note is too long to save with the process checklist. Please shorten it.');
 return eventNote;
}
function savedSampleProcessConfirmation(events:Array<{action?:string;note?:string|null;actor?:string;created_at?:unknown}>, marker:string) {
 const event=events.find(e=>['submit','deliver'].includes(e.action||'')&&
  typeof e.note==='string'&&e.note.startsWith('Process checklist confirmed:')&&e.note.includes(marker));
 return event?{actor:event.actor||'',created_at:event.created_at}:null;
}


router.get('/sample-eligible-products',async(req,res)=>{try{const r=await pool.query(`SELECT p.id::text AS id,p.request_id::text AS request_id,p.product,p.stage,r.customer,coalesce(p.responsible_employee_id,p.designer_id)::text AS owner_id FROM public.pre_order_products p JOIN public.pre_order_requests r ON r.id=p.request_id LEFT JOIN LATERAL (SELECT s.* FROM public.pre_order_samples s WHERE s.product_id=p.id ORDER BY s.sample_revision DESC LIMIT 1) s ON true WHERE p.stage='artwork_approved' AND p.sample_required IS TRUE AND p.sample_decision_revision=p.revision AND NOT EXISTS (SELECT 1 FROM public.pre_order_events e WHERE e.product_id=p.id AND e.action='request_deleted') AND NOT EXISTS (SELECT 1 FROM public.pre_order_samples multi WHERE multi.product_id=p.id AND multi.physical_product_no>1) AND (s.id IS NULL OR s.status IN ('needs_correction','artwork_correction') OR EXISTS (SELECT 1 FROM public.pre_order_sample_events e WHERE e.sample_id=s.id AND e.action='sample_deleted')) AND ($1::boolean OR coalesce(p.responsible_employee_id,p.designer_id)::text=$2) ORDER BY r.customer,p.product`,[admin(req.user!),emp(req.user!)]);res.json(r.rows);}catch(e){console.error(e);res.status(500).json({message:'Unable to load eligible products'});}});
router.get('/samples',async(req,res)=>{
 const u=req.user!;
 const r=await pool.query(`SELECT s.*,coalesce(s.physical_product_name,p.product) AS product,p.stage AS artwork_stage,p.revision AS current_artwork_revision,r.customer FROM public.pre_order_samples s JOIN public.pre_order_products p ON p.id=s.product_id JOIN public.pre_order_requests r ON r.id=p.request_id WHERE NOT EXISTS (SELECT 1 FROM public.pre_order_sample_events e WHERE e.sample_id=s.id AND e.action='sample_deleted') AND NOT EXISTS (SELECT 1 FROM public.pre_order_samples newer WHERE newer.product_id=s.product_id AND newer.physical_product_no=s.physical_product_no AND newer.sample_revision>s.sample_revision) AND ($1::boolean OR s.assigned_employee_id=$2) ORDER BY s.id DESC`,[admin(u),emp(u)]);
 res.json(r.rows);
});
router.get('/samples/:sid',async(req,res)=>{
 if(!id(req.params.sid)){res.sendStatus(400);return;}
 const s=(await pool.query('SELECT * FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];
 if(!s||!access(s,req.user!)){res.sendStatus(404);return;}
 // Current events stay unchanged for preparation/delivery confirmation.
 // The display-only history additionally retains earlier decisions for the same
 // physical product, but never exposes another employee's restricted sample.
 const u=req.user!;
 const [checks,events,files,history]=await Promise.all([
  pool.query('SELECT * FROM public.pre_order_sample_checks WHERE sample_id=$1',[s.id]),
  pool.query('SELECT * FROM public.pre_order_sample_events WHERE sample_id=$1 ORDER BY id DESC',[s.id]),
  pool.query('SELECT id,file_type,original_name,file_size,uploaded_by,created_at FROM public.pre_order_sample_files WHERE sample_id=$1 ORDER BY id DESC',[s.id]),
  pool.query(`SELECT e.id,e.action,e.note,e.actor,e.created_at,h.sample_revision
   FROM public.pre_order_sample_events e
   JOIN public.pre_order_samples h ON h.id=e.sample_id
   WHERE h.id=$1 OR (
    h.product_id=$2 AND h.physical_product_no=$3 AND h.sample_revision<$4
    AND ($5::boolean OR h.assigned_employee_id::text=$6)
    AND e.action IN ('approve','correct','artwork_correct')
    AND NOT EXISTS (SELECT 1 FROM public.pre_order_sample_events removed
                    WHERE removed.sample_id=h.id AND removed.action='sample_deleted')
   ) ORDER BY e.id DESC`,[s.id,s.product_id,s.physical_product_no,s.sample_revision,admin(u),emp(u)])
 ]);
 const processChecklist=sampleProcessChecklist(s);
 res.json({sample:s,checks:checks.rows[0]||null,events:events.rows,files:files.rows,history_events:history.rows,
  process_requirements:processChecklist.requirements,
  process_confirmation:savedSampleProcessConfirmation(events.rows,processChecklist.marker)});
});

async function createSample(c: PoolClient, productId: string, b: any, u: any, physicalNo = 1, physicalName?: string, page = "") {
 const a=text(b.assigned_employee_id),q=null,method=text(b.sample_method);
 for(const key of ['material_details','finishing_details']){if(b[key]!==undefined&&(typeof b[key]!=='string'||b[key].length>4000))fail('Invalid or oversized '+key);}
 const p=(await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[productId])).rows[0];
 if(p && (await c.query("SELECT 1 FROM public.pre_order_events WHERE product_id=$1 AND action='request_deleted'",[p.id])).rowCount)fail('Request removed');
 if(!p||p.stage!=='artwork_approved')fail('Approved artwork required');
 if(!admin(u) && String(p.responsible_employee_id||p.designer_id)!==emp(u))fail('Only order owner or admin may plan a sample');
 if(!admin(u)&&a!==String(p.responsible_employee_id||p.designer_id))fail('Preparation employee is locked to responsible designer');
 if(a!==String(p.responsible_employee_id||p.designer_id)&&!text(b.assignment_reason))fail('Reason for alternate preparation employee required');
  if(p.sample_required!==true || Number(p.sample_decision_revision)!==Number(p.revision))fail('Select Yes for digital sample first');
 if(!qty(b.requested_quantity)||!a||!['Digital printing','Offset proof','Woven label sample','External sample'].includes(method))fail('Valid method, quantity and preparation employee required');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(text(b.target_date)))fail('Target date required');
 const eligible=await c.query("SELECT id FROM public.employees WHERE id::text=ANY($1::text[]) AND employment_status='active'",[[a]]);if(eligible.rowCount!==1)fail('Select active employees');
 if(physicalName===undefined && (await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no>1',[p.id])).rowCount)fail('Use the physical product workflow for this artwork');
 const last=(await c.query('SELECT * FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no=$2 ORDER BY sample_revision DESC LIMIT 1',[p.id,physicalNo])).rows[0];
 if(last&&!['needs_correction','artwork_correction'].includes(last.status)&&!(await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[last.id])).rowCount)fail('An active or filed sample already exists');
 const r=await c.query(`INSERT INTO public.pre_order_samples(product_id,artwork_revision,sample_revision,sample_method,requested_quantity,assigned_employee_id,quality_employee_id,target_date,material_details,finishing_details,created_by,physical_product_no,physical_product_name,artwork_page_reference) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,[p.id,p.revision,Number(last?.sample_revision||0)+1,method,b.requested_quantity,a,q,b.target_date,text(b.material_details),text(b.finishing_details),u.username,physicalNo,physicalName??last?.physical_product_name??p.product,page||last?.artwork_page_reference||'']);
 await c.query('INSERT INTO public.pre_order_sample_events(sample_id,action,note,actor) VALUES($1,$2,$3,$4)',[r.rows[0].id,'created',JSON.stringify({owner:p.responsible_employee_id||p.designer_id,preparer:a,quality:q,reason:text(b.assignment_reason)||'Default owner assignment'}),u.username]);
 await notifySample(c,a,'Sample preparation required',`Sample S${r.rows[0].sample_revision} is ready for preparation. Open Digital samples.`,`sample:${r.rows[0].id}`);
 return r.rows[0];
}
router.post('/:id/samples',async(req,res)=>{
 if(!id(req.params.id)){res.sendStatus(403);return;}
 const c=await pool.connect();try{await c.query('BEGIN');const row=await createSample(c,req.params.id,req.body||{},req.user!);await c.query('COMMIT');res.status(201).json(row);}catch(e){await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Planning failed'});}finally{c.release();}
});
router.post('/sample-batch',async(req,res)=>{
 const items=req.body?.items;
 if(!Array.isArray(items)||items.length<1||items.length>50||items.some(x=>!x||!id(x.product_id))||new Set(items.map(x=>x.product_id)).size!==items.length){res.status(400).json({message:'Select 1–50 distinct approved products'});return;}
 const c=await pool.connect();try{await c.query('BEGIN');const rows=[];
 const sorted=[...items].sort((a,b)=>a.product_id.localeCompare(b.product_id));
 let requestId: string|undefined;
 for(const item of sorted){const p=(await c.query('SELECT request_id FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[item.product_id])).rows[0];if(!p)fail('Product unavailable');if(requestId!==undefined&&requestId!==String(p.request_id))fail('Products must belong to the same request');requestId=String(p.request_id);rows.push(await createSample(c,item.product_id,item,req.user!));}
 await c.query('COMMIT');res.status(201).json(rows);
 }catch(e){await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Planning failed'});}finally{c.release();}
});
const physicalProductsEnabled = (): boolean => true;
// DS 1.2: creation enabled; downstream multi-product lifecycle remains guarded.
router.post('/physical-sample-batch',async(req,res)=>{
 if(!physicalProductsEnabled()){res.status(503).json({message:'Physical sample workflow is not enabled'});return;}
 const productId=req.body?.product_id,items=req.body?.items;
 if(!id(productId)||!Array.isArray(items)||items.length<1||items.length>50||items.some(x=>!x||typeof x.physical_product_name!=='string'||!x.physical_product_name.trim()||x.physical_product_name.length>200||(x.artwork_page_reference!==undefined&&(typeof x.artwork_page_reference!=='string'||x.artwork_page_reference.length>200)))){res.status(400).json({message:'Select one artwork and 1–50 named physical products'});return;}
 const keys=items.map(x=>JSON.stringify([x.physical_product_name.trim().toLowerCase(),text(x.artwork_page_reference).toLowerCase()]));
 if(new Set(keys).size!==keys.length){res.status(400).json({message:'Duplicate product and artwork reference'});return;}
 const c=await pool.connect();try{await c.query('BEGIN');
 const p=(await c.query('SELECT id FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[productId])).rows[0];if(!p)fail('Artwork unavailable');
 // Preserve existing multi-product history; recreation here is only for eligible legacy single-product plans.
 if((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no>1',[productId])).rowCount)fail('Use the existing physical product workflow for this artwork');
 const previous=(await c.query(`SELECT s.status, EXISTS (SELECT 1 FROM public.pre_order_sample_events e WHERE e.sample_id=s.id AND e.action='sample_deleted') AS deleted FROM public.pre_order_samples s WHERE s.product_id=$1 AND s.physical_product_no=1 ORDER BY s.sample_revision DESC LIMIT 1`,[productId])).rows[0];
 if(previous&&!previous.deleted&&!['needs_correction','artwork_correction'].includes(previous.status))fail('An active or filed sample already exists. Open the existing sample plan.');
 const rows=[];for(let i=0;i<items.length;i++){const item=items[i];rows.push(await createSample(c,productId,item,req.user!,i+1,item.physical_product_name.trim(),text(item.artwork_page_reference)));}
 await c.query('COMMIT');res.status(201).json(rows);
 }catch(e){await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Planning failed'});}finally{c.release();}
});
// Atomic filing of selected approved physical products under one artwork.
router.post('/samples/batch-file',async(req,res)=>{
 const u=req.user!, items=req.body?.items;
 if(!Array.isArray(items)||items.length<2||items.length>50||items.some((x:any)=>!x||!id(x.id)||typeof x.retained!=='boolean'||(x.note!==undefined&&(typeof x.note!=='string'||x.note.length>4000)))||new Set(items.map((x:any)=>x.id)).size!==items.length){res.status(400).json({message:'Select 2–50 distinct samples and retention for each'});return;}
 const c=await pool.connect();
 try{await c.query('BEGIN');
 const ref=(await c.query('SELECT product_id FROM public.pre_order_samples WHERE id=$1',[items[0].id])).rows[0];if(!ref)fail('Sample not found');
 const p=(await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[ref.product_id])).rows[0];
 if(!p||p.stage!=='artwork_approved'||(await c.query("SELECT 1 FROM public.pre_order_events WHERE product_id=$1 AND action='request_deleted'",[ref.product_id])).rowCount)fail('Current approved artwork required');
 const samples=[];
 for(const item of items){
 const s=(await c.query('SELECT * FROM public.pre_order_samples WHERE id=$1 AND product_id=$2 FOR UPDATE',[item.id,p.id])).rows[0];
 if(!s||!emp(u)||emp(u)!==String(s.assigned_employee_id)||s.status!=='approved'||s.artwork_revision!==p.revision)fail('All selected samples must be approved, assigned to you and belong to the same current artwork');
 if((await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[s.id])).rowCount||(await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no=$2 AND sample_revision>$3',[s.product_id,s.physical_product_no,s.sample_revision])).rowCount)fail('Only current sample revisions can be filed');
 samples.push({s,item});
 }
 if(new Set(samples.map(x=>x.s.physical_product_no)).size!==samples.length)fail('Select distinct physical products');
 for(const {s,item} of samples){
 await c.query("UPDATE public.pre_order_samples SET status='filed',updated_at=now() WHERE id=$1",[s.id]);
 const master=(await c.query('SELECT master_status FROM public.pre_order_master_library WHERE master_id=$1',[s.id])).rows[0];
 if(master?.master_status!=='filed_pending_conversion')fail('Master Library conversion protection is required');
 await c.query('INSERT INTO public.pre_order_sample_events(sample_id,action,note,actor) VALUES($1,$2,$3,$4)',[s.id,'file',`Physical sample retained: ${item.retained?'Yes':'No'}. ${text(item.note)}`,u.username]);
 await notifySample(c,s.assigned_employee_id,'Master sample filed',`Sample S${s.sample_revision} · ${String(s.physical_product_name||p.product)}. Open Artwork & Sampling.`,`sample:${s.id}`,true);
 }
 await c.query('COMMIT');res.json({success:true,count:samples.length});
 }catch(e){await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Combined filing failed'});}finally{c.release();}
});
router.post('/samples/:sid/action',async(req,res)=>{
 if(!id(req.params.sid)){res.sendStatus(400);return;}
 const b=req.body||{},u=req.user!,action=text(b.action),note=text(b.note);const c=await pool.connect();
 try{await c.query('BEGIN');
 const ref=(await c.query('SELECT product_id FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];if(!ref)fail('Sample not found');
 const p=(await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[ref.product_id])).rows[0];
 const s=(await c.query('SELECT * FROM public.pre_order_samples WHERE id=$1 FOR UPDATE',[req.params.sid])).rows[0];
 if(s&&(await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no>1',[s.product_id])).rowCount){
  if(!(['planning','preparation','quality_check'].includes(s.status)&&action==='submit')&&!(s.status==='planning'&&action==='start')&&!(s.status==='ready_for_delivery'&&action==='deliver')&&!(s.status==='customer_review'&&['approve','correct'].includes(action))&&!(s.status==='approved'&&action==='file'))fail('Multi-product artwork correction requires the next update');
  if((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no=$2 AND sample_revision>$3',[s.product_id,s.physical_product_no,s.sample_revision])).rowCount)fail('Only the latest physical product revision can be processed');
 }
 if(!s||(await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[s.id])).rowCount||!access(s,u)||s.status!==b.status||p.stage!=='artwork_approved'||p.revision!==s.artwork_revision||(!note&&s.status!=='quality_check'&&!(['planning','preparation'].includes(s.status)&&action==='submit')&&!(s.status==='ready_for_delivery'&&action==='deliver')
&&!(s.status==='customer_review'&&action==='approve')
&&!(s.status==='approved'&&action==='file')))fail('Permission, current status, approved revision and note required');
 const has=async(type:string)=>!!(await c.query('SELECT 1 FROM public.pre_order_sample_files WHERE sample_id=$1 AND file_type=$2',[s.id,type])).rowCount;
 let next='';
 let processConfirmationNote='';
 if(s.status==='planning'&&action==='start'&&emp(u)===s.assigned_employee_id)next='preparation';
 if(['planning','preparation','quality_check'].includes(s.status)&&action==='submit'&&emp(u)===s.assigned_employee_id){if (
  !qty(b.prepared_quantity) ||
  b.prepared_quantity < s.requested_quantity
) {
  fail('Prepared quantity must be at least the requested quantity');
}
 // Preparation is recorded independently; the mandatory confirmation belongs to client delivery.
 await c.query('UPDATE public.pre_order_samples SET prepared_quantity=$2 WHERE id=$1',[s.id,b.prepared_quantity]);next='ready_for_delivery';}

 if(s.status==='ready_for_delivery'&&emp(u)===s.assigned_employee_id&&action==='deliver'){if(!qty(b.delivered_quantity)||b.delivered_quantity>s.prepared_quantity||!text(b.delivered_to)||!/^\d{4}-\d{2}-\d{2}$/.test(text(b.delivery_date)))fail('Valid delivery details required');
 // Confirm planned finishing at client delivery only; no finishing means normal delivery.
 // Validate the exact current plan while holding the row lock; record confirmation and delivery atomically.
 processConfirmationNote=validateSampleProcessConfirmation(sampleProcessChecklist(s),b.process_checks,note);
 await c.query('UPDATE public.pre_order_samples SET delivered_quantity=$2,delivered_to=$3,delivery_date=$4 WHERE id=$1',[s.id,b.delivered_quantity,text(b.delivered_to),b.delivery_date]);next='customer_review';}
 if(s.status==='customer_review'&&emp(u)===s.assigned_employee_id){if(action==='approve'){
  next='approved';
}if(action==='correct')next='needs_correction';if(action==='artwork_correct'){next='artwork_correction';await c.query("UPDATE public.pre_order_products SET stage='artwork',revision=revision+1,updated_at=now() WHERE id=$1",[p.id]);await c.query('INSERT INTO public.pre_order_events(product_id,revision,action,note,actor) VALUES($1,$2,$3,$4,$5)',[p.id,p.revision,'sample:artwork_correction',note,u.username]);}if(next)await c.query('UPDATE public.pre_order_samples SET approval_note=$2 WHERE id=$1',[s.id,note]);}
 if (
  s.status === 'approved' &&
  emp(u) === String(s.assigned_employee_id) &&
  action === 'file'
) {
  if (typeof b.retained !== 'boolean') {
    fail('Select Yes or No for physical sample retention');
  }

  const multi = (await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no>1',[s.product_id])).rowCount;
  if (multi) {
    // Verify the view protection after the status change, before committing.
    await c.query("UPDATE public.pre_order_samples SET status='filed' WHERE id=$1",[s.id]);
    const master = (await c.query('SELECT master_status FROM public.pre_order_master_library WHERE master_id=$1',[s.id])).rows[0];
    if (master?.master_status !== 'filed_pending_conversion') fail('Install DS 1.2D.1 Master Library migration before filing');
  }
  next = 'filed';
}
 if(!next)fail('Action not permitted');
 await c.query('UPDATE public.pre_order_samples SET status=$2,updated_at=now() WHERE id=$1',[s.id,next]);await c.query('INSERT INTO public.pre_order_sample_events(sample_id,action,note,actor) VALUES($1,$2,$3,$4)',[s.id,action,action==='file' ? `Physical sample retained: ${b.retained ? 'Yes' : 'No'}. ${note}` : (processConfirmationNote || note || (action==='submit'?'Preparation completed':action==='deliver'?'Delivery recorded':action==='approve'?'Customer approved':'Correction requested')),u.username]);
 const notificationTitles: Record<string,string> = {
  ready_for_delivery:'Sample ready for delivery', customer_review:'Customer sample approval pending',
  needs_correction:'Sample correction required', artwork_correction:'Artwork correction required',
  approved:'Customer sample approved', filed:'Master sample filed'
 };
 if(notificationTitles[next]) await notifySample(c,next==='artwork_correction'?(p.responsible_employee_id||p.designer_id):s.assigned_employee_id,notificationTitles[next],`Sample S${s.sample_revision} · ${String(s.physical_product_name||p.product||'Product')}. Open Artwork & Sampling.${next==='approved'?' Master filing required.':''}`,next==='artwork_correction'?`artwork:${p.id}`:`sample:${s.id}`,['filed','customer_review','approved'].includes(next));
 await c.query('COMMIT');res.json({success:true,status:next});
 }catch(e){await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Action failed'});}finally{c.release();}
});
const permitted=(s:any,u:any,t:string)=>(['planning','preparation','quality_check'].includes(s.status)&&emp(u)===s.assigned_employee_id&&t==='sample_photo')||(s.status==='ready_for_delivery'&&emp(u)===s.assigned_employee_id&&t==='delivery_evidence')||(s.status==='customer_review'&&emp(u)===s.assigned_employee_id&&t==='approval_evidence');
router.post('/samples/:sid/files',async(req,res,next)=>{if(!id(req.params.sid)){res.sendStatus(400);return;}const s=(await pool.query('SELECT * FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];if(!s||!access(s,req.user!)||!['planning','preparation','quality_check','ready_for_delivery','customer_review','approved'].includes(s.status)){res.sendStatus(403);return;}next();},upload.single('file'),async(req,res)=>{
 const f=req.file;if(!f){res.status(400).json({message:'File required'});return;}let c;let committed=false;
 try{c=await pool.connect();await c.query('BEGIN');const s=(await c.query('SELECT * FROM public.pre_order_samples WHERE id=$1 FOR UPDATE',[req.params.sid])).rows[0];
 if(s&&(await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no>1',[s.product_id])).rowCount){
  if(!['sample_photo','delivery_evidence','approval_evidence'].includes(text(req.body.file_type)))fail('Unsupported multi-product evidence type');
  if((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no=$2 AND sample_revision>$3',[s.product_id,s.physical_product_no,s.sample_revision])).rowCount)fail('Only the latest physical product revision can receive sample evidence');
 }const t=text(req.body.file_type);if(!s||(await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[s.id])).rowCount||!permitted(s,req.user!,t)||!f.size||!['.png','.jpg','.jpeg','.pdf'].includes(path.extname(f.originalname).toLowerCase()))fail('Invalid file or permission');await c.query('INSERT INTO public.pre_order_sample_files(sample_id,file_type,original_name,stored_name,mime_type,file_size,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[s.id,t,path.basename(f.originalname),f.filename,'application/octet-stream',f.size,req.user!.username]);await c.query('COMMIT');committed=true;res.status(201).json({success:true});}catch(e){if(c)await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Upload failed'});}finally{c?.release();if(!committed)await unlink(f.path).catch(()=>{});}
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
 const b=req.body||{},a=text(b.assigned_employee_id),q=null,method=text(b.sample_method);
 const c=await pool.connect();try{await c.query('BEGIN');
 const ref=(await c.query('SELECT product_id FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];if(!ref)fail('Sample not found');
 const p=(await c.query('SELECT * FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[ref.product_id])).rows[0];
 const s=(await c.query('SELECT * FROM public.pre_order_samples WHERE id=$1 FOR UPDATE',[req.params.sid])).rows[0];
 if(s&&(await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no>1',[s.product_id])).rowCount)fail('Multi-product lifecycle requires the next coordinated update');
 if(!s||s.status!==b.status||p.stage!=='artwork_approved'||p.revision!==s.artwork_revision||(await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[s.id])).rowCount)fail('Sample changed or approved artwork revision is unavailable');
 if(a!==String(s.assigned_employee_id)&&!text(b.assignment_reason))fail('Reason for reassignment required');
 if(!qty(b.requested_quantity)||!a||!['Digital printing','Offset proof','Woven label sample','External sample'].includes(method)||!/^\d{4}-\d{2}-\d{2}$/.test(text(b.target_date)))fail('Valid method, quantity, date and preparation employee required');
 for(const k of ['material_details','finishing_details'])if(typeof b[k]!=='string'||b[k].length>4000)fail('Invalid specifications');
 if((await c.query("SELECT id FROM public.employees WHERE id::text=ANY($1::text[]) AND employment_status='active'",[[a]])).rowCount!==1)fail('Select active employees');
 if((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND sample_revision>$2',[s.product_id,s.sample_revision])).rowCount)fail('Only the latest sample revision can be edited');
 if(s.status!=='planning'||(await c.query('SELECT 1 FROM public.pre_order_sample_files WHERE sample_id=$1',[s.id])).rowCount){
  await retireSample(c,s,req.user!.username,'Superseded by edited plan; previous status: '+s.status);
  const created=await c.query(`INSERT INTO public.pre_order_samples(product_id,artwork_revision,sample_revision,sample_method,requested_quantity,assigned_employee_id,quality_employee_id,target_date,material_details,finishing_details,created_by,physical_product_no,physical_product_name,artwork_page_reference) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,[s.product_id,s.artwork_revision,Number(s.sample_revision)+1,method,b.requested_quantity,a,q,b.target_date,b.material_details,b.finishing_details,req.user!.username,s.physical_product_no,s.physical_product_name??p.product,s.artwork_page_reference]);
  await c.query('INSERT INTO public.pre_order_sample_events(sample_id,action,note,actor) VALUES($1,$2,$3,$4)',[created.rows[0].id,'created','Replanned from sample '+s.id+'; assignment reason: '+text(b.assignment_reason),req.user!.username]);
  const alteration=await recordSamplePlanAlteration(c,req.user!,created.rows[0].id,s,b);
  if(!alteration)await notifySample(c,a,'Sample preparation required','A revised sample plan is ready. Open Digital samples.',`sample:${created.rows[0].id}`);

  await c.query('COMMIT');res.json({success:true,id:created.rows[0].id,...(alteration?{instruction_notified:alteration.notified}:{})});return;
 }
 await c.query('UPDATE public.pre_order_samples SET sample_method=$2,requested_quantity=$3,assigned_employee_id=$4,quality_employee_id=$5,target_date=$6,material_details=$7,finishing_details=$8,updated_at=now() WHERE id=$1',[s.id,method,b.requested_quantity,a,q,b.target_date,b.material_details,b.finishing_details]);
 await c.query('INSERT INTO public.pre_order_sample_events(sample_id,action,note,actor) VALUES($1,$2,$3,$4)',[s.id,'plan_edited',JSON.stringify({assignment_reason:text(b.assignment_reason),previous:{method:s.sample_method,quantity:s.requested_quantity,assigned:s.assigned_employee_id,quality:s.quality_employee_id,date:s.target_date,material:s.material_details,finishing:s.finishing_details}}),req.user!.username]);
 const alteration=await recordSamplePlanAlteration(c,req.user!,s.id,s,b);
 if(!alteration&&a!==String(s.assigned_employee_id)) await notifySample(c,a,'Sample assigned','A sample plan has been assigned to you. Open Digital samples.',`sample:${s.id}`);
 await c.query('COMMIT');res.json({success:true,...(alteration?{instruction_notified:alteration.notified}:{})});
 }catch(e){await c.query('ROLLBACK');res.status(400).json({message:e instanceof Error?e.message:'Edit failed'});}finally{c.release();}
});
router.delete('/samples/:sid',async(req,res)=>{
 if(!id(req.params.sid)){res.sendStatus(403);return;}
 const c=await pool.connect();try{await c.query('BEGIN');
 const ref=(await c.query('SELECT product_id FROM public.pre_order_samples WHERE id=$1',[req.params.sid])).rows[0];if(!ref)fail('Sample not found');
 await c.query('SELECT id FROM public.pre_order_products WHERE id=$1 FOR UPDATE',[ref.product_id]);
 const s=(await c.query('SELECT * FROM public.pre_order_samples WHERE id=$1 FOR UPDATE',[req.params.sid])).rows[0];
 if(s&&(await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND physical_product_no>1',[s.product_id])).rowCount)fail('Multi-product lifecycle requires the next coordinated update');
 if(!s||s.status!==req.body?.status)fail('Protected sample or changed status');
 if(!admin(req.user!) && (String(s.assigned_employee_id)!==emp(req.user!) || ['approved','filed'].includes(s.status)))fail('Only assigned preparation employee may remove an unapproved sample');
 if((await c.query('SELECT 1 FROM public.pre_order_samples WHERE product_id=$1 AND sample_revision>$2',[s.product_id,s.sample_revision])).rowCount)fail('Historical revisions cannot be removed');
 if((await c.query("SELECT 1 FROM public.pre_order_sample_events WHERE sample_id=$1 AND action='sample_deleted'",[s.id])).rowCount)fail('Sample already removed');
 await retireSample(c,s,req.user!.username,'Removal confirmed by '+req.user!.username+'; previous status: '+s.status);
 await c.query('COMMIT');res.json({success:true});
 }catch(e){await c.query('ROLLBACK');res.status(409).json({message:e instanceof Error?e.message:'Removal failed'});}finally{c.release();}
});

export default router;



