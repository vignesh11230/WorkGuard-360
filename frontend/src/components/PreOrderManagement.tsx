import ActivityDecisionBadge from "./ActivityDecisionBadge";
import JobInstructions from "./JobInstructions";
import { useReadIndex } from "../utils/readUnread";
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { Layers, PenTool, ShieldCheck, Users, CheckCircle2, Plus, Search, RefreshCw, X, Clock, ClipboardList, FolderOpen, History } from 'lucide-react';
import { authHeaders } from '../utils/auth';
import './PreOrderManagement.css';
import './PreOrderUI.css';
import ArtworkStudio from './ArtworkStudio';
import DigitalSampleStudio from './DigitalSampleStudio';
import MasterLibrary from './MasterLibrary';

const root = '/api/pre-order';

const stages: Record<string, string> = {
  artwork: 'Artwork',
  internal_review: 'Internal review',
  ready_to_send: 'Ready to send',
  awaiting_response: 'Awaiting response',
  response_received: 'Response received',
  artwork_approved: 'Artwork approved'
};

type Employee = {
  id: string;
  first_name: string;
  last_name?: string;
};

type Product = {
  product: string;
  method: string;
  designer_id: string;
  responsible_employee_id?: string;
  sample_required?: boolean | null;
  sample_decision_revision?: number;
  reviewer_id: string;
};

type Entry = Product & {
  created_by?: string;
  designer_name?: string | null;
  reviewer_name?: string | null;
  id: string;
  customer: string;
  reference: string;
  instructions: string;
  request_number: string;
  stage: string;
  revision: number;
  events: {
    id: string;
    action: string;
    note: string;
    actor: string;
    revision: number;
    created_at: string;
  }[];
};

const communication = (r: Entry) => {
 const events = (r.events || []).filter(e => Number(e.revision) === Number(r.revision));
 return {sent:events.find(e=>e.action==='customer_review:sent'), received:events.find(e=>['customer_review:received_approved','customer_review:received_correction'].includes(e.action))};
};
const displayStage = (r: Entry) => {
 if(r.stage!=='customer_review') return r.stage;
 const {sent,received}=communication(r);
 return received?'response_received':sent?'awaiting_response':'ready_to_send';
};
const stamp = (v:string) => new Date(v).toLocaleString('en-IN');

const blank = (): Product => ({
  product: '',
  method: 'OP',
  designer_id: '',
  reviewer_id: ''
});

async function api(path = '', body?: unknown) {

  const r = await fetch(root + path, {
    method: body === undefined ? 'GET' : 'POST',
    cache: 'no-store',
    headers: authHeaders({
      'Content-Type': 'application/json'
    }),
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body) })
  });

  if (!(r.headers.get('content-type') || '').includes('application/json')) {
    throw new Error(`Pre-Order API returned HTTP ${r.status} instead of JSON.`);
  }
  const data = await r.json();

  if (!r.ok) {
    throw new Error(data.message || 'Request failed');
  }

  return data;
}

