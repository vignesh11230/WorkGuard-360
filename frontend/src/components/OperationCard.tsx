import JobInstructions from "./JobInstructions";
import { getSavedUser } from "../utils/auth";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Activity, Building2, GitBranch, History, Pin, UserRound, ShieldCheck, ChevronDown, SlidersHorizontal, FileText } from "lucide-react";
import type { Task, Edge, HistoryEvent } from "./ProductionIntelligence";
import "./OperationCard.css";
import { authHeaders } from "../utils/auth";
type Employee = { id:string; first_name:string; last_name:string; employee_code:string };
async function request(path:string, body?:object) {
 const response=await fetch(` /api/production${path}`, {method:body?"PATCH":"GET",headers:authHeaders({"Content-Type":"application/json"}),body:body?JSON.stringify(body):undefined});
 const data=await response.json(); if(!response.ok) throw new Error(data.message||"Request failed"); return data;
}
const stages = ["blocked", "ready", "in_progress", "awaiting_approval", "needs_correction", "completed", "skipped"];
const label = (s:string) => s.replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());
export default function OperationCard({task,all,dependencies,events,actions,scope,admin=false,onUpdated,onRead}:{task:Task;all:Task[];dependencies:Edge[];events:HistoryEvent[];actions:ReactNode;scope:string;admin?:boolean;onUpdated?:()=>Promise<void>;onRead?:()=>void}) {
 const currentInstructions=(task as Task & {admin_instructions?:string|null}).admin_instructions||"";
 const [editing,setEditing]=useState(false);
 const [employees,setEmployees]=useState<Employee[]>([]);
 const [selected,setSelected]=useState(task.assigned_employee_id||"");
 const [instructions,setInstructions]=useState(currentInstructions);
 const [loading,setLoading]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const closed=["completed","skipped"].includes(task.status);
 const assignable=!closed&&task.status!=="awaiting_approval";
 useEffect(()=>{setSelected(task.assigned_employee_id||"");setInstructions(currentInstructions);},[task.id,task.assigned_employee_id,currentInstructions]);
 useEffect(()=>{if(!editing||!admin||!assignable)return;let active=true;setLoading(true);setEmployees([]);request(`/tasks/${task.id}/eligible-employees`).then(d=>{if(active)setEmployees(d.employees||[]);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[editing,admin,assignable,task.id]);
 async function save(kind:"reassign"|"instructions") {setBusy(true);setError("");setNotice("");try{await request(`/tasks/${task.id}/${kind}`,kind==="reassign"?{employee_id:selected||null}:{admin_instructions:instructions.trim()||null});setNotice("Saved successfully.");await onUpdated?.();}catch(e){setError(e instanceof Error?e.message:"Unable to save");}finally{setBusy(false);}}
 const [tab,setTab]=useState("Overview");
 const key=`${scope}.pin.${task.id}`;
 const [pinned,setPinned]=useState(()=>{try{return localStorage.getItem(key)==="1";}catch{return false;}});
 const [controls,setControls]=useState(true);
 const before=dependencies.filter(e=>e.task_id===task.id).map(e=>all.find(t=>t.id===e.prerequisite_task_id));
 const after=dependencies.filter(e=>e.prerequisite_task_id===task.id).map(e=>all.find(t=>t.id===e.task_id));
 const history=events.filter(e=>e.task_id===task.id).slice().sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
 const live=["ready","in_progress","awaiting_approval","needs_correction"].includes(task.status);
 function togglePin(){const next=!pinned;setPinned(next);try{localStorage.setItem(key,next?"1":"0");}catch{/* storage unavailable */}}
 function links(items:(Task|undefined)[]){return items.length?items.map((t,i)=><div className="oc-link" key={t?.id||i}><GitBranch size={14}/><span>{t?.step_name||"Linked operation"}<small>{t?label(t.status):"Status unavailable"}</small></span></div>):<p>None</p>;}
 return <article tabIndex={0} onClick={e=>{if(e.target instanceof Element&&!e.target.closest("button,a,input,select,textarea,summary"))onRead?.();}} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();onRead?.();}}} className={`oc-card oc-${task.status} ${live?"oc-live":""} ${pinned?"oc-pinned":""}`}>
 <header className="oc-head"><div className="oc-icon"><Activity size={20}/></div><div className="oc-heading"><h4><button type="button" className="wg-read-task-title" onClick={onRead}>{task.step_name}</button></h4></div><span className="oc-led" role="img" aria-label={label(task.status)}/><button type="button" className="oc-pin" aria-label={pinned?"Unpin operation":"Pin operation"} aria-pressed={pinned} onClick={togglePin}><Pin size={17}/></button></header>
 <div className="oc-status"><strong>{label(task.status)}</strong></div>
 <div className="oc-segments" aria-label="Current workflow state">{stages.map(s=><span key={s} title={label(s)} className={s===task.status?"active":""}/>)}</div>
 <svg className="oc-signal" viewBox="0 0 320 32" preserveAspectRatio="none" aria-hidden="true"><path d={live?"M0 22 H65 L72 12 L79 29 L87 3 L95 22 H153 L160 12 L167 29 L175 3 L183 22 H240 L247 12 L254 29 L262 3 L270 22 H320":"M0 22 H320"} fill="none" stroke="currentColor" strokeWidth="1.7" vectorEffect="non-scaling-stroke"/></svg>
 <div className="oc-department"><Building2 size={19}/><div><strong>{task.department_name||"Not assigned"}</strong></div><button type="button" aria-label="View dependency flow" onClick={()=>{onRead?.();setTab("Flow");}}><GitBranch size={16}/></button></div>
 <nav className="oc-tabs" aria-label="Operation views">{["Overview","Flow","Activity"].map(t=><button type="button" key={t} aria-pressed={tab===t} onClick={()=>{onRead?.();setTab(t);}}>{t}</button>)}</nav>
 <div className="oc-body">{tab==="Overview"?<><div className="oc-facts"><div><UserRound size={15}/><small>Assigned employee</small><strong>{[task.first_name,task.last_name].filter(Boolean).join(" ")||"Not assigned"}</strong></div><div><ShieldCheck size={15}/><small>Approval</small><strong>{task.requires_approval?"Required":"Not required"}</strong></div></div><details onToggle={e=>{if(e.currentTarget.open)onRead?.();}}><summary><FileText size={15}/>Operation instructions<ChevronDown size={15}/></summary><p>{task.description||"No instructions provided."}</p>{currentInstructions&&<><strong>Admin instructions</strong><p style={{whiteSpace:"pre-wrap"}}>{currentInstructions}</p></>}</details>{task.completion_note&&<details onToggle={e=>{if(e.currentTarget.open)onRead?.();}}><summary>Completion note<ChevronDown size={15}/></summary><p>{task.completion_note}</p></details>}</>:tab==="Flow"?<><small>PREREQUISITES</small>{links(before)}<div className="oc-current">↓ {task.step_name} ↓</div><small>NEXT OPERATIONS</small>{links(after)}</>:<><small>RECORDED ACTIVITY</small>{history.length?history.map(e=><div className="oc-link" key={e.id}><History size={15}/><span>{label(e.action)}<small>{[e.previous_status,e.new_status].filter(Boolean).map(s=>label(String(s))).join(" → ")}</small><small>{new Date(e.created_at).toLocaleString("en-IN")}</small></span></div>):<p>No recorded activity for this operation.</p>}</>}</div>
 <div className="oc-controls"><button type="button" className="oc-control-title" aria-expanded={controls} onClick={()=>setControls(!controls)}><SlidersHorizontal size={16}/>Operation controls<ChevronDown size={15}/></button>{controls&&<><div className="oc-shortcuts"><button type="button" onClick={()=>{onRead?.();setTab("Flow");}}><GitBranch size={15}/>Dependencies</button><button type="button" onClick={()=>{onRead?.();setTab("Activity");}}><History size={15}/>History</button></div>{admin&&!closed&&<div className="oc-admin-editor" style={{display:"grid",gap:8,marginTop:10}}><button type="button" aria-expanded={editing} onClick={()=>{setEditing(!editing);setError("");setNotice("");}}> <UserRound size={15}/> Assignment &amp; instructions <ChevronDown size={14}/></button>{editing&&<><label>Assign employee</label><select aria-label="Assign employee" value={selected} disabled={busy||loading||!assignable} onChange={e=>setSelected(e.target.value)}><option value="" disabled={!['ready','blocked'].includes(task.status)}>Department queue — unassigned</option>{selected&&!employees.some(e=>e.id===selected)&&<option value={selected} disabled>Current employee</option>}{employees.map(e=><option key={e.id} value={e.id}>{e.first_name} {e.last_name} ({e.employee_code})</option>)}</select>{loading&&<small>Loading eligible employees…</small>}<button type="button" disabled={busy||loading||!assignable||selected===(task.assigned_employee_id||"")||(!selected&&!['ready','blocked'].includes(task.status))} onClick={()=>void save("reassign")}>Save assignment</button><label>Admin instructions</label><textarea aria-label="Admin instructions" rows={4} maxLength={10000} value={instructions} disabled={busy} onChange={e=>setInstructions(e.target.value)} placeholder="Enter job-specific requirements…"/><button type="button" disabled={busy||instructions.trim()===currentInstructions} onClick={()=>void save("instructions")}>Save instructions</button>{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}</>}</div>}{(admin||!!task.assigned_employee_id&&String(getSavedUser<{employeeId?:string}>()?.employeeId||"")===String(task.assigned_employee_id))&&<JobInstructions key={task.id} scope="production" jobId={task.id} admin={admin}/>}{actions}</>}</div>
 </article>;
}
