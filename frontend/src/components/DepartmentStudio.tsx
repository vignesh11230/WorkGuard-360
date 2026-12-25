import JobInstructions from "./JobInstructions";
import { getSavedUser } from "../utils/auth";
import { useReadIndex, taskRevision } from "../utils/readUnread";
import { useState } from "react";
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { TrendingUp, CheckCircle2, Layers, ChevronRight, UserRound, GitBranch, Search, ShieldCheck, PenTool, FlaskConical, CalendarDays, Package, Printer, Scissors, ScanLine, Truck, Calculator } from "lucide-react";
import type { Task, Edge, Order, HistoryEvent } from "./ProductionIntelligence";
import "./DepartmentStudio.css";
import DepartmentManual from "./DepartmentManual";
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
type Props={admin?:boolean;department:string;order:Order;tasks:Task[];all:Task[];dependencies:Edge[];events:HistoryEvent[];busy:boolean;refresh:()=>void;renderActions:(t:Task)=>ReactNode;renderTasks:(items:Task[])=>ReactNode};
export default function DepartmentStudio({admin=false,department,order,tasks,all,dependencies,renderActions,renderTasks}:Props){
 const [studioName, DepartmentIcon] = studios[department as keyof typeof studios] || ["Department Operations Studio", Layers];
  const reads=useReadIndex("production-task",tasks,t=>t.id,taskRevision);
 const [mode,setMode]=useState("list"); const [stage,setStage]=useState(department); const [tab,setTab]=useState("Operations"); const [selected,setSelected]=useState(""); const [query,setQuery]=useState(""); const [filter,setFilter]=useState("all"); const reduce=useReducedMotion();
 const visible=tasks.filter(t=>(filter==="all"||(filter==="finished"?finished(t):filter==="pending"?!finished(t):t.status===filter))&&`${t.step_name} ${employee(t)}`.toLowerCase().includes(query.toLowerCase()));
 const current=visible.find(t=>t.id===selected)||visible[0];
 const ids=new Set(tasks.map(t=>t.id)); const links=dependencies.filter(e=>ids.has(e.task_id)||ids.has(e.prerequisite_task_id));
 const lookup=(id:string)=>all.find(t=>t.id===id);
 const status=(t:Task)=><span className={`pi-status pi-${t.status}`}>{label(t.status)}</span>;
 return <div className="sm-studio">
 <div className="sm-command">
 <header className="sm-header" style={{padding:0}}><div className="sm-icon"><DepartmentIcon size={26}/></div><div className="sm-grow"><small>{studioName.toUpperCase()}</small><h2>{department}</h2><p>{order.order_number} · {order.product_name} · {order.customer_name}</p></div><DepartmentManual department={department} admin={admin}/></header>
 </div>
 <section className="sm-pipeline"><div className="sm-stages">{Object.entries(studios).map(([name,[,Icon]])=>{const items=all.filter(t=>t.department_name===name);const complete=items.filter(finished).length;return <button type="button" key={name} aria-pressed={stage===name} onClick={()=>setStage(name)}><span><Icon size={19}/></span><strong>{name}</strong><small>{complete}/{items.length}</small></button>})}</div>{stage!==department&&<div className="sm-stage-preview"><strong>{stage} · workflow preview</strong><p>{all.filter(t=>t.department_name===stage).map(t=>`${t.step_name}: ${label(t.status)}`).join(" · ")||"No operations for this order."}</p><small>Open the department from the main navigation to manage its operations.</small></div>}</section>
 <nav className="sm-tabs" aria-label={`${department} workspace`}>{["Operations","Tasks","Dependencies"].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}<div className="sm-view"><button type="button" aria-pressed={mode==="list"} onClick={()=>{setMode("list");setTab("Operations")}}>List</button><button type="button" aria-pressed={mode==="board"} onClick={()=>{setMode("board");setTab("Operations")}}>Board</button></div></nav>
 {tab==="Operations"&&<div className={`sm-grid ${mode==="board"?"sm-board-mode":""}`}><section className="sm-card"><h3>Operation sequence</h3><div className="sm-tools"><label><Search size={16}/><input aria-label="Search operations" placeholder="Search operations…" value={query} onChange={e=>setQuery(e.target.value)}/></label><select aria-label="Filter status" value={filter} onChange={e=>setFilter(e.target.value)}>{["all","finished","pending","ready","in_progress","awaiting_approval","needs_correction","blocked","completed","skipped"].map(s=><option key={s} value={s}>{label(s)}</option>)}</select></div><div className={mode==="board"?"sm-board":"sm-sequence"}>{(mode==="board"?[{name:"To do",items:visible.filter(t=>!finished(t)&&!["in_progress","awaiting_approval"].includes(t.status))},{name:"In progress / review",items:visible.filter(t=>["in_progress","awaiting_approval"].includes(t.status))},{name:"Completed",items:visible.filter(finished)}]:[{name:"",items:visible}]).map(({name,items})=><div className={mode==="board"?"sm-lane":"sm-sequence"} key={name}>{name&&<h4>{name} · {items.length}</h4>}{items.map(t=><button key={t.id} {...reads.attrs(t)} className="sm-operation" aria-pressed={current?.id===t.id} onClick={()=>{reads.markRead(t);setSelected(t.id);}}><span className="sm-step">{finished(t)?<CheckCircle2 size={19}/>:String(tasks.indexOf(t)+1).padStart(2,"0")}</span><span className="sm-grow"><strong>{t.step_name}</strong><small>{employee(t)}</small>{status(t)}</span><ChevronRight size={17}/></button>)}{!items.length&&<p className="sm-empty">No operations</p>}</div>)}</div></section>
 <section className="sm-card sm-inspector">{current?<motion.div key={current.id} initial={{opacity:reduce?1:0,y:reduce?0:5}} animate={{opacity:1,y:0}}><small className="sm-kicker">OPERATION INSPECTOR</small><h2>{current.step_name}</h2>{status(current)}<div className="sm-detail"><UserRound size={18}/><div><small>Assigned employee</small><strong>{employee(current)}</strong></div></div><div className="sm-detail"><ShieldCheck size={18}/><div><small>Approval required</small><strong>{current.requires_approval?"Yes":"No"}</strong></div></div><div className="sm-note"><small>PREREQUISITES</small>{dependencies.filter(e=>e.task_id===current.id).map(e=><p key={e.prerequisite_task_id}>{lookup(e.prerequisite_task_id)?.step_name||e.prerequisite_task_id}</p>)}{!dependencies.some(e=>e.task_id===current.id)&&<p>None</p>}</div><div className="sm-note"><small>INSTRUCTIONS</small><p>{current.description||"No instructions recorded."}</p></div><div className="sm-note"><small>COMPLETION NOTE</small><p>{current.completion_note||"No completion note recorded."}</p></div>{(admin||String(getSavedUser<{employeeId?:string}>()?.employeeId||"")===String(current.assigned_employee_id||"")&&!!current.assigned_employee_id)&&<JobInstructions key={current.id} scope="production" jobId={current.id} admin={admin} eager/>}{renderActions(current)}</motion.div>:<p>Select an operation to inspect.</p>}</section></div>}
 {tab==="Tasks"&&<section className="sm-card sm-task-workspace"><div className="sm-task-heading"><div><small className="sm-kicker">DEPARTMENT TASK REGISTER</small><h3>{department} tasks</h3><p>{visible.length} of {tasks.length} operations · {order.order_number}</p></div><button type="button" className="sm-button" onClick={()=>{setQuery("");setFilter("all");}}>Reset filters</button></div><div className="sm-tools"><label><Search size={16}/><input aria-label="Search tasks" placeholder="Search tasks or employees…" value={query} onChange={e=>setQuery(e.target.value)}/></label><select aria-label="Filter task status" value={filter} onChange={e=>setFilter(e.target.value)}>{["all","finished","pending","ready","in_progress","awaiting_approval","needs_correction","blocked","completed","skipped"].map(s=><option key={s} value={s}>{label(s)}</option>)}</select></div>{renderTasks(visible)}</section>}
 {tab==="Dependencies"&&<section className="sm-card"><h3>Department handoffs</h3>{links.map(e=><div className="sm-handoff" key={`${e.prerequisite_task_id}-${e.task_id}`}><div><strong>{lookup(e.prerequisite_task_id)?.step_name||e.prerequisite_task_id}</strong><small>{lookup(e.prerequisite_task_id)?.department_name}</small></div><GitBranch size={20}/><div><strong>{lookup(e.task_id)?.step_name||e.task_id}</strong><small>{lookup(e.task_id)?.department_name}</small></div></div>)}{!links.length&&<p>No dependencies recorded.</p>}</section>}
 </div>;
}
