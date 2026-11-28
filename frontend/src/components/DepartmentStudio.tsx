import { useState } from "react";
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { TrendingUp, CheckCircle2, Clock, Layers, RefreshCw, ChevronRight, UserRound, GitBranch, Search, ShieldCheck, PenTool, FlaskConical, CalendarDays, Package, Printer, Scissors, ScanLine, Truck, Calculator } from "lucide-react";
import type { Task, Edge, Order, HistoryEvent } from "./ProductionIntelligence";
import "./DepartmentStudio.css";
const label=(s:string)=>s.replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());
const finished=(t:Task)=>["completed","skipped"].includes(t.status);
const employee=(t:Task)=>[t.first_name,t.last_name].filter(Boolean).join(" ") || "Not assigned";
const studios = {
 "Sales": ["Commercial Command Center", TrendingUp],
 "Artwork": ["Creative Studio", PenTool],
 "Sample & Approval": ["Sample Review Studio", FlaskConical],
 "Planning": ["Planning Command Center", CalendarDays],
 "Purchase & Materials": ["Material Intelligence Hub", Package],
 "Printing": ["Printing Operations Console", Printer],
 "In-House": ["In-House Execution Board", Scissors],
 "Quality Checking": ["Quality Inspection Studio", ScanLine],
 "Packing & Delivery": ["Packing & Delivery Control Center", Truck],
 "Accounts": ["Financial Operations Desk", Calculator],
} as const;
type Props={department:string;order:Order;tasks:Task[];all:Task[];dependencies:Edge[];events:HistoryEvent[];busy:boolean;refresh:()=>void;renderActions:(t:Task)=>ReactNode};
export default function DepartmentStudio({department,order,tasks,all,dependencies,events,busy,refresh,renderActions}:Props){
 const [studioName, DepartmentIcon] = studios[department as keyof typeof studios] || ["Department Operations Studio", Layers];
 const [tab,setTab]=useState("Operations"); const [selected,setSelected]=useState(""); const [query,setQuery]=useState(""); const [filter,setFilter]=useState("all"); const reduce=useReducedMotion();
 const done=tasks.filter(finished).length, progress=tasks.length?Math.round(done/tasks.length*100):0;
 const visible=tasks.filter(t=>(filter==="all"||t.status===filter)&&`${t.step_name} ${employee(t)}`.toLowerCase().includes(query.toLowerCase()));
 const current=visible.find(t=>t.id===selected)||visible[0];
 const ids=new Set(tasks.map(t=>t.id)); const links=dependencies.filter(e=>ids.has(e.task_id)||ids.has(e.prerequisite_task_id));
 const lookup=(id:string)=>all.find(t=>t.id===id); const team=new Map<string,Task[]>(); tasks.forEach(t=>{const key=t.assigned_employee_id||"unassigned";team.set(key,[...(team.get(key)||[]),t]);});
 const status=(t:Task)=><span className={`pi-status pi-${t.status}`}>{label(t.status)}</span>;
 return <div className="sm-studio">
 <header className="sm-header"><div className="sm-icon"><DepartmentIcon size={26}/></div><div className="sm-grow"><small>{studioName.toUpperCase()}</small><h2>{department}</h2><p>{order.order_number} · {order.product_name} · {order.customer_name}</p></div><button className="sm-button" disabled={busy} onClick={refresh}><RefreshCw size={16}/> Refresh</button></header>
 <div className="sm-metrics">{[{name:"Total operations",value:tasks.length,Icon:Layers},{name:"Finished",value:done,Icon:CheckCircle2},{name:"Pending",value:tasks.length-done,Icon:Clock},{name:"Awaiting approval",value:tasks.filter(t=>t.status==="awaiting_approval").length,Icon:ShieldCheck}].map(({name,value,Icon})=><div className="sm-card sm-metric" key={name}><Icon size={20}/><strong>{String(value).padStart(2,"0")}</strong><span>{name}</span></div>)}</div>
 <div className="sm-card sm-progress"><div><strong>Department execution progress</strong><b>{progress}%</b></div><div className="sm-track"><motion.span initial={false} animate={{width:`${progress}%`}} transition={{duration:reduce?0:.5}}/></div><p>{done} of {tasks.length} operations finished</p></div>
 <nav className="sm-tabs" aria-label={`${department} workspace`}>{["Operations","Dependencies","Team","Activity"].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</nav>
 {tab==="Operations"&&<div className="sm-grid"><section className="sm-card"><h3>Operation sequence</h3><div className="sm-tools"><label><Search size={16}/><input aria-label="Search operations" placeholder="Search operations…" value={query} onChange={e=>setQuery(e.target.value)}/></label><select aria-label="Filter status" value={filter} onChange={e=>setFilter(e.target.value)}>{["all","ready","in_progress","awaiting_approval","needs_correction","blocked","completed","skipped"].map(s=><option key={s} value={s}>{label(s)}</option>)}</select></div><div className="sm-sequence">{visible.map(t=><button key={t.id} className="sm-operation" aria-pressed={current?.id===t.id} onClick={()=>setSelected(t.id)}><span className="sm-step">{finished(t)?<CheckCircle2 size={19}/>:String(tasks.indexOf(t)+1).padStart(2,"0")}</span><span className="sm-grow"><strong>{t.step_name}</strong><small>{employee(t)}</small>{status(t)}</span><ChevronRight size={17}/></button>)}{!visible.length&&<p>No matching operations.</p>}</div></section>
 <section className="sm-card">{current?<motion.div key={current.id} initial={{opacity:reduce?1:0,y:reduce?0:5}} animate={{opacity:1,y:0}}><small className="sm-kicker">OPERATION INSPECTOR</small><h2>{current.step_name}</h2>{status(current)}<div className="sm-detail"><UserRound size={18}/><div><small>Assigned employee</small><strong>{employee(current)}</strong></div></div><div className="sm-detail"><ShieldCheck size={18}/><div><small>Approval required</small><strong>{current.requires_approval?"Yes":"No"}</strong></div></div><div className="sm-note"><small>PREREQUISITES</small>{dependencies.filter(e=>e.task_id===current.id).map(e=><p key={e.prerequisite_task_id}>{lookup(e.prerequisite_task_id)?.step_name||e.prerequisite_task_id}</p>)}{!dependencies.some(e=>e.task_id===current.id)&&<p>None</p>}</div><div className="sm-note"><small>INSTRUCTIONS</small><p>{current.description||"No instructions recorded."}</p></div><div className="sm-note"><small>COMPLETION NOTE</small><p>{current.completion_note||"No completion note recorded."}</p></div>{renderActions(current)}</motion.div>:<p>Select an operation to inspect.</p>}</section></div>}
 {tab==="Dependencies"&&<section className="sm-card"><h3>Department handoffs</h3>{links.map(e=><div className="sm-handoff" key={`${e.prerequisite_task_id}-${e.task_id}`}><div><strong>{lookup(e.prerequisite_task_id)?.step_name||e.prerequisite_task_id}</strong><small>{lookup(e.prerequisite_task_id)?.department_name}</small></div><GitBranch size={20}/><div><strong>{lookup(e.task_id)?.step_name||e.task_id}</strong><small>{lookup(e.task_id)?.department_name}</small></div></div>)}{!links.length&&<p>No dependencies recorded.</p>}</section>}
 {tab==="Team"&&<section className="sm-card"><h3>Employee workload</h3>{Array.from(team.entries()).map(([id,items])=><div className="sm-team" key={id}><UserRound size={22}/><div className="sm-grow"><strong>{employee(items[0])}</strong><small>{items.map(t=>t.step_name).join(" · ")}</small></div><b>{items.filter(finished).length}/{items.length} finished</b></div>)}{!team.size&&<p>No operations assigned to this department.</p>}</section>}
 {tab==="Activity"&&<section className="sm-card"><h3>Department activity</h3>{events.filter(e=>e.task_id&&ids.has(e.task_id)).map(e=><div className="sm-team" key={e.id}><Clock size={18}/><div className="sm-grow"><strong>{lookup(e.task_id||"")?.step_name} · {label(e.action)}</strong><small>{[e.previous_status,e.new_status].filter(Boolean).map(s=>label(s!)).join(" → ")}</small></div><time>{new Date(e.created_at).toLocaleString()}</time></div>)}{!events.some(e=>e.task_id&&ids.has(e.task_id))&&<p>No department activity recorded.</p>}</section>}
 </div>;
}
