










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
  user
}: {
  user: {
    role: string;
    employeeId?: string | null;
  };
}) {

  const admin = user.role === 'admin';
  
const [workspace, setWorkspace] = useState<
  'artwork' | 'samples' | 'library'
>(() =>
  new URLSearchParams(window.location.search)
    .get('workspace') === 'master-library'
    ? 'library'
    : 'artwork'
);


  const [referenceFiles,setReferenceFiles]=useState<File[]>([]);
  const [shared,setShared]=useState<Array<{id:string;product:string;customer:string;reference:string;instructions:string;created_by:string;created_at:string}>>([]);
  const [sharedId,setSharedId]=useState('');
  const [rows, setRows] = useState<Entry[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState('');
  const [show, setShow] = useState(false);
  const [customer, setCustomer] = useState('');
  const [reference, setReference] = useState('');
  const [instructions, setInstructions] = useState('');
  const [products, setProducts] = useState<Product[]>([blank()]);
  const [note, setNote] = useState('');
  const [method,setMethod]=useState('WhatsApp');
  const [response,setResponse]=useState('received_approved');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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
    } catch (e) {
      if (version === requestVersion.current) setError(String(e));
      throw e;
    }
  };

  useEffect(() => {
    void load().catch(() => {});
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
      await load();
      setSelected(id);
      setDetailTab('documents');
      setNote('');
      setOpened(true);
    } catch { /* load reports the error */ }
    finally { setSyncing(false); }
  };

  const visible = rows.filter(r =>
    (filter === 'all' || displayStage(r) === filter) &&
    `${r.customer} ${r.product} ${r.request_number}`
      .toLowerCase()
      .includes(query.toLowerCase())
  );

  const item =
    rows.find(r => r.id === selected);

  useEffect(() => { setNote(''); }, [item?.id, item?.revision, item?.stage, item ? displayStage(item) : '']);
  useEffect(() => {
    if (!show && !opened && !deleteTarget) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) { if (deleteTarget) setDeleteTarget(null); else if (show) setShow(false); else setOpened(false); } };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [show, opened, deleteTarget, busy]);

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

  const formValid = Boolean(customer.trim()) && products.every(p =>
    p.product.trim() && ['OP', 'DP', 'WL'].includes(p.method) &&
    p.designer_id && p.reviewer_id && p.designer_id !== p.reviewer_id
  );

  const tracking = item ? communication(item) : undefined;
  const current = item ? displayStage(item) : '';
  const actions = !item || admin ? [] :
    item.stage==='artwork' && String(item.designer_id)===String(user.employeeId||'') ? ['submit'] :
    item.stage==='internal_review' && String(item.reviewer_id)===String(user.employeeId||'') && String(item.designer_id)!==String(user.employeeId||'') ? ['approve','correct'] :
    item.stage==='customer_review' && String(item.designer_id)===String(user.employeeId||'') ?
      current==='ready_to_send'?['sent']:current==='awaiting_response'?[response]:[tracking?.received?.action==='customer_review:received_approved'?'approve':'correct'] : [];

  return (
    <div className="preorder">

      <header className="po-header">
        <div>
          <small>PRE-ORDER MANAGEMENT</small>
          <h2>Pre-Order Controller</h2>
          <p>
            Customer requirements, artwork revisions
            and approvals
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

      <div className="ds-switch"><button className={workspace==='artwork'?'chosen':''} onClick={()=>setWorkspace('artwork')}><PenTool size={17}/> Artwork requests</button><button className={workspace==='samples'?'chosen':''} onClick={()=>setWorkspace('samples')}><Layers size={17}/> Digital samples</button><button className={workspace==='library'?'chosen':''} onClick={()=>setWorkspace('library')}><FolderOpen size={17}/> Order Library</button></div>
      {workspace==='library' ? <MasterLibrary/> : workspace==='samples' ? <DigitalSampleStudio user={user} products={rows} employees={employees} onChange={load}/> : <>
      {!admin&&shared.length>0&&<section style={{border:'1px solid #cbd5e1',borderRadius:12,padding:14,marginBottom:12}}><b>Shared customer references · {shared.length}</b><p>Reference access only. Review tasks appear after submission.</p>{shared.map(r=><button key={r.id} type="button" onClick={()=>setSharedId(r.id)} style={{margin:4}}><FolderOpen size={16}/> {r.customer} · {r.product}</button>)}</section>}
      {sharedId&&shared.find(r=>r.id===sharedId)&&<div className="po-overlay"><section className="po-detail-modal" role="dialog" aria-modal="true"><header className="po-detail-modal-head"><h3>Customer references</h3><button onClick={()=>setSharedId('')}><X size={20}/></button></header><article>{shared.filter(r=>r.id===sharedId).map(r=><div key={r.id}><h4>{r.customer} · {r.product}</h4><p>Created by {r.created_by||'Unknown'} · {stamp(r.created_at)}</p><p>{r.instructions}</p><p>{r.reference}</p><ArtworkStudio item={{id:r.id,revision:1,stage:'reference_only',designer_id:'',reviewer_id:String(user.employeeId||'')}} user={user}/></div>)}</article></section></div>}
      <div className="po-metrics" style={{gridTemplateColumns:"repeat(auto-fit,minmax(125px,1fr))"}}>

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
            <small>{label}</small>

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
              setReference('');
              setInstructions('');
              setProducts([blank()]);

            });
          }}
        >

          <div className="po-dialog-head"><div><h3 id="po-dialog-title">New customer request</h3><p>Record requirements and assign independent verification.</p></div><button type="button" aria-label="Close" disabled={busy} onClick={() => setShow(false)}><X size={20}/></button></div>
          {error && <p role="alert" className="po-error">{error}</p>}
           <fieldset disabled={busy} className="po-fields">
             <label><span>Customer name <em className="po-required">*</em></span>
               <input autoFocus required placeholder="Enter customer name" value={customer} onChange={e => setCustomer(e.target.value)} />
             </label>
             <label>Reference / sample location
               <input placeholder="Enter reference or sample location" value={reference} onChange={e => setReference(e.target.value)} />
             </label>
             <label>Customer instructions
               <textarea rows={2} placeholder="Enter special requirements or instructions" value={instructions} onChange={e => setInstructions(e.target.value)} />
             </label>
             <section style={{gridColumn:'1 / -1',border:'1px dashed #94a3b8',borderRadius:10,padding:14,display:'grid',gap:8}}><b><FolderOpen size={17}/> Customer Reference Files</b><small>Shared with assigned designers and approvers · Up to 10 files, 100 MB each</small><input type="file" multiple onChange={e=>{const files=[...referenceFiles,...Array.from(e.target.files||[])];if(files.length>10||files.some(f=>f.size>100*1024*1024)){setError('Maximum 10 reference files, 100 MB each');return;}setReferenceFiles(files);e.target.value='';}}/>{referenceFiles.map((f,i)=><div key={i} style={{display:'flex',justifyContent:'space-between',gap:8}}><span>{f.name} · {(f.size/1024/1024).toFixed(2)} MB</span><button type="button" onClick={()=>setReferenceFiles(old=>old.filter((_,j)=>j!==i))}>Remove</button></div>)}</section><div className="po-products-head"><h4>Products &amp; assignments</h4><small>{products.length} product(s)</small></div>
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

      <div className="po-search"><Search size={18}/>

        <input
          placeholder="Search request, customer or product"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />

        <button
          disabled={busy}
          onClick={() => void load().catch(() => {})}
        >
          <RefreshCw size={16}/> Refresh
        </button>

      </div>

      <div className="po-workspace">

        <div className="po-table-wrap"><div className="po-table-head"><b>Requests · {visible.length}</b><div style={{display:'flex',gap:8}}><select aria-label="Filter stage" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All stages</option>{Object.entries(stages).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><select aria-label="Sort requests" value={sort} onChange={e=>setSort(e.target.value as typeof sort)}><option value="recent">Newest first</option><option value="customer">Customer A–Z</option><option value="product">Product A–Z</option></select></div></div><table className="po-table"><thead><tr>{['Request','Customer','Product','Method','Stage','Revision','Actions'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{[...visible].sort((a,b)=>sort==='recent'?0:a[sort].localeCompare(b[sort])).map(r=><tr key={r.id} tabIndex={0} aria-label={`Open ${r.request_number} ${r.product}`} onClick={()=>{if(!syncing)void openRequest(r.id)}} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();if(!syncing)void openRequest(r.id)}}} className={opened&&item?.id===r.id?'chosen':''}><td>{r.request_number}</td><td>{r.customer}</td><td><strong>{r.product}</strong></td><td>{r.method}</td><td><span className="po-record-status" data-stage={displayStage(r)}>{stages[displayStage(r)]}</span></td><td>A{r.revision}</td><td onClick={e=>e.stopPropagation()}>{(admin|| (String(r.designer_id)===String(user.employeeId||'') && r.stage!=='artwork_approved'))&&<button type="button" className="po-trash" title="Delete request or product" aria-label={`Delete ${r.product}`} disabled={busy} onClick={()=>setDeleteTarget({row:r,scope:'product'})}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><g className="po-trash-lid"><path d="M3 6h18M9 6V3h6v3"/></g><path d="M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg></button>}</td></tr>)}</tbody></table>{!visible.length&&<p>No requests found.</p>}</div>
        {deleteTarget&&<div className="po-overlay"><div className="po-form po-delete-dialog" role="dialog" aria-modal="true" aria-label="Delete request"><h3>Delete request?</h3><p>{deleteTarget.row.request_number} · {deleteTarget.row.product}</p><label>Scope <select value={deleteTarget.scope} onChange={e=>setDeleteTarget({...deleteTarget,scope:e.target.value})}><option value="product">Selected product</option>{admin&&<option value="request">Entire customer request</option>}</select></label><p>Removed from active requests. Audit records and files retained.</p><div className="po-dialog-footer"><button disabled={busy} onClick={()=>setDeleteTarget(null)}>Cancel</button><button disabled={busy} className="po-primary" onClick={()=>void run(async()=>{const url=root+'/'+encodeURIComponent(deleteTarget.row.id)+'?scope='+encodeURIComponent(deleteTarget.scope);let r=await fetch(url,{method:'DELETE',headers:authHeaders()});if(r.status===409){const result=await r.clone().json().catch(()=>({}));if(result.code==='CONFIRM_APPROVED_DELETE'){if(!window.confirm('This selection contains approved artwork or samples. Remove from active requests? Existing files, audit history and linked records will be retained.'))return;r=await fetch(url+'&confirm=true',{method:'DELETE',headers:authHeaders()});}}if(!r.ok)throw Error((await r.json().catch(()=>({}))).message||'Delete failed');setDeleteTarget(null);setOpened(false);})}>Delete</button></div>{error&&<p className="po-error">{error}</p>}</div></div>}
        {opened&&item&&<div className="po-overlay po-detail-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setOpened(false)}}><section className="po-detail-modal" role="dialog" aria-modal="true" aria-label="Request workspace"><header className="po-detail-modal-head"><div><h3>{item.product} — {item.customer}</h3><small>{item.request_number} · {item.method} · A{item.revision} · Created by {item.created_by || 'Unknown'}</small></div><button type="button" autoFocus aria-label="Close workspace" disabled={busy} onClick={()=>setOpened(false)}><X size={20}/></button></header><article>{error&&<p role="alert" className="po-error">{error}</p>}

          {item ? (

            <>

              <div className="po-flow" style={{gridTemplateColumns:"repeat(6,minmax(0,1fr))"}}>

                {Object.entries(stages).map(([k, v], i) => (

                  <span
                    key={k}
                    className={Object.keys(stages).indexOf(displayStage(item)) > i ? 'po-done' : displayStage(item) === k ? 'chosen' : ''}
                  >
                    <i>{Object.keys(stages).indexOf(displayStage(item)) > i ? <CheckCircle2 size={16}/> : i+1}</i>{v}
                  </span>

                ))}

              </div>

              <div className="po-assignment-bar"><div><span className="po-role-icon"><PenTool size={22}/></span><section><small>Designed by</small><b>{name(item.designer_id, item.designer_name)}</b></section></div><div><span className="po-role-icon"><ShieldCheck size={22}/></span><section><small>{['customer_review','artwork_approved'].includes(item.stage) ? 'Approved by' : 'Assigned approver'}</small><b>{name(item.reviewer_id, item.reviewer_name)}</b></section></div></div>
              {item.instructions?.trim() && <p className="po-instructions"><b>Customer instructions:</b> {item.instructions}</p>}
              <nav className="po-detail-tabs" aria-label="Request sections">{(['documents','activity'] as const).map(t=><button key={t} type="button" aria-pressed={detailTab===t} className={detailTab===t?'chosen':''} onClick={()=>setDetailTab(t)}>{t==='documents'?<FolderOpen size={17}/>:<History size={17}/>} {t[0].toUpperCase()+t.slice(1)}</button>)}</nav>
              <ArtworkStudio key={`${item.id}:${item.revision}:${current}`} item={{...item,stage:item.stage==='customer_review'&&current!=='response_received'?current:item.stage}} user={user} view={detailTab} />
              {detailTab==='documents' && item.reference?.trim() && <p className="po-instructions"><b>Reference:</b> {item.reference}</p>}
              {detailTab==='documents' && ['customer_review','artwork_approved'].includes(item.stage) && <section style={{border:'1px solid #e2e8f0',borderRadius:10,padding:14,margin:'12px 0',display:'grid',gap:8}}>
 <b>Customer communication · A{item.revision}</b>
 <span>Sent: {tracking?.sent ? `${stamp(tracking.sent.created_at)} · ${tracking.sent.actor} · ${tracking.sent.note}` : 'Not recorded'}</span>
 <span>Response: {tracking?.received ? `${tracking.received.action.endsWith('approved')?'Approved':'Correction requested'} · ${stamp(tracking.received.created_at)} · ${tracking.received.actor} · ${tracking.received.note}` : 'Not recorded'}</span>
 {current==='awaiting_response' && tracking?.sent && <small>Waiting: {Math.max(0,Math.floor((Date.now()-new Date(tracking.sent.created_at).getTime())/3600000))} hours</small>}
 {actions.includes('sent') && <label>Sent via <select value={method} onChange={e=>setMethod(e.target.value)}><option>WhatsApp</option><option>Email</option><option>Other</option></select></label>}
 {current==='awaiting_response' && actions.length>0 && <label>Customer response <select value={response} onChange={e=>setResponse(e.target.value)}><option value="received_approved">Approved</option><option value="received_correction">Correction requested</option></select></label>}
 </section>}
 {detailTab==='documents' && actions.length > 0 && (

                <>

                  <textarea
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder="Artwork file reference, approval evidence or correction details (required)"
                  />

                  {actions.map(a => (

                    <button
                      key={a}
                      disabled={busy || !note.trim()}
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

                      {a === 'sent' ? 'Mark as sent' : a.startsWith('received_') ? 'Mark response received' : a === 'correct'
                        ? 'Request correction'
                        : a === 'submit'
                          ? 'Submit for review'
                          : 'Approve'}

                    </button>

                  ))}

                </>

              )}

              {detailTab==='activity' && <><h4 className="po-history-title"><Clock size={16}/> Activity history</h4>

              {item.events.filter(e=>e.action!=='file_deleted').map(e => (

                <div className="po-event" key={e.id}>

                  <b>
                    {e.action.replace(/[:_]/g, ' ')} · A{e.revision}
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

        </article></section></div>}

      </div>

      </>}
    </div>
  );
}



