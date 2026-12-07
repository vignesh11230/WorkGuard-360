








import {useEffect,useState} from 'react';
import {authHeaders} from '../utils/auth';
import './ArtworkStudio.css';
const fields=[['customer_requirements','Customer requirements followed'],['dimensions','Dimensions verified'],['text_spelling','Text and spelling checked'],['logo_colours','Logo and colours verified'],['finishing_positions','Cutting, folding and hole positions checked'],['source_preview_match','Source and PDF revision matched']] as const;
type Checks=Record<string,boolean>;
type Doc={id:string;revision:number;file_type:string;original_name:string;file_size:number;uploaded_by:string};
type Studio={files:Doc[];checks:(Checks & {revision:number})[];reviews:(Checks & {revision:number})[]};
type Item={id:string;revision:number;stage:string;designer_id:string;reviewer_id:string};
const labels:Record<string,string>={customer_reference:'Customer reference',artwork_source:'Source artwork',artwork_preview:'PDF preview',approval_evidence:'Customer approval evidence'};
const empty=()=>Object.fromEntries(fields.map(([k])=>[k,false]));
export default function ArtworkStudio({item,user}:{item:Item;user:{role:string;employeeId?:string|null}}){
 const root=`/api/pre-order/${encodeURIComponent(item.id)}`;
 const designer=item.stage==='artwork'&&String(user.employeeId||'')===String(item.designer_id);
 const reviewer=item.stage==='internal_review'&&String(user.employeeId||'')===String(item.reviewer_id)&&item.designer_id!==item.reviewer_id;
 const types=[...(designer?['artwork_source','artwork_preview']:[]),...(user.role==='admin'&&item.stage==='artwork'?['customer_reference']:[]),...(user.role==='admin'&&item.stage==='customer_review'?['approval_evidence']:[])];
 const [data,setData]=useState<Studio|null>(null),[checks,setChecks]=useState<Checks>(empty),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[history,setHistory]=useState(false);
 async function request(path:string,body?:FormData|object){const multipart=body instanceof FormData;const r=await fetch(root+path,{method:body?'POST':'GET',headers:multipart||!body?authHeaders():authHeaders({'Content-Type':'application/json'}),...(body?{body:multipart?body:JSON.stringify(body)}:{})});if(!r.ok){const e=await r.json().catch(()=>null);throw Error(e?.message||`Request failed (${r.status})`);}return r.json();}
 async function load(){const d:Studio=await request('/studio');setData(d);const row=(reviewer?d.reviews:d.checks).find(x=>x.revision===item.revision);setChecks(Object.fromEntries(fields.map(([k])=>[k,row?.[k]===true])));}
 useEffect(()=>{setBusy(true);load().catch(e=>setError(String(e))).finally(()=>setBusy(false));},[root,item.revision,item.stage]);
 async function run(fn:()=>Promise<void>){setBusy(true);setError('');setMessage('');try{await fn();await load();setMessage('Saved successfully');}catch(e){setError(String(e));}finally{setBusy(false);}}
 async function download(f:Doc){setError('');try{const r=await fetch(root+'/files/'+encodeURIComponent(f.id),{headers:authHeaders()});if(!r.ok)throw Error(`Download failed (${r.status})`);const url=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=url;a.download=f.original_name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(String(e));}}
 const count=fields.filter(([k])=>checks[k]).length;
 return <section className="as-studio"><div className="as-head"><div><h4>Artwork Studio</h4><small>Revision V{item.revision} · Documents & verification</small></div><button type="button" disabled={busy} onClick={()=>void run(async()=>{})}>Refresh</button></div>
 {error&&<p role="alert" className="po-error">{error}</p>}{message&&<small role="status">{message}</small>}
 {types.length>0&&<div className="as-upload">{types.map(t=><label key={t}>{labels[t]}<input type="file" disabled={busy||!data} accept={t==='artwork_source'?'.cdr,.ai':t==='artwork_preview'?'.pdf':t==='approval_evidence'?'.pdf,.png,.jpg,.jpeg':'.pdf,.png,.jpg,.jpeg,.cdr,.ai'} onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(!f)return;void run(async()=>{if(f.size>100*1024*1024)throw Error('Maximum file size is 100 MB');const body=new FormData();body.append('file_type',t);body.append('revision',String(item.revision));body.append('file',f);await request('/files',body);});}}/></label>)}</div>}
 <div className="as-head"><b>Documents</b><button type="button" onClick={()=>setHistory(v=>!v)}>{history?'Current revision':'All revisions'}</button></div>
 {data?.files.filter(f=>history||f.revision===item.revision).map(f=><div className="as-file" key={f.id}><div><b>{f.original_name}</b><small>{labels[f.file_type]} · V{f.revision} · {(Number(f.file_size)/1024).toFixed(1)} KB · {f.uploaded_by}</small></div><button type="button" onClick={()=>void download(f)}>Download</button></div>)}
 {data&&!data.files.some(f=>history||f.revision===item.revision)&&<small>No documents uploaded for this view.</small>}
 {(designer||reviewer)&&<div className="as-checks"><div className="as-head"><b>{reviewer?'Independent review':'Designer self-check'}</b><small>{count}/6</small></div><progress max={6} value={count}/>{fields.map(([k,label])=><label key={k}><input type="checkbox" disabled={busy||!data} checked={!!checks[k]} onChange={e=>setChecks(old=>({...old,[k]:e.target.checked}))}/>{label}</label>)}<button type="button" className="po-primary" disabled={busy||!data} onClick={()=>void run(async()=>{await request('/checks',{revision:item.revision,checks});})}>Save checklist</button><small>Save all six checks before submitting or approving. New artwork uploads reset designer checks.</small></div>}
 {data&&!(designer||reviewer)&&<div className="as-summary">{[['Designer',data.checks],['Reviewer',data.reviews]].map(([label,rows])=>{const r=(rows as Studio['checks']).find(x=>x.revision===item.revision);return <small key={String(label)}>{String(label)} verification: {fields.filter(([k])=>r?.[k]===true).length}/6</small>;})}</div>}
 </section>;
}