export default function PreOrderManagement({
  user, notificationTarget, onNotificationConsumed
}: {
  notificationTarget?: {kind: "artwork" | "sample"; id: string} | null;
  onNotificationConsumed?: () => void;
  user: {
    role: string;
    employeeId?: string | null;
  };
}) {

  const admin = user.role === 'admin';
  const [workspace, setWorkspace] = useState<'artwork'|'samples'|'library'>(notificationTarget?.kind==='sample'?'samples':'artwork');

  const [sampleNoticeId,setSampleNoticeId]=useState(notificationTarget?.kind==='sample'?notificationTarget.id:'');
  const [referenceFiles,setReferenceFiles]=useState<File[]>([]);
  const [shared,setShared]=useState<Array<{id:string;product:string;customer:string;reference:string;instructions:string;created_by:string;created_at:string}>>([]);
  const [sharedId,setSharedId]=useState('');
  const [rows, setRows] = useState<Entry[]>([]);
  const reads=useReadIndex("artwork",rows);
  const sharedReads=useReadIndex("references",shared);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [query, setQuery] = useState('');
  const [ownerFilter,setOwnerFilter]=useState('all');
  const [viewMode,setViewMode]=useState<'list'|'board'>('list');
  const [filter, setFilter] = useState('all');
  const [sampleProduct,setSampleProduct]=useState('');
  const [handover,setHandover]=useState(false);
  const [resumeSample,setResumeSample]=useState(false);
  const [handoverTo,setHandoverTo]=useState('');
  const [handoverReason,setHandoverReason]=useState('');
  const [selected, setSelected] = useState('');
  const [show, setShow] = useState(false);
  const [customer, setCustomer] = useState('');
  const [requestNumber, setRequestNumber] = useState('');
  const [reference, setReference] = useState('');
  const [instructions, setInstructions] = useState('');
  const [products, setProducts] = useState<Product[]>([blank()]);
  const [note, setNote] = useState('');
  const [method,setMethod]=useState('WhatsApp');
  const [response,setResponse]=useState('');
 const [sentChecked,setSentChecked]=useState(false); const [receivedChecked,setReceivedChecked]=useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
 const [decisionHost,setDecisionHost]=useState<HTMLDivElement|null>(null);
 const [opened,setOpened]=useState(false); const [detailTab,setDetailTab]=useState<'documents'|'activity'>('documents'); const [deleteTarget,setDeleteTarget]=useState<{row:Entry;scope:string}|null>(null); const [sort,setSort]=useState<'recent'|'customer'|'product'>('recent');

  const requestVersion = useRef(0);
  const [syncing, setSyncing] = useState(false);

  const load = async () => {
    const version = ++requestVersion.current;
    try {
      const [main, references] = await Promise.allSettled([api(),admin?Promise.resolve([]):api('/shared-references')]);
      if(version!==requestVersion.current)return;
      if(main.status==='rejected')throw main.reason;
      if(!Array.isArray(main.value))throw Error('Invalid artwork list response');
      setRows(main.value);
      if(references.status==='fulfilled' && Array.isArray(references.value)){
        const refs:typeof shared=references.value;
        setShared(refs);setSharedId(old=>refs.some(r=>r.id===old)?old:'');setError('');
      }else{
        setShared([]);setSharedId('');setError('Artwork requests loaded. Shared customer references unavailable. Retry or check backend.');
      }
      return main.value as Entry[];
    } catch (e) {
      if (version === requestVersion.current) setError(String(e));
      throw e;
    }
  };

  useEffect(() => {
    void load().then(loaded=>{if(notificationTarget?.kind==='artwork'){const row=loaded?.find(r=>String(r.id)===String(notificationTarget.id));if(row)reads.markRead(row);setSelected(notificationTarget.id);setOpened(true);} onNotificationConsumed?.();}).catch(() => {});
    void api('/employees').then(setEmployees).catch(e => setError(String(e)));
  }, [admin, user.employeeId]);

  useEffect(() => {
    if (workspace !== 'artwork' || busy) return;
    const refresh = () => { void load().catch(() => {}); };
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [workspace, busy, admin, user.employeeId]);

  const openRequest = async (id: string) => {
    setSyncing(true);
    setError('');
    setOpened(false);
    try {
      const loaded=await load();
      setSelected(id);
      setDetailTab('documents');
      setNote('');
      setOpened(true);
      const row=(loaded??rows).find(r=>String(r.id)===String(id)); if(row)reads.markRead(row);
    } catch { /* load reports the error */ }
    finally { setSyncing(false); }
  };

  const visible = rows.filter(r =>
    (filter === 'all' || displayStage(r) === filter) &&
    (ownerFilter==='all'||String(r.responsible_employee_id||r.designer_id)===ownerFilter) &&
    `${r.customer} ${r.product} ${r.request_number}`
      .toLowerCase()
      .includes(query.toLowerCase())
  );

  const item =
    rows.find(r => r.id === selected);

  useEffect(()=>{if(opened && selected && !item && !syncing){setOpened(false);setError('This artwork is no longer available to your account.');}},[opened,selected,item,syncing]);
  const canHandover=(r:Entry|undefined)=>!!r&&r.stage==='artwork_approved'&&(admin||String(r.responsible_employee_id||r.designer_id)===String(user.employeeId||''));
  const showHandover=()=>{setHandoverTo('');setHandoverReason('');setHandover(true);};
  const closeRequest=()=>{setOpened(false);};
  const sampleHandover=(id:string)=>{setSelected(id);setOpened(true);setWorkspace('artwork');setResumeSample(true);showHandover();void load().catch(()=>{});};
  const continueJob=()=>{setHandover(false);if(resumeSample&&item){setSampleProduct(String(item.id));setOpened(false);setWorkspace('samples');}setResumeSample(false);};
  useEffect(() => { setNote('');setSentChecked(false);setReceivedChecked(false);setResponse(''); }, [item?.id, item?.revision, item?.stage, item ? displayStage(item) : '']);
  useEffect(() => {
    if (!show && !opened && !deleteTarget) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) { if (deleteTarget) setDeleteTarget(null); else if (show) setShow(false); else if(handover)continueJob(); else closeRequest(); } };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [show, opened, deleteTarget, busy, item, handover, resumeSample]);

  const run = async (fn: () => Promise<void>) => {

    setBusy(true);
    setError('');

    try {
      await fn();
      await load();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const name = (id: string, actual?: string | null) => {
    const e = employees.find(x => String(x.id) === String(id));
    const label = actual?.trim() || (e ? `${e.first_name} ${e.last_name || ''}`.trim() : 'Name unavailable');
    return <>{label}{id && String(id) === String(user.employeeId || '') && <span style={{color:'#15803d', fontSize:'0.85em', marginLeft:6}}>(You)</span>}</>;
  };

  const formValid =
    Boolean(requestNumber.trim()) &&
    Boolean(customer.trim()) &&
    referenceFiles.length > 0 &&
    products.every(p =>
    p.product.trim() && ['OP', 'DP', 'WL'].includes(p.method) &&
    p.designer_id && p.reviewer_id && p.designer_id !== p.reviewer_id
  );

  const tracking = item ? communication(item) : undefined;
  const current = item ? displayStage(item) : '';
  const actions = !item || admin ? [] :
    item.stage==='artwork' && String(item.designer_id)===String(user.employeeId||'') ? ['submit'] :
    item.stage==='internal_review' && String(item.reviewer_id)===String(user.employeeId||'') && String(item.designer_id)!==String(user.employeeId||'') ? ['approve','correct'] :
    item.stage==='customer_review' && String(item.designer_id)===String(user.employeeId||'') ?
      current==='ready_to_send'?['sent']:current==='awaiting_response'?(response?[response]:[]):[tracking?.received?.action==='customer_review:received_approved'?'approve':'correct'] : [];

  return (
    <div className="preorder po-v2">

      <header className="po-header">
        <div>
          <small></small>
          <h2>Pre-Order Controller</h2>
          <p>
            
          </p>
        </div>

        {(admin || user.role === 'employee') && (
          <button className="po-primary" onClick={() => { setWorkspace('artwork'); setShow(true); }}>
            <Plus size={17} /> New request
          </button>
        )}
      </header>

      {error && (
        <p role="alert" className="po-error">
          {error}
        </p>
      )}

      <nav className="po-v2-nav" aria-label="Pre-order workspaces">
        {([{id:'artwork',label:'Artwork & approval',Icon:PenTool},{id:'samples',label:'Digital samples',Icon:Layers},{id:'library',label:'Order Library',Icon:FolderOpen}] as const).map((w,i)=><button key={w.id} type="button" aria-pressed={workspace===w.id} className={workspace===w.id?'chosen':''} onClick={()=>setWorkspace(w.id)}><span className="po-v2-nav-index">0{i+1}</span><w.Icon size={18}/><span>{w.label}</span></button>)}
      </nav>
      {workspace==='library' ? <MasterLibrary/> : workspace==='samples' ? <DigitalSampleStudio user={user} products={rows} employees={employees} onChange={async()=>{await load();}} initialProductId={sampleProduct} onInitialConsumed={()=>setSampleProduct('')} onHandoverRequested={sampleHandover} notificationSampleId={sampleNoticeId} onNotificationConsumed={()=>setSampleNoticeId('')}/> : <>
      {!admin&&shared.length>0&&<section style={{border:'1px solid #cbd5e1',borderRadius:12,padding:14,marginBottom:12}}><b>Shared customer references · {shared.length}</b><p>Reference access only. Review tasks appear after submission.</p>{shared.map(r=><button key={r.id} {...sharedReads.attrs(r)} className="wg-read-text" type="button" onClick={()=>{sharedReads.markRead(r);setSharedId(r.id);}} style={{margin:4}}><FolderOpen size={16}/> {r.customer} · {r.product}</button>)}</section>}
      {sharedId&&shared.find(r=>r.id===sharedId)&&<div className="po-overlay"><section className="po-detail-modal" role="dialog" aria-modal="true"><header className="po-detail-modal-head"><h3>Customer references</h3><button onClick={()=>setSharedId('')}><X size={20}/></button></header><article>{shared.filter(r=>r.id===sharedId).map(r=><div key={r.id}><h4>{r.customer} · {r.product}</h4><p>Created by {r.created_by||'Unknown'} · {stamp(r.created_at)}</p><p>{r.instructions}</p><p>{r.reference}</p><ArtworkStudio item={{id:r.id,revision:1,stage:'reference_only',designer_id:'',reviewer_id:String(user.employeeId||'')}} user={user}/></div>)}</article></section></div>}
      <div className="po-v2-section-label"><b>Artwork overview</b><small></small></div>
      <div className="po-metrics" style={{gridTemplateColumns:"repeat(auto-fit,minmax(110px,1fr))"}}>

        {Object.entries({
          all: 'All products',
          ...stages
        }).map(([key, label]) => (

          <button
            key={key}
            data-stage={key} aria-pressed={filter === key} className={filter === key ? 'chosen' : ''}
            onClick={() => setFilter(key)}
          >
            <span className="po-metric-icon">{key === 'all' ? <Layers size={19}/> : key === 'artwork' ? <PenTool size={19}/> : key === 'internal_review' ? <ShieldCheck size={19}/> : ['ready_to_send','awaiting_response','response_received'].includes(key) ? <Users size={19}/> : <CheckCircle2 size={19}/>}</span>
            <small>{key==='internal_review'?'Approval required':label}</small>

            <strong>
              {rows.filter(r =>
                key === 'all' || displayStage(r) === key
              ).length}
            </strong>
          </button>

        ))}

      </div>

      {show && (admin || user.role === 'employee') && (

        <div className="po-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setShow(false); }}>
        <form role="dialog" aria-modal="true" aria-labelledby="po-dialog-title"
          className="po-form"
          onSubmit={e => {

            e.preventDefault();
            if (busy || !formValid) return;

            void run(async () => {

              const payload = {
                request_number: `REQ-${new Date().getFullYear()}-${requestNumber.trim()}`,
                customer: customer.trim(),
                reference: reference.trim(),
                instructions: instructions.trim(),
                products: products.map(p => ({ ...p, product: p.product.trim() }))
              };
              const form=new FormData();form.append('request',JSON.stringify(payload));
              referenceFiles.forEach(file=>form.append('references',file));
              const headers=new Headers(authHeaders());headers.delete('Content-Type');
              const result=await fetch(root,{method:'POST',headers,body:form});
              if(!result.ok)throw Error((await result.json().catch(()=>({}))).message||'Request creation failed');
              setReferenceFiles([]);

              setShow(false);
              setCustomer('');
              setRequestNumber('');
              setReference('');
              setInstructions('');
              setProducts([blank()]);

            });
          }}
        >

          <div className="po-dialog-head"><div><h3 id="po-dialog-title">New customer request</h3></div><button type="button" aria-label="Close" disabled={busy} onClick={() => setShow(false)}><X size={20}/></button></div>
          {error && <p role="alert" className="po-error">{error}</p>}
           <fieldset disabled={busy} className="po-fields">
             <label><span>Customer name <em className="po-required">*</em></span>
               <input autoFocus required placeholder="Enter customer name" value={customer} onChange={e => setCustomer(e.target.value)} />
             </label>
             <label>Reference / sample location
               <input placeholder="Enter reference or sample location" value={reference} onChange={e => setReference(e.target.value)} />
             </label>
             <label style={{gridColumn:'auto',minWidth:0}}>Customer instructions
               <textarea rows={2} placeholder="Enter special requirements or instructions" value={instructions} onChange={e => setInstructions(e.target.value)} />
             </label>
             <label style={{gridColumn:'auto',minWidth:0}}>
               <span>Request number <em className="po-required">*</em></span>
               <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
  <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
    REQ-{new Date().getFullYear()}-
  </span>

  <input
    type="text"
    required
    autoComplete="off"
    inputMode="numeric"
    maxLength={4}
    pattern="[0-9]{4}"
    placeholder="0000"
    value={requestNumber}
    onChange={e =>
      setRequestNumber(
        e.target.value.replace(/\D/g, '').slice(0, 4)
      )
    }
  />
</div>
             </label>
             <section style={{gridColumn:'1 / -1',border:'1px dashed #94a3b8',borderRadius:10,padding:14,display:'grid',gap:8}}><b><FolderOpen size={17}/> Customer Reference Files <em className="po-required">*</em></b><small>At least 1 file required · Max. 10 files · 100 MB each</small><input type="file" multiple onChange={e=>{const files=[...referenceFiles,...Array.from(e.target.files||[])];if(files.length>10||files.some(f=>f.size>100*1024*1024)){setError('Maximum 10 reference files, 100 MB each');return;}setReferenceFiles(files);e.target.value='';}}/>{referenceFiles.map((f,i)=><div key={i} style={{display:'flex',justifyContent:'space-between',gap:8}}><span>{f.name} · {(f.size/1024/1024).toFixed(2)} MB</span><button type="button" onClick={()=>setReferenceFiles(old=>old.filter((_,j)=>j!==i))}>Remove</button></div>)}</section><div className="po-products-head"><h4>Products &amp; assignments</h4><small>{products.length} product(s)</small></div>
             {products.map((p, i) => {
               const change = (key: keyof Product, value: string) => setProducts(old => old.map((x, j) => j === i ? { ...x, [key]: value } : x));
               return <div className="po-product" key={i}>
                 <div className="po-product-head"><span>Product {String(i + 1).padStart(2, '0')}</span>
                   {products.length > 1 && <button type="button" className="po-remove" aria-label={`Remove product ${i + 1}`} onClick={() => setProducts(old => old.filter((_, j) => j !== i))}><X size={15}/> Remove</button>}
                 </div>
                 <label><span>Product name <em className="po-required">*</em></span>
                   <input required placeholder="Enter product name" value={p.product} onChange={e => change('product', e.target.value)} />
                 </label>
                 <div className="po-method-field"><span id={`po-method-${i}`}>Printing method <em className="po-required">*</em></span>
                   <div className="po-methods" role="group" aria-labelledby={`po-method-${i}`}>
                     {([['OP', 'Offset (OP)'], ['DP', 'Digital (DP)'], ['WL', 'Woven (WL)']]).map(([value, label]) => <button type="button" key={value} aria-pressed={p.method === value} className={p.method === value ? 'chosen' : ''} onClick={() => change('method', value)}>{label}</button>)}
                   </div>
                 </div>
                 <div className="po-assignment-grid">
                   {(['designer_id', 'reviewer_id'] as const).map(key => <label key={key}>
                     <span>{key === 'designer_id' ? 'Designer' : 'Assigned approver'} <em className="po-required">*</em></span>
                     <select required value={p[key]} onChange={e => change(key, e.target.value)}>
                       <option value="">{key === 'designer_id' ? 'Select designer' : 'Select reviewer'}</option>
                       {employees.filter(x => String(x.id) !== String(key === 'designer_id' ? p.reviewer_id : p.designer_id)).map(x => <option key={x.id} value={x.id}>{x.first_name} {x.last_name || ''}</option>)}
                     </select>
                   </label>)}
                 </div>
               </div>;
             })}
             <button type="button" onClick={() => setProducts(old => [...old, blank()])}><Plus size={16}/> Add product</button>
           </fieldset>
           <div className="po-dialog-footer"><small className="po-required-note"><em className="po-required">*</em> Required fields</small><button type="button" disabled={busy} onClick={() => setShow(false)}>Cancel</button><button type="submit" className="po-primary" disabled={busy || !formValid}>{busy ? 'Saving…' : 'Save request'}</button></div>

        </form></div>

      )}

      <div className="po-search po-v2-toolbar"><Search size={18}/>

        <input
          placeholder="Search request, customer or product"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />

        <select aria-label="Responsible designer" value={ownerFilter} onChange={e=>setOwnerFilter(e.target.value)}><option value="all">All responsible designers</option>{employees.map(e=><option key={e.id} value={String(e.id)}>{e.first_name} {e.last_name}</option>)}</select>
        <div className="po-v2-view"><button type="button" aria-pressed={viewMode==='list'} onClick={()=>setViewMode('list')}>List</button><button type="button" aria-pressed={viewMode==='board'} onClick={()=>setViewMode('board')}>Board</button></div>
        <button
          disabled={busy}
          onClick={() => void load().catch(() => {})}
        >
          <RefreshCw size={16}/> Refresh
        </button>

      </div>

      <div className="po-workspace">

        <div className="po-table-wrap"><div className="po-table-head"><b>Requests · {visible.length}</b><div style={{display:'flex',gap:8}}><select aria-label="Filter stage" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All stages</option>{Object.entries(stages).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><select aria-label="Sort requests" value={sort} onChange={e=>setSort(e.target.value as typeof sort)}><option value="recent">Newest first</option><option value="customer">Customer A–Z</option><option value="product">Product A–Z</option></select></div></div><table className="po-table" hidden={viewMode!=='list'}><thead><tr>{['Request No.','Product Name','Customer Name','Responsible designer','Method','Stage','Revision','Actions'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{[...visible].sort((a,b)=>sort==='recent'?0:a[sort].localeCompare(b[sort])).map(r=><tr key={r.id} {...reads.attrs(r)} tabIndex={0} aria-label={`Open ${r.request_number} ${r.product}`} onClick={()=>{if(!syncing)void openRequest(r.id)}} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();if(!syncing)void openRequest(r.id)}}} className={opened&&item?.id===r.id?'chosen':''}><td title={r.request_number}>
  {r.request_number}
</td><td><strong>{r.product}</strong></td><td>{r.customer}</td><td>{name(r.responsible_employee_id||r.designer_id,r.responsible_employee_id&&r.responsible_employee_id!==r.designer_id?undefined:r.designer_name)}</td><td>{r.method}</td><td>{r.stage==='internal_review'?<div style={{display:'grid',gap:4,justifyItems:'start'}}><span className="po-record-status" data-stage="internal_review" style={{background:'#fff1f2',color:'#be123c'}}>{String(r.reviewer_id)===String(user.employeeId||'')&&String(r.designer_id)!==String(user.employeeId||'')?'Your approval required':'Waiting for approval'}</span><small style={{color:'#475569'}}>Approver: {name(r.reviewer_id,r.reviewer_name)}</small></div>:<span className="po-record-status" data-stage={displayStage(r)}>{stages[displayStage(r)]}</span>}</td><td>A{r.revision}</td><td onClick={e=>e.stopPropagation()}>{(admin|| (String(r.designer_id)===String(user.employeeId||'') && r.stage!=='artwork_approved'))&&<button type="button" className="po-trash" title="Delete request or product" aria-label={`Delete ${r.product}`} disabled={busy} onClick={()=>setDeleteTarget({row:r,scope:'product'})}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><g className="po-trash-lid"><path d="M3 6h18M9 6V3h6v3"/></g><path d="M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg></button>}</td></tr>)}</tbody></table>{viewMode==='board'&&<div className="po-v2-board">{Object.entries(stages).filter(([key])=>filter==='all'||filter===key).map(([key,label])=><section key={key} className="po-v2-lane"><header>{label}<span>{visible.filter(r=>displayStage(r)===key).length}</span></header>{visible.filter(r=>displayStage(r)===key).map(r=><button key={r.id} {...reads.attrs(r)} type="button" className="po-v2-job" disabled={syncing} onClick={()=>void openRequest(r.id)}><small>{r.request_number} · A{r.revision}</small><strong>{r.product}</strong><small>{r.customer}</small><span>{name(r.responsible_employee_id||r.designer_id)}</span>{r.stage==='internal_review'&&<span style={{color:'#be123c',fontWeight:600}}>{String(r.reviewer_id)===String(user.employeeId||'')&&String(r.designer_id)!==String(user.employeeId||'')?'Your approval required':'Waiting for approval'} · {name(r.reviewer_id,r.reviewer_name)}</span>}</button>)}</section>)}</div>}{!visible.length&&<p>No requests found.</p>}</div>
        {deleteTarget&&<div className="po-overlay"><div className="po-form po-delete-dialog" role="dialog" aria-modal="true" aria-label="Delete request"><h3>Delete request?</h3><p>{deleteTarget.row.request_number} · {deleteTarget.row.product}</p><label>Scope <select value={deleteTarget.scope} onChange={e=>setDeleteTarget({...deleteTarget,scope:e.target.value})}><option value="product">Selected product</option>{admin&&<option value="request">Entire customer request</option>}</select></label><p>Removed from active requests. Audit records and files retained.</p><div className="po-dialog-footer"><button disabled={busy} onClick={()=>setDeleteTarget(null)}>Cancel</button><button disabled={busy} className="po-primary" onClick={()=>void run(async()=>{const url=root+'/'+encodeURIComponent(deleteTarget.row.id)+'?scope='+encodeURIComponent(deleteTarget.scope);let r=await fetch(url,{method:'DELETE',headers:authHeaders()});if(r.status===409){const result=await r.clone().json().catch(()=>({}));if(result.code==='CONFIRM_APPROVED_DELETE'){if(!window.confirm('This selection contains approved artwork or samples. Remove from active requests? Existing files, audit history and linked records will be retained.'))return;r=await fetch(url+'&confirm=true',{method:'DELETE',headers:authHeaders()});}}if(!r.ok)throw Error((await r.json().catch(()=>({}))).message||'Delete failed');setDeleteTarget(null);setOpened(false);})}>Delete</button></div>{error&&<p className="po-error">{error}</p>}</div></div>}
        {handover&&item&&createPortal(<div className="handover-overlay" style={{position:"fixed",inset:0,zIndex:2147483647,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(15,23,42,.55)"}}><style>{`
.handover-overlay { padding: 20px; box-sizing: border-box; color-scheme: light; }
.handover-dialog { box-sizing: border-box; width: min(100%, 520px); max-height: calc(100dvh - 40px); overflow: auto; background: #fff; color: #172033; border: 1px solid #e2e8f0; border-radius: 16px; padding: 24px; box-shadow: 0 24px 80px rgba(15,23,42,.28); font: 14px/1.5 system-ui, sans-serif; text-align: left; }
.handover-dialog h3 { margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #172033; }
.handover-dialog p { margin: 0 0 16px; color: #475569; }
.handover-dialog label { display: flex; flex-direction: column; gap: 6px; margin: 0 0 16px; font-weight: 600; color: #334155; }
.handover-dialog input, .handover-dialog select { box-sizing: border-box; width: 100%; min-height: 42px; padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #172033; font: inherit; font-weight: 400; }
.handover-dialog input:focus, .handover-dialog select:focus { outline: 2px solid #fda4af; outline-offset: 1px; border-color: #be123c; }
.handover-footer { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; border-top: 1px solid #e2e8f0; padding-top: 16px; }
.handover-dialog button { padding: 10px 14px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #334155; font: inherit; font-weight: 600; cursor: pointer; }
.handover-dialog button:hover:not(:disabled) { background: #fff1f2; }
.handover-dialog button.handover-primary { background: #be123c; border-color: #be123c; color: #fff; }
.handover-dialog button.handover-primary:hover:not(:disabled) { background: #9f1239; }
.handover-dialog button:disabled { opacity: .5; cursor: not-allowed; }
.handover-dialog .handover-error { color: #be123c; margin: 12px 0; }
`}</style><section className="handover-dialog" aria-labelledby="handover-title" role="dialog" aria-modal="true"><h3 id="handover-title">Continue or hand over job?</h3><p>Current responsible designer: {name(item.responsible_employee_id||item.designer_id)}</p><label>Handover to<select value={handoverTo} onChange={e=>setHandoverTo(e.target.value)}><option value="">Select employee</option>{employees.filter(e=>String(e.id)!==String(item.responsible_employee_id||item.designer_id)).map(e=><option key={e.id} value={e.id}>{e.first_name} {e.last_name}</option>)}</select></label><label>Reason<input value={handoverReason} onChange={e=>setHandoverReason(e.target.value)}/></label><div className="handover-footer"><button onClick={continueJob}>Continue myself</button><button onClick={()=>{setHandover(false);setOpened(false)}}>Keep pending</button><button className="handover-primary" disabled={busy||!handoverTo||!handoverReason.trim()} onClick={()=>void run(async()=>{const r=await fetch(root+'/'+item.id+'/handover',{method:'POST',headers:{...authHeaders(),'Content-Type':'application/json'},body:JSON.stringify({employee_id:handoverTo,reason:handoverReason,revision:item.revision})});if(!r.ok)throw Error((await r.json()).message);setHandover(false);setOpened(false);})}>Confirm handover</button></div>{error&&<p className="handover-error">{error}</p>}</section></div>,document.body)}
{opened&&item&&<div className="po-overlay po-detail-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)closeRequest()}}><section className="po-detail-modal po-executive" role="dialog" aria-modal="true" aria-label="Request workspace"><header className="po-detail-modal-head"><div className="po-artwork-header-info"><small className="po-executive-kicker">ARTWORK STUDIO</small><div className="po-artwork-header-grid">{[
  ['Request number', item.request_number],
  ['Product name', item.product],
  ['Customer name', item.customer],
  ['Method', item.method],
  ['Revision', `A${item.revision}`],
  ['Created by', item.created_by || 'Unknown']
].map(([label, value], index) => <div className={`po-artwork-header-field${index === 0 || index === 4 ? ' po-artwork-header-accent' : ''}`} key={label}><small>{label}</small><strong title={String(value ?? '')}>{value}</strong></div>)}</div></div><div className="po-executive-head-actions">{(admin||String(user.employeeId||'')===String(item.stage==='artwork_approved'?(item.responsible_employee_id||item.designer_id):item.designer_id))&&<JobInstructions key={"artwork:"+item.id} scope="artwork" jobId={String(item.id)} admin={admin} eager disabled={busy}/>} {item.stage==='artwork_approved'&&<span className="po-executive-approved"><CheckCircle2 size={15}/> Approved</span>}<button type="button" autoFocus aria-label="Close workspace" disabled={busy} onClick={closeRequest}><X size={20}/></button></div></header><article>{error&&<p role="alert" className="po-error">{error}</p>}

          {item ? (

            <>

              <div className="po-flow" style={{gridTemplateColumns:"repeat(6,minmax(0,1fr))"}}>

                {Object.entries(stages).map(([k, v], i) => (

                  <span
                    key={k}
                    className={item.stage==='artwork_approved' ? 'po-approved' : Object.keys(stages).indexOf(displayStage(item)) > i ? 'po-done' : displayStage(item) === k ? 'chosen' : ''}
                  >
                    <i>{item.stage==='artwork_approved'||Object.keys(stages).indexOf(displayStage(item)) > i ? <CheckCircle2 size={16}/> : i+1}</i>{v}
                  </span>

                ))}

              </div>

              <div className="po-assignment-bar"><div><span className="po-role-icon"><PenTool size={22}/></span><section><small>Designed by</small><b>{name(item.designer_id, item.designer_name)}</b></section></div><div><span className="po-role-icon"><ShieldCheck size={22}/></span><section><small>{['customer_review','artwork_approved'].includes(item.stage) ? 'Approved by' : 'Assigned approver'}</small><b>{name(item.reviewer_id, item.reviewer_name)}</b></section></div>
              {item.stage==='artwork_approved'&&<div className="po-executive-owner"><section><small>Responsible designer</small><b>{name(item.responsible_employee_id||item.designer_id)}</b></section>{canHandover(item)&&<button type="button" className="po-primary" onClick={()=>{setResumeSample(false);showHandover();}}>Handover / Reassign</button>}</div>}</div>{item.instructions?.trim() && <p className="po-instructions"><b>Customer instructions:</b> {item.instructions}</p>}
              <nav className="po-detail-tabs" aria-label="Request sections">{(['documents','activity'] as const).map(t=><button key={t} type="button" aria-pressed={detailTab===t} className={detailTab===t?'chosen':''} onClick={()=>setDetailTab(t)}>{t==='documents'?<FolderOpen size={17}/>:<History size={17}/>} {t[0].toUpperCase()+t.slice(1)}</button>)}</nav>
              <div className="po-executive-body" data-approved={item.stage==='artwork_approved'&&detailTab==='documents'}><div className="po-executive-docs"><ArtworkStudio decisionHost={decisionHost} key={`${item.id}:${item.revision}:${current}`} item={{...item,stage:item.stage==='customer_review'&&current==='ready_to_send'?current:item.stage}} user={user} view={detailTab} onSampleRequired={()=>{setSampleProduct(String(item.id));setOpened(false);setWorkspace('samples');void load();}} />
              {detailTab==='documents' && item.reference?.trim() && <p className="po-instructions"><b>Reference:</b> {item.reference}</p>}
              </div><div className="po-executive-side">{detailTab==='documents' && ['customer_review','artwork_approved'].includes(item.stage) && <section className="po-executive-communication" data-approved={item.stage==='artwork_approved'}>
 <div className="po-comm-heading"><b>Customer communication</b><small>{current==='ready_to_send'?'Ready to send':current==='awaiting_response'?'Awaiting response':`A${item.revision}`}</small></div>
 {tracking?.sent && <span className="po-comm-record">Sent: {stamp(tracking.sent.created_at)} · {tracking.sent.actor} · {tracking.sent.note}</span>}
 {tracking?.received && <span className="po-comm-record">Response: {tracking.received.action.endsWith('approved')?'Approved':'Correction requested'} · {stamp(tracking.received.created_at)} · {tracking.received.actor} · {tracking.received.note}</span>}
 {current==='awaiting_response' && tracking?.sent && <small>Waiting: {Math.max(0,Math.floor((Date.now()-new Date(tracking.sent.created_at).getTime())/3600000))} hours</small>}
 <div className="po-comm-controls">
 {current==='ready_to_send' && actions.includes('sent') && <label className="po-comm-check"><input type="checkbox" checked={sentChecked} onChange={e=>setSentChecked(e.target.checked)}/> <span>Sent to customer</span></label>}
 {sentChecked && actions.includes('sent') && <label className="po-comm-method">Sent via <select value={method} onChange={e=>setMethod(e.target.value)}><option>WhatsApp</option><option>Email</option><option>Other</option></select></label>}
 {current==='awaiting_response' && !admin && String(item.designer_id)===String(user.employeeId||'') && <label className="po-comm-check"><input type="checkbox" checked={receivedChecked} onChange={e=>setReceivedChecked(e.target.checked)}/> <span>Response received from customer</span></label>}
 {current==='awaiting_response' && receivedChecked && <label className="po-comm-method">Customer response <select value={response} onChange={e=>setResponse(e.target.value)}><option value="">Select decision</option><option value="received_approved">Approved</option><option value="received_correction">Correction requested</option></select></label>}
 </div>
 </section>}</div></div>
 {detailTab==='documents' && actions.length > 0 && (item.stage!=='customer_review'||current==='response_received'||(current==='ready_to_send'?sentChecked:receivedChecked)) && (

                <>

                  <div className="po-action-panel"><textarea
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder={actions.every(a=>a==='correct'||a==='received_correction')?'Correction details (required)':'Comments (optional; required for correction)'}
                  />

                  <div className="po-action-buttons">{actions.map(a => (

                    <button
                      key={a}
                      className={a==='correct'||a==='received_correction'?'po-action-secondary':'po-primary'}
                      disabled={busy || (!note.trim() && !['submit','approve','sent','received_approved'].includes(a))}
                      onClick={() =>

                        void run(async () => {

                          await api(`/${item.id}/action`, {
                            action: a,
                            method,
                            note,
                            revision: item.revision,
                            stage: item.stage
                          });

                          setNote('');

                        })

                      }
                    >

                      {a === 'sent' ? 'Mark as sent' : a==='received_approved' ? 'Confirm artwork approval' : a==='received_correction' ? 'Return for correction' : a === 'correct'
                        ? 'Request correction'
                        : a === 'submit'
                          ? 'Submit for review'
                          : 'Approve'}

                    </button>

                  ))}</div></div>

                </>

              )}

              {detailTab==='activity' && <><h4 className="po-history-title"><Clock size={16}/> Activity history</h4>

              {item.events.filter(e=>e.action!=='file_deleted').map(e => (

                <div className="po-event" key={e.id}>

                  <b>
                    {e.action.replace(/[:_]/g, ' ')} · <span style={{display:'inline-block',whiteSpace:'nowrap'}}>A{e.revision}<ActivityDecisionBadge scope="artwork" action={e.action}/></span>
                  </b>

                  <p>{e.note}</p>

                  <small>
                    {e.actor} · {' '}
                    {new Date(e.created_at)
                      .toLocaleString('en-IN')}
                  </small>

                </div>

              ))}</>}

            </>

          ) : (

            <div className="po-empty"><ClipboardList size={34}/><p>Select a request to view details.</p></div>

          )}

        </article><div className="po-executive-footer" ref={setDecisionHost}/></section></div>}

      </div>

      </>}
    </div>
  );
}
