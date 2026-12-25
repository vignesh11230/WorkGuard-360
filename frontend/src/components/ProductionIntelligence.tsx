import { useReadIndex, orderRevision, productRevision, taskRevision, eventRevision } from "../utils/readUnread";
import VerificationStudio, { isVerification } from "./VerificationStudio";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { ReactFlow, Background, Controls, Handle, Position, MarkerType, useNodesState, useReactFlow, ReactFlowProvider } from "@xyflow/react";
import type { Node, Edge as FlowEdge, NodeProps } from "@xyflow/react";
import ELK from "elkjs/lib/elk.bundled.js";
import { LayoutDashboard, ListChecks, CheckCircle2, GitBranch, UserRound, ShieldCheck, Activity, Search, Trash2, ChevronDown, Pencil, Plus, Copy, Monitor, Check, X, ArrowRight, Eraser } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import "@xyflow/react/dist/style.css";
import type { FormEvent, ReactNode } from "react";
import { authHeaders } from "../utils/auth";
import "./ProductionIntelligence.css";
import "./SmartOrder.css";
import OperationCard from "./OperationCard";
import ProductionControlTower from "./ProductionControlTower";
import DepartmentStudio from "./DepartmentStudio";
import DepartmentDailyReport from "./DepartmentDailyReport";
import IndianDateInput from "./IndianDateInput";
import { Graph } from "@antv/g6";
type RoleUser = { role: string; username?: string };
type RegisterFields = { nlp_number: string; order_date: string; customer_ot_number: string; customer_po_number: string; print_method: string; order_source: string; owner_employee_id: string; current_stage: string; current_action: string };
type RegisterEmployee = { id: string; first_name: string; last_name?: string; employee_code?: string; employment_status: string };
const emptyRegister = (): RegisterFields => ({nlp_number:"",order_date:"",customer_ot_number:"",customer_po_number:"",print_method:"",order_source:"",owner_employee_id:"",current_stage:"",current_action:""});
const registerPayload = (fields: RegisterFields) => Object.fromEntries(Object.entries(fields).filter(([key])=>key!=="order_date").map(([key,value])=>[key,value.trim() || null]));
function RegisterInputs({fields,change,employees,disabled,hideWorkflowFields=false}: {fields:RegisterFields;change:(key:keyof RegisterFields,value:string)=>void;employees:RegisterEmployee[];disabled:boolean;hideWorkflowFields?:boolean}) {
 const inputs: {key:keyof RegisterFields;label:string;max:number}[] = [{key:"nlp_number",label:"NLP number",max:80},{key:"customer_ot_number",label:"Customer OT number",max:100},{key:"customer_po_number",label:"Customer PO number",max:100},{key:"order_source",label:"Order source",max:100},{key:"current_stage",label:"Current stage",max:100},{key:"current_action",label:"Current action",max:150}];
 return <fieldset disabled={disabled} className="pi-form-grid" style={{border:0,padding:0,margin:"12px 0"}}><legend>NLP register information</legend>{inputs.filter(f=>!hideWorkflowFields || (f.key!=="current_stage" && f.key!=="current_action")).map(f=><label key={f.key}>{f.label}<input maxLength={f.max} value={fields[f.key]} onChange={e=>change(f.key,e.target.value)}/></label>)}{!hideWorkflowFields&&<label>Print method<select value={fields.print_method} onChange={e=>change("print_method",e.target.value)}><option value="">Not set</option><option value="OP">OP — Offset Print</option><option value="MOP">MOP — Mini Offset Print</option><option value="DP">DP — Digital Print</option><option value="WL">WL — Label Print</option></select></label>}<label>Order owner<select value={fields.owner_employee_id} onChange={e=>change("owner_employee_id",e.target.value)}><option value="">Not assigned</option>{fields.owner_employee_id&&!employees.some(e=>e.id===fields.owner_employee_id)&&<option value={fields.owner_employee_id}>Existing owner (unavailable)</option>}{employees.map(e=><option key={e.id} value={e.id}>{[e.first_name,e.last_name].filter(Boolean).join(" ")} {e.employee_code?`(${e.employee_code})`:""}</option>)}</select></label></fieldset>;
}
export type Order = { designs?: ProductLine[] } & Partial<{[K in keyof RegisterFields]: string | null}> & { owner_name?: string | null; id: string; order_number: string; customer_name: string; product_name: string; quantity?: number; unit?: string; priority?: string; delivery_date?: string | null; status: string; total_tasks?: number; completed_tasks?: number; created_at?: string };
function EnterpriseRegister({order,canEdit,onEdit}:{order:Order;canEdit:boolean;onEdit:()=>void}) {
 const fields = [["Customer OT",order.customer_ot_number],["Customer PO",order.customer_po_number],["Order source",order.order_source],["Order owner",order.owner_name]] as const;
 const missing = [order.nlp_number,order.print_method,order.created_at,...fields.map(f=>f[1]),order.current_stage,order.current_action].filter(v=>!v?.trim()).length;
 const method = order.print_method === "OP" ? "OP · Offset Print" : order.print_method === "MOP" ? "MOP · Mini Offset Print" : order.print_method === "DP" ? "DP · Digital Print" : order.print_method === "WL" ? "WL · Label Print" : order.print_method || "Not set";
 const [copied,setCopied]=useState(false);
 useEffect(()=>{setCopied(false);},[order.id,order.nlp_number]);
 const copyNumber=async()=>{try{await navigator.clipboard.writeText(order.nlp_number||"");setCopied(true);}catch{setCopied(false);}};
 return <>
 <header className="wg-er-header"><div><span className="wg-er-kicker">PRODUCTION MANAGEMENT / ORDER DETAILS</span><h3>NLP Register</h3></div>{canEdit&&<button type="button" className="wg-er-primary" onClick={onEdit}><Pencil size={15}/> Edit register</button>}</header>
 <div className="wg-er-body">
 <section className="wg-er-section"><h4><ListChecks size={15}/> Order identity</h4><div className="wg-er-id">NLP {order.nlp_number||"—"}{order.nlp_number&&<button type="button" className="wg-er-copy" title="Copy NLP number" aria-label={copied?"NLP number copied":"Copy NLP number"} onClick={()=>void copyNumber()}>{copied?<Check size={15}/>:<Copy size={15}/>}</button>}</div><span className="wg-er-method">{method}</span><div className="wg-er-created"><small>Created date &amp; time</small><strong>{createdText(order.created_at)}</strong></div></section>
 <section className="wg-er-section"><h4><UserRound size={15}/> Customer &amp; ownership</h4>{fields.map(([name,value])=><div className="wg-er-line" key={name}><span>{name}</span><strong className={!value?.trim()?"wg-er-missing":""}>{value?.trim()||(name==="Order owner"?"Not assigned":"Not set")}</strong></div>)}</section>
 <section className="wg-er-section"><h4><Activity size={15}/> Production control</h4>{[["Current stage",order.current_stage],["Current action",order.current_action]].map(([name,value])=><div className="wg-er-stage" key={name}><small>{name}</small><strong className={!value?.trim()?"wg-er-missing":""}>{value?.trim()||"Not set"}</strong></div>)}<small className="wg-er-caption">Order-level tracking information</small></section>
 </div></>;
}
export type Task = { design_id?: string | null; id: string; order_id: string; step_code: string; step_name: string; description?: string | null; status: string; department_name?: string | null; assigned_employee_id?: string | null; requires_approval?: boolean; completion_note?: string | null; order_number?: string; customer_name?: string; product_name?: string; queue_type?: string; first_name?: string; last_name?: string };
export type Edge = { task_id: string; prerequisite_task_id: string };
type TemplateStep = { applicable_methods?: string[]; department_id?: string | null; requires_approval?: boolean; approver_user_id?: string | null;  id: string; step_code: string; name: string; is_required: boolean; department_name?: string | null; display_order: number };
type TemplateDependency={step_id:string;prerequisite_step_id:string};
export type HistoryEvent = { id: string; task_id?: string; action: string; previous_status?: string | null; new_status?: string | null; created_at: string; details?: unknown };
function IndividualTaskHistory({taskId}:{taskId:string}) {
  const [events,setEvents]=useState<(HistoryEvent & {actor_name?:string})[]|null>(null);
  const reads=useReadIndex("production-event",events??[],e=>e.id,eventRevision);
  const [error,setError]=useState("");
  const load=async()=>{setError("");try{const r=await api<{events:(HistoryEvent & {actor_name?:string})[]}>(`/tasks/${taskId}/history`);setEvents(r.events);}catch(e){setError(e instanceof Error?e.message:"History unavailable");}};
  return <details onToggle={e=>{if(e.currentTarget.open)void load();}}><summary style={{cursor:"pointer",fontSize:12}}>Task activity &amp; timestamps</summary>{error&&<p>{error}</p>}{events===null&&!error&&<p>Loading…</p>}{events?.map(ev=>{const d=ev.details as {note?:string;comment?:string}|undefined;return <div key={ev.id} {...reads.passive(ev)} style={{fontSize:12,padding:"6px 0",borderBottom:"1px solid #e2e8f0"}}><strong>{ev.action.replace(/_/g," ")}</strong><div>{new Date(ev.created_at).toLocaleString()} · {ev.actor_name||"System"}</div>{(d?.note||d?.comment)&&<div>{d.note||d.comment}</div>}</div>})}{events?.length===0&&<p>No activity recorded.</p>}</details>;
}
type ProductLine = { id:string; design_number:number; design_name:string; quantity:number; print_method?:string; delivery_date?:string|null; total_tasks:number; completed_tasks:number };
type OrderDetails = { designs?:ProductLine[]; order: Order; tasks: Task[]; dependencies: Edge[] };
const ROOT = "/api/production";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${ROOT}${path}`, {
    ...init,
    headers: { ...authHeaders({ "Content-Type": "application/json" }), ...init?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`);
  return data as T;
}
const label = (status: string) => status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const dateText = (value?: string | null) => value ? new Date(value).toLocaleDateString() : "Not set";
const createdText = (value?: string | null) => {
  if (!value) return "Not available";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Not available";
  const day = date.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric" });
  const time = date.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
  return `${day} | ${time} IST`;
};
const percentage = (order: Order) => order.total_tasks ? Math.round(((order.completed_tasks || 0) / order.total_tasks) * 100) : 0;

type OperationNode = Node<{task: Task; external: boolean; content: ReactNode; readState:"read"|"unread"|"unknown"; onRead:()=>void}, "operation">;
function Operation({data}: NodeProps<OperationNode>) {
  const t = data.task;
  return <motion.div initial={{opacity:0}} animate={{opacity:1}} data-wg-read-state={data.readState} className={`wg-operation wg-operation-${t.status} ${data.external ? "wg-external" : ""}`}>
    <Handle type="target" position={Position.Left}/>
    <div className="wg-operation-kicker"><GitBranch size={14}/>{data.external ? "LINKED DEPARTMENT" : "PRODUCTION OPERATION"}</div>
    <h4><button type="button" className="wg-read-task-title nodrag" onClick={data.onRead}>{t.step_name}</button></h4><div className="wg-operation-status">{t.status === "completed" ? <CheckCircle2 size={15}/> : <Activity size={15}/>} {label(t.status)}</div>
    <small>{t.department_name || "Unassigned"}</small>
    {data.content}
    <Handle type="source" position={Position.Right}/>
  </motion.div>;
}
const operationTypes = {operation: Operation};
const elk = new ELK();
function WorkflowCanvas({items, all, dependencies, render, readState, onRead}: {items: Task[]; all: Task[]; dependencies: Edge[]; render: (t:Task, external:boolean)=>ReactNode; readState:(t:Task)=>"read"|"unread"|"unknown"; onRead:(t:Task)=>void}) {
  const ids = new Set(items.map(t=>t.id));
  const linked = new Set(ids);
  dependencies.forEach(e=>{if(ids.has(e.task_id)||ids.has(e.prerequisite_task_id)){linked.add(e.task_id);linked.add(e.prerequisite_task_id);}});
  const included = all.filter(t=>linked.has(t.id));
  const edges: FlowEdge[] = dependencies.filter(e=>linked.has(e.task_id)&&linked.has(e.prerequisite_task_id)&&(ids.has(e.task_id)||ids.has(e.prerequisite_task_id))&&included.some(t=>t.id===e.task_id)&&included.some(t=>t.id===e.prerequisite_task_id)).map(e=>({id:`${e.prerequisite_task_id}-${e.task_id}`,source:e.prerequisite_task_id,target:e.task_id,type:"smoothstep",animated:all.some(t=>t.id===e.task_id&&t.status==="in_progress"),markerEnd:{type:MarkerType.ArrowClosed,color:"#6488b9"},style:{stroke:"#6488b9",strokeWidth:2}}));
  const signature = JSON.stringify(included.map(t=>[t.id,t.status,t.description,t.completion_note,t.first_name,t.last_name,t.requires_approval]))+JSON.stringify(edges.map(e=>e.id));
  const [positions,setPositions]=useState<Record<string,{x:number;y:number}>>({});
  const [layoutReady,setLayoutReady]=useState(false);
  const {fitView}=useReactFlow();
  useEffect(()=>{let live=true;setLayoutReady(false);const children=included.map(t=>({id:t.id,width:ids.has(t.id)?320:220,height:ids.has(t.id)?Math.max(420,340+Math.ceil(((t.description||"").length+(t.completion_note||"").length)/36)*20+dependencies.filter(e=>e.task_id===t.id).length*26):130}));
    elk.layout({id:"root",layoutOptions:{"elk.algorithm":"layered","elk.direction":"RIGHT","elk.spacing.nodeNode":"55","elk.layered.spacing.nodeNodeBetweenLayers":"95"},children,edges:edges.map(e=>({id:e.id,sources:[e.source],targets:[e.target]}))}).then(g=>{if(live){setPositions(Object.fromEntries((g.children||[]).map(n=>[n.id,{x:n.x||0,y:n.y||0}])));setLayoutReady(true);}}).catch(()=>{if(live){setPositions(Object.fromEntries(children.map((n,i)=>[n.id,{x:(i%3)*430,y:Math.floor(i/3)*650}])));setLayoutReady(true);}});return()=>{live=false;};
  },[signature]);
  const [nodes,setNodes,onNodesChange]=useNodesState<OperationNode>([]);
  useEffect(()=>{setNodes(previous=>included.map(t=>({id:t.id,type:"operation",position:previous.find(n=>n.id===t.id)?.position||positions[t.id]||{x:0,y:0},data:{task:t,external:!ids.has(t.id),content:render(t,!ids.has(t.id)),readState:readState(t),onRead:()=>onRead(t)}})));},[render,positions,setNodes,readState,onRead]);
  // Apply layout only when the graph changes, preserving manual dragging between updates.
  useEffect(()=>{if(layoutReady){setNodes(old=>old.map(n=>({...n,position:positions[n.id]||n.position})));const timer=window.setTimeout(()=>void fitView({padding:.12,duration:250}),180);return()=>window.clearTimeout(timer);}},[positions,layoutReady,fitView,setNodes]);
  if(!items.length)return <p className="pi-empty">No operations for this department in this order.</p>;
  return <div className="wg-flow-canvas">{!layoutReady?<p>Arranging workflow…</p>:<ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} nodeTypes={operationTypes} nodesConnectable={false} edgesReconnectable={false} deleteKeyCode={null} minZoom={.02} maxZoom={1.8} fitView><Background gap={18} size={1}/><Controls showInteractive={false}/></ReactFlow>}</div>;
}

const radialDepartments = [
  "Sales",
  "Artwork",
  "Sample & Approval",
  "Planning",
  "Purchase & Materials",
  "Printing",
  "In-House",
  "Quality Checking",
  "Packing & Delivery",
  "Accounts",
];
function RadialProduction({tasks, dependencies, render}: {tasks: Task[]; dependencies: Edge[]; render: (t:Task, external:boolean)=>ReactNode}) {
  const host = useRef<HTMLDivElement>(null);
  const graphRef = useRef<Graph | null>(null);
  const [focus, setFocus] = useState("");
  const [graphError, setGraphError] = useState("");
  const [expandedNetwork, setExpandedNetwork] = useState(false);
  useEffect(()=>{if(!expandedNetwork)return;const close=(e:KeyboardEvent)=>{if(e.key==="Escape")setExpandedNetwork(false);};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close);},[expandedNetwork]);
  const names = Array.from(new Set([...radialDepartments, ...tasks.map(t=>t.department_name || "Unassigned")]));
  const groups = names.map(name=>({name, tasks:tasks.filter(t=>(t.department_name||"Unassigned")===name)}));
  const finished = (items:Task[])=>items.filter(t=>["completed","skipped"].includes(t.status)).length;
  const total = tasks.length;
  const completed = finished(tasks);
  const progress = total ? Math.round(completed / total * 100) : 0;
  const signature = JSON.stringify(groups.map(g=>[g.name,g.tasks.map(t=>[t.id,t.status])]));
  useEffect(()=>{
    const element=host.current; if(!element)return;
    let disposed=false; let graph:Graph|null=null; let timer:number|undefined;
    const build=async()=>{
      if(disposed)return;
      const width=element.clientWidth, height=element.clientHeight;
      if(width<20||height<20)return;
      graph?.destroy(); graph=null; graphRef.current=null;
      // Stable logical geometry prevents collisions on wide, shallow screens.
      const cx=550, cy=285;
      const rx=425, ry=220;
      const nodes=[{id:"order",style:{x:cx,y:cy,size:110,fill:"#15365e",stroke:"#60a5fa",lineWidth:4,halo:true,haloStroke:"#93c5fd",haloLineWidth:10,label:false,icon:true,iconText:`${progress}%`,iconFill:"#ffffff",iconFontSize:30,iconFontWeight:700,iconTextAlign:"center" as const,iconTextBaseline:"middle" as const}} , ...groups.map((g,i)=>{const angle=i*2*Math.PI/groups.length-Math.PI/2;const done=finished(g.tasks);const color=g.tasks.length&&done===g.tasks.length?"#059669":g.tasks.some(t=>["ready","in_progress","awaiting_approval","needs_correction"].includes(t.status))?"#1685e8":"#94a3b8";return {id:`dept-${i}`,style:{x:cx+rx*Math.cos(angle),y:cy+ry*Math.sin(angle),size:60,fill:"#ffffff",stroke:color,lineWidth:3,iconText:g.name.split(/\s+/).filter(w=>w!=="&").slice(0,2).map(w=>w[0]).join(""),iconFill:color,iconFontSize:17,iconFontWeight:700,labelText:`${g.name}\n${done}/${g.tasks.length} operations`,labelFill:"#17365e",labelPlacement:"bottom" as const,labelFontSize:12}};})];
      try {
        const instance=new Graph({container:element,width,height,data:{nodes,edges:groups.map((_,i)=>({id:`link-${i}`,source:"order",target:`dept-${i}`}))},node:{type:"circle"},edge:{type:"line",style:{stroke:"#a9c4e5",lineWidth:2}},behaviors:["drag-canvas","zoom-canvas","drag-element"]});
        graph=instance;graphRef.current=instance;
        instance.on("node:click", (event) => {
  if (!("target" in event)) return;

  const target = event.target;

  if (!target || !("id" in target)) return;

  const id = target.id;

  if (typeof id !== "string") return;

  if (id === "order") {
    setFocus("");
  } else if (id.startsWith("dept-")) {
    setFocus(groups[Number(id.slice(5))]?.name || "");
  }
});
        await instance.render(); if(!disposed&&graph===instance){await instance.fitView();setGraphError("");}
      } catch(e){if(!disposed)setGraphError(e instanceof Error?e.message:String(e));}
    };
    const schedule=()=>{window.clearTimeout(timer);timer=window.setTimeout(()=>void build(),100);};
    const observer=new ResizeObserver(schedule);observer.observe(element);schedule();
    return()=>{disposed=true;observer.disconnect();window.clearTimeout(timer);graph?.destroy();graphRef.current=null;};
  },[signature]);
  const focused=groups.find(g=>g.name===focus);
  const taskIds=new Set(focused?.tasks.map(t=>t.id)||[]);
  const linked=dependencies.filter(e=>taskIds.has(e.task_id)||taskIds.has(e.prerequisite_task_id));
  return <div className={`wg-network-workspace ${expandedNetwork?"wg-network-expanded":""}`}>
    <div className="wg-network-toolbar"><strong>360° Production Network</strong><span className="wg-network-progress"><Activity size={14}/> <b>{completed}/{total}</b> finished · {total-completed} remaining</span><button type="button" className="pi-button pi-outline" aria-pressed={expandedNetwork} onClick={()=>setExpandedNetwork(v=>!v)}>{expandedNetwork?"Exit full view":"⛶ Full view"}</button><button className="pi-button pi-outline" onClick={()=>void graphRef.current?.fitView()}>Fit view</button><button className="pi-button pi-outline" onClick={()=>setFocus("")}>Reset focus</button></div>
    {graphError&&<p role="alert">Network error: {graphError}</p>}
    <div className="wg-network-body"><div className="pi-radar-shell"><div ref={host} className="pi-radar-canvas"/></div>{focused&&<aside className="wg-network-inspector"><div className="wg-network-inspector-head"><h3>{focused.name}</h3><button type="button" className="pi-button pi-outline" onClick={()=>setFocus("")} aria-label="Close department details">×</button></div><p>{finished(focused.tasks)}/{focused.tasks.length} operations finished</p>{focused.tasks.map(t=><article key={t.id} data-wg-read-state={data.readState} className={`wg-operation wg-operation-${t.status}`} style={{width:"auto",marginBottom:10}}><h4>{t.step_name}</h4><span className="wg-operation-status">{label(t.status)}</span>{render(t,false)}</article>)}<h4>Actual dependency connections</h4>{linked.map(e=><p key={`${e.prerequisite_task_id}-${e.task_id}`} style={{fontSize:12}}>{tasks.find(t=>t.id===e.prerequisite_task_id)?.step_name||e.prerequisite_task_id} → {tasks.find(t=>t.id===e.task_id)?.step_name||e.task_id}</p>)}</aside>}</div>
    <div className="wg-network-departments">{groups.map(g=><button key={g.name} type="button" className="pi-button pi-outline" aria-pressed={focus===g.name} onClick={()=>setFocus(g.name)} style={{fontSize:11,padding:"5px 8px",borderColor:focus===g.name?"#1685e8":undefined}}>{g.name}</button>)}</div>
  </div>;
}

const ORDER_REGISTER_PATH = "/production/orders";
function readOrderRoute() {
  const match = window.location.pathname.match(/^\/production\/orders\/([^/]+)(?:\/products\/([^/]+))?\/(workflow|tasks|register)\/?$/);
  if (!match) return null;
  try { return { id: decodeURIComponent(match[1]), scope: match[2] ? decodeURIComponent(match[2]) : "all", view: match[3] as "workflow" | "tasks" | "register" }; } catch { return null; }
}
function writeOrderRoute(id?: string, view?: "workflow" | "tasks" | "register", scope = "all", replace = false) {
  const path = id && view ? `${ORDER_REGISTER_PATH}/${encodeURIComponent(id)}${scope === "all" ? "" : `/products/${encodeURIComponent(scope)}`}/${view}` : ORDER_REGISTER_PATH;
  if (window.location.pathname === path) return;
  window.history[replace ? "replaceState" : "pushState"]({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export default function ProductionIntelligence({ user, department, navigationTarget, ordersOnly = false }: { ordersOnly?: boolean; user: RoleUser; department?: string; navigationTarget?: {orderId: string | null; taskId: string | null} | null }) {
  const admin = user.role === "admin";
  const [orderNotice, setOrderNotice] = useState<{kind:"placed"|"updated"|"deleted";number:string}|null>(null);
  useEffect(()=>{if(!orderNotice)return;const timer=window.setTimeout(()=>setOrderNotice(null),4200);return()=>window.clearTimeout(timer);},[orderNotice]);
  const [orderSort,setOrderSort]=useState("default");
  const [orderView,setOrderView]=useState("list");
  const [tab, setTab] = useState<"overview" | "workflow" | "tasks" | "history" | "register">(ordersOnly && readOrderRoute() ? readOrderRoute()!.view : navigationTarget?.orderId && !department ? "tasks" : department ? "workflow" : "overview");
  const [orders, setOrders] = useState<Order[]>([]);
  const orderReads=useReadIndex("production-order",orders,o=>o.id,orderRevision);
  const [orderQuery, setOrderQuery] = useState("");
  const [orderStatus, setOrderStatus] = useState("all");
  const visibleOrders = orders.filter(o => (orderStatus === "all" || o.status === orderStatus) && [o.order_number, o.customer_name, o.product_name, o.nlp_number, o.customer_ot_number, o.customer_po_number, o.owner_name, o.current_stage, o.current_action, o.print_method].join(" ").toLowerCase().includes(orderQuery.trim().toLowerCase())).sort((a,b)=>orderSort==="progress"?percentage(b)-percentage(a):orderSort==="delivery"?(a.delivery_date||"9999").localeCompare(b.delivery_date||"9999"):0);
  const [myTasks, setMyTasks] = useState<Task[]>([]);
  const selectionKey = `wg360.production.order.${user.role}.${user.username || ""}`;
  const [selectedId, setSelectedId] = useState(() => {
    if (ordersOnly && readOrderRoute()) return readOrderRoute()!.id;
    if (navigationTarget?.orderId && !department) return navigationTarget.orderId;
    try { return sessionStorage.getItem(selectionKey) || ""; } catch { return ""; }
  });
  const rememberOrder = useCallback((id: string) => {
    try { if (id) sessionStorage.setItem(selectionKey, id); else sessionStorage.removeItem(selectionKey); } catch { /* Storage unavailable */ }
    setSelectedId(id);
  }, [selectionKey]);
  const [details, setDetails] = useState<OrderDetails | null>(null);
  const [productScope,setProductScope]=useState(() => ordersOnly ? readOrderRoute()?.scope || "all" : "all");

  const productLines=details?.order.id===selectedId?details?.designs||[]:orders.find(o=>o.id===selectedId)?.designs||[];
  const productReads=useReadIndex("production-product",Array.from(new Map([...orders.flatMap(o=>o.designs??[]),...productLines].map(d=>[d.id,d])).values()),d=>d.id,productRevision);
  const scopedProduct=productLines.find(d=>d.id===productScope);
  const matchesProduct=(t:Task)=>productScope==="all"||t.design_id===productScope;
  const productLabel=(d:ProductLine)=>`${d.print_method||"Product"}${productLines.filter(x=>x.print_method===d.print_method&&x.design_number<=d.design_number).length} · ${d.design_name}`;
  const productSelector=()=>productLines.length>0?<section className="wg-product-selector" aria-label="Product workflows"><div className="wg-product-heading"><strong>Product workflows</strong><small>{productLines.length} products</small></div><div className="wg-product-strip"><button type="button" aria-pressed={!scopedProduct} onClick={()=>changeProductScope("all")}><strong>All products</strong><small>{productLines.reduce((n,d)=>n+Number(d.completed_tasks||0),0)}/{productLines.reduce((n,d)=>n+Number(d.total_tasks||0),0)} operations</small></button>{productLines.map(d=>{const progress=d.total_tasks?Math.round(d.completed_tasks/d.total_tasks*100):0;return <button type="button" key={d.id} {...productReads.attrs(d)} aria-pressed={scopedProduct?.id===d.id} onClick={()=>{productReads.markRead(d);changeProductScope(d.id);}}><strong>{productLabel(d)}</strong><small>{Number(d.quantity).toLocaleString("en-IN")} pcs · {d.completed_tasks}/{d.total_tasks} · {progress}%</small><span className="wg-product-progress"><i style={{width:`${progress}%`}}/></span></button>})}</div>{scopedProduct&&<small className="wg-product-delivery">Delivery: {dateText(scopedProduct.delivery_date)}</small>}</section>:null;
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const eventReads=useReadIndex("production-event",events,e=>e.id,eventRevision);
  const [template, setTemplate] = useState<TemplateStep[]>([]);
  const [inheritedMasterCodes,setInheritedMasterCodes]=useState<string[]>([]);
  const [requiredByMethod,setRequiredByMethod]=useState<Record<string,string[]>>({});
  const [templateActive, setTemplateActive] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [master, setMaster] = useState<{master_id:string;customer:string;product:string;print_method:string;artwork_revision:number;sample_revision:number|null;library_key:string;sample_required:boolean;master_status:string}|null>(null);
  const [combinedIds,setCombinedIds]=useState<string[]>([]);
  const combinedRoute=new URLSearchParams(window.location.search).get("master_ids");
  const masterId = new URLSearchParams(window.location.search).get("master_id");
  const libraryKey = new URLSearchParams(window.location.search).get("library_key") || (masterId ? "sample:"+masterId : null) || (combinedRoute ? "sample:"+combinedRoute.split(",")[0] : null);
  const [masterError,setMasterError]=useState("");
  const clearMasterRoute=()=>{const url=new URL(window.location.href);url.searchParams.delete("master_ids");url.searchParams.delete("master_id");url.searchParams.delete("library_key");window.history.replaceState({},"",url.pathname+url.search+url.hash);};
  const [catalogError,setCatalogError]=useState("");
  const [resetConfirm,setResetConfirm]=useState(false);
  const [resetNotice,setResetNotice]=useState("");
  async function resetWorkflow(){
    if(busy)return;
    setBusy(true);setCatalogError("");setResetNotice("");
    try{
      const result=await api<{mandatory:number;always:number;conditional:number}>("/template/reset-workflow",{method:"POST",body:JSON.stringify({confirm:"RESET"})});
      setResetConfirm(false);
      setRequiredByMethod({OP:[],MOP:[],DP:[],WL:[]});setTemplateDependencies([]);setConditionalDependencies([]);
      setTemplate(old=>old.map(s=>({...s,is_required:false})));
      setSelectedSteps([]);setDesigns(old=>old.map(d=>({...d,codes:[]})));closeLine();
      setResetNotice(`Reset complete: ${result.mandatory} mandatory requirements and ${result.always+result.conditional} dependencies removed.`);
      try{await reloadTemplate();}catch{setCatalogError("Reset saved. Refresh the page before creating an order.");}
    }catch(e){setCatalogError(e instanceof Error?e.message:"Unable to reset workflow");}finally{setBusy(false);}
  }

  const [adding,setAdding]=useState(false);
  const [showOperationMaster,setShowOperationMaster]=useState(false);
  const [masterSearch,setMasterSearch]=useState("");
  const [masterMethod,setMasterMethod]=useState("");
  const [masterDepartment,setMasterDepartment]=useState("");
  const [masterRequirement,setMasterRequirement]=useState("");
  const [approvalRequired,setApprovalRequired]=useState(false);
  const [approver,setApprover]=useState("");
  const [approvers,setApprovers]=useState<{id:string;name:string;role:string}[]>([]);
  async function openOperation(step?:TemplateStep){setEditingStep(step?.id??null);setOperationRequired(step?.is_required??false);setOperationMethods(step?.applicable_methods??["OP","MOP","DP","WL"]);setNewName(step?.name??"");setNewDepartment(step?.department_id??"");setNewParents(step?templateDependencies.filter(d=>d.step_id===step.id&&template.some(t=>t.id===d.prerequisite_step_id)).map(d=>d.prerequisite_step_id):[]);setNewConditionalParents(step?conditionalDependencies.filter(d=>d.step_id===step.id&&template.some(t=>t.id===d.prerequisite_step_id)).map(d=>d.prerequisite_step_id):[]);setApprovalRequired(step?.requires_approval??false);setApprover(step?.approver_user_id??"");setApprovers([]);setCatalogError("");setAdding(true);try{const d=await api<{approvers:{id:string;name:string;role:string}[]}>("/approvers");setApprovers(d.approvers);}catch(e){setCatalogError(e instanceof Error?e.message:"Unable to load approvers");}}

  const [newName,setNewName]=useState("");
  const [operationMethods,setOperationMethods]=useState<string[]>(["OP","MOP","DP","WL"]);
  const [operationRequired,setOperationRequired]=useState(false);
  const [newDepartment,setNewDepartment]=useState("");
  const [newParents,setNewParents]=useState<string[]>([]);
  const [newConditionalParents,setNewConditionalParents]=useState<string[]>([]);
  const [conditionalDependencies,setConditionalDependencies]=useState<TemplateDependency[]>([]);
  const [editingStep,setEditingStep]=useState<string|null>(null);
  const [templateDependencies,setTemplateDependencies]=useState<TemplateDependency[]>([]);
  // Resolve active prerequisites by stable template IDs, including transitive links.
  function dependencyClosure(codes:string[], steps:TemplateStep[]=template, edges:TemplateDependency[]=templateDependencies):string[]{
    const byId=new Map(steps.map(t=>[t.id,t]));
    const byCode=new Map(steps.map(t=>[t.step_code,t]));
    const visited=new Set<string>(); const result=new Set<string>();
    function visit(id:string){if(visited.has(id))return;visited.add(id);const step=byId.get(id);if(master&&step&&inheritedMasterCodes.includes(step.step_code))return;if(step)result.add(step.step_code);for(const edge of edges)if(edge.step_id===id)visit(edge.prerequisite_step_id);}
    for(const code of codes){const step=byCode.get(code);if(step)visit(step.id);}
    return [...result];
  }
  const [showDependencyPreview,setShowDependencyPreview]=useState(false);
  function dependencyIssue(codes:string[]):string {
    const byId=new Map(template.map(t=>[t.id,t]));
    const byCode=new Map(template.map(t=>[t.step_code,t]));
    const selected=new Set(codes);
    const visiting=new Set<string>(), finished=new Set<string>();
    function visit(id:string):string {
      if(visiting.has(id))return "Circular workflow dependency detected.";
      if(finished.has(id))return "";
      const step=byId.get(id);
      if(master&&step&&inheritedMasterCodes.includes(step.step_code))return "";
      if(step&&!selected.has(step.step_code))return `Missing prerequisite: ${step.name}`;
      visiting.add(id);
      for(const e of templateDependencies)if(e.step_id===id){const issue=visit(e.prerequisite_step_id);if(issue)return issue;}
      visiting.delete(id);finished.add(id);return "";
    }
    for(const code of codes){const step=byCode.get(code);if(!step)return `Unknown operation: ${code}`;const issue=visit(step.id);if(issue)return issue;}
    return "";
  }
  function previewParents(id:string,codes:string[]):TemplateStep[]{
    const selected=new Set(codes), seen=new Set<string>(), result=new Map<string,TemplateStep>();
    function walk(child:string){for(const e of templateDependencies)if(e.step_id===child&&!seen.has(e.prerequisite_step_id)){seen.add(e.prerequisite_step_id);const step=template.find(t=>t.id===e.prerequisite_step_id);if(master&&step&&inheritedMasterCodes.includes(step.step_code))continue;if(step&&selected.has(step.step_code))result.set(step.id,step);else walk(e.prerequisite_step_id);}}
    walk(id);for(const e of conditionalDependencies)if(e.step_id===id){const step=template.find(t=>t.id===e.prerequisite_step_id);if(step&&selected.has(step.step_code))result.set(step.id,step);}return [...result.values()];
  }
  function toggleDependency(code:string,checked:boolean){
    const codes=designs[activeDesign]?.codes||[];setCatalogError("");
    if(checked){const next=dependencyClosure([...codes,code,...mandatoryCodes]);const invalid=template.filter(t=>next.includes(t.step_code)&&!applicable(t,workflowMethod));if(!master&&invalid.length){setCatalogError("Incompatible prerequisites: "+invalid.map(t=>t.name).join(", "));return;}updateDesign(activeDesign,{codes:next});return;}
    const remaining=codes.filter(c=>c!==code);
    const dependents=remaining.filter(c=>dependencyClosure([c]).includes(code));
    if(dependents.length||dependencyClosure(
  master
    ? mandatoryCodes
    : requiredCodesForMethod(workflowMethod)
).includes(code)){setCatalogError("Cannot remove required prerequisite: "+(dependents.map(c=>template.find(t=>t.step_code===c)?.name||c).join(", ")||"mandatory operation"));return;}
    updateDesign(activeDesign,{codes:remaining});
  }

  const [departments,setDepartments]=useState<{id:string;name:string}[]>([]);
  async function reloadTemplate(){const d=await api<{template:{is_active:boolean};steps:TemplateStep[];dependencies:TemplateDependency[];conditional_dependencies?:TemplateDependency[];required_by_method:Record<string,string[]>;inherited_master_codes:string[]}>("/template");if(!d.required_by_method || !["OP","MOP","DP","WL"].every(m=>Array.isArray(d.required_by_method[m])))throw new Error("Production safety policy unavailable. Update backend before creating orders.");if(!Array.isArray(d.inherited_master_codes))throw new Error("Order Library policy unavailable. Update backend.");setInheritedMasterCodes(d.inherited_master_codes);setRequiredByMethod(d.required_by_method);setTemplateDependencies(d.dependencies||[]);setConditionalDependencies(d.conditional_dependencies||[]);setTemplate(d.steps);setTemplateActive(d.template.is_active);setSelectedSteps(old=>old.filter(code=>d.steps.some(s=>s.step_code===code)));setDesigns(old=>old.map(item=>({...item,codes:item.codes.filter(code=>d.steps.some(s=>s.step_code===code))})));}
  function operationMethodIssue(): string {
    for(const parent of template){
      const methods=parent.applicable_methods??["OP","MOP","DP","WL"];
      if(newParents.includes(parent.id)&&!operationMethods.every(m=>methods.includes(m)))return `${parent.name}: Always requires all selected production methods.`;
      if(newConditionalParents.includes(parent.id)&&!operationMethods.some(m=>methods.includes(m)))return `${parent.name}: If selected requires at least one shared production method.`;
    }
    return "";
  }
  async function addOperation(){if(template.some(s=>s.id!==editingStep&&s.department_id===newDepartment&&s.name.trim().toLowerCase()===newName.trim().toLowerCase())){setCatalogError("An active operation with this name already exists in this department.");return;}const issue=operationMethodIssue();if(issue){setCatalogError(issue);return;}setBusy(true);setCatalogError("");try{const d=await api<{step:TemplateStep}>(editingStep?`/template/steps/${editingStep}`:"/template/steps",{method:editingStep?"PATCH":"POST",body:JSON.stringify({name:newName,department_id:newDepartment,prerequisite_ids:newParents,conditional_prerequisite_ids:newConditionalParents,applicable_methods:operationMethods,is_required:operationRequired,requires_approval:approvalRequired,approver_user_id:approvalRequired?approver:null})});await reloadTemplate();if(!editingStep){setSelectedSteps(old=>[...old,d.step.step_code]);setDesigns(old=>old.map((item,i)=>i===activeDesign?{...item,codes:[...item.codes,d.step.step_code]}:item));}setAdding(false);setNewName("");setNewParents([]);setNewConditionalParents([]);setEditingStep(null);}catch(e){setCatalogError(e instanceof Error?e.message:"Unable to add operation");}finally{setBusy(false);}}
  const [archivedOperations,setArchivedOperations]=useState<TemplateStep[]|null>(null);
  async function openArchivedOperations(){setBusy(true);setCatalogError("");try{const d=await api<{steps:TemplateStep[]}>("/template/archived");setArchivedOperations(d.steps);}catch(e){setCatalogError(e instanceof Error?e.message:"Unable to load inactive operations");}finally{setBusy(false);}}
  async function reactivateOperation(s:TemplateStep){if(template.some(t=>t.department_id===s.department_id&&t.name.trim().toLowerCase()===s.name.trim().toLowerCase())){setCatalogError("An active operation with this name already exists in this department.");return;}if(!window.confirm(`Reactivate ${s.name} for future orders?`))return;setBusy(true);setCatalogError("");try{await api(`/template/steps/${s.id}/availability`,{method:"PATCH",body:JSON.stringify({active:true})});await reloadTemplate();const d=await api<{steps:TemplateStep[]}>("/template/archived");setArchivedOperations(d.steps);}catch(e){setCatalogError(e instanceof Error?e.message:"Unable to reactivate operation");}finally{setBusy(false);}}
  const [permanentTarget,setPermanentTarget]=useState<TemplateStep|null>(null);
  const [permanentError,setPermanentError]=useState("");
  const [permanentDone,setPermanentDone]=useState(false);
  function permanentlyDeleteOperation(s:TemplateStep){setPermanentError("");setPermanentDone(false);setPermanentTarget(s);}
  async function confirmPermanentDelete(s:TemplateStep){
    if(busy||permanentDone)return;
    setPermanentError("");
    setBusy(true);setCatalogError("");
    try{
      await api(`/template/steps/${s.id}/permanent`,{method:"DELETE"});
      setSelectedSteps(old=>old.filter(code=>code!==s.step_code));
      setDesigns(old=>old.map(item=>({...item,codes:item.codes.filter(code=>code!==s.step_code)})));
      setArchivedOperations(old=>old===null?null:old.filter(item=>item.id!==s.id));
      setPermanentDone(true);
      try{await reloadTemplate();}catch{setPermanentError("Operation deleted. Refresh the page to update the list.");}
    }catch(e){setPermanentError(e instanceof Error?e.message:"Unable to permanently delete operation");}finally{setBusy(false);}
  }
  async function deleteOperation(s:TemplateStep){if(!window.confirm(`Deactivate ${s.name} for future orders? Existing orders are unchanged.`))return;setBusy(true);setCatalogError("");try{await api(`/template/steps/${s.id}`,{method:"DELETE"});await reloadTemplate();}catch(e){setCatalogError(e instanceof Error?e.message:"Unable to remove operation");}finally{setBusy(false);}}

  const [registerFields,setRegisterFields]=useState<RegisterFields>(emptyRegister);
  const [registerEmployees,setRegisterEmployees]=useState<RegisterEmployee[]>([]);
  const [ownerError,setOwnerError]=useState("");
  const [editingRegister,setEditingRegister]=useState<Order|null>(null);
  const [deleting,setDeleting]=useState<Order|null>(null);
  async function removeOrder(){if(!admin||busy||!deleting)return;setBusy(true);setError("");try{await api(`/orders/${deleting.id}`,{method:"DELETE",body:JSON.stringify({confirmation:deleting.order_number})});if(selectedId===deleting.id){rememberOrder("");setDetails(null);setEvents([]);}setOrders(previous=>previous.filter(o=>o.id!==deleting.id));setExpandedOrders(previous=>previous.filter(id=>id!==deleting.id));setOrderNotice({kind:"deleted",number:deleting.order_number});setDeleting(null);await refresh();}catch(e){setError(e instanceof Error?e.message:"Delete failed");}finally{setBusy(false);}}
  const [expandedOrders,setExpandedOrders]=useState<string[]>([]);
  const [editFields,setEditFields]=useState<RegisterFields>(emptyRegister);
  useEffect(()=>{if(!admin)return;let live=true;fetch("/api/employees",{headers:authHeaders()}).then(async r=>{if(!r.ok)throw new Error("Unable to load order owners");return r.json();}).then(d=>{if(live)setRegisterEmployees((d.employees||[]).filter((e:RegisterEmployee)=>e.employment_status==="active"));}).catch(e=>{if(live)setOwnerError(e.message);});return()=>{live=false;};},[admin]);
  function openRegisterEdit(order:Order){const fields=emptyRegister();for(const key of Object.keys(fields) as (keyof RegisterFields)[])fields[key]=order[key]||"";fields.order_date=fields.order_date.slice(0,10);setEditFields(fields);setError("");setEditingRegister(order);}
  async function saveRegister(event:FormEvent){event.preventDefault();if(!editingRegister)return;setBusy(true);setError("");try{const payload=registerPayload(editFields);if(editFields.owner_employee_id===(editingRegister.owner_employee_id||""))delete payload.owner_employee_id;await api(`/orders/${editingRegister.id}/register`,{method:"PATCH",body:JSON.stringify(payload)});setOrderNotice({kind:"updated",number:editingRegister.order_number});setEditingRegister(null);await refresh();}catch(e){setError(e instanceof Error?e.message:"Unable to update register");}finally{setBusy(false);}}
  const [customer, setCustomer] = useState("");
  const [product, setProduct] = useState("");
  const [designs, setDesigns] = useState<{name:string; quantity:string; method:string; delivery:string; codes:string[]; lineId?:string}[]>([]);
  const methods = ["OP","MOP","DP","WL"] as const;
  const [activeDesign,setActiveDesign]=useState(0);
  const [focusedMethod,setFocusedMethod]=useState<string>("");
  const workflowMethod=designs[activeDesign]?.method || focusedMethod || "OP";
  const applicable=(step:TemplateStep,method:string)=>!step.applicable_methods || step.applicable_methods.includes(method);
  const masterTemplate=template.filter(t=>!inheritedMasterCodes.includes(t.step_code)&&(!master||applicable(t,master.print_method)));
  const methodTemplate=template.filter(t=>applicable(t,workflowMethod));
  const requiredCodesForMethod = (method: string) => requiredByMethod[method] || [];
  const methodCodes = (codes: string[], method: string) =>
  dependencyClosure(
    [...new Set([
      ...codes,
      ...requiredCodesForMethod(method)
    ])].filter(c =>
      template.some(t =>
        t.step_code === c && applicable(t, method)
      )
    )
  ).filter(c =>
    template.some(t =>
      t.step_code === c && applicable(t, method)
    )
  );
  const unit="pieces";
  const [priority,setPriority]=useState("normal");
  const [totalInput,setTotalInput]=useState("");
  const [lineDraft,setLineDraft]=useState<{index:number; row:(typeof designs)[number]}|null>(null);
  const [lineError,setLineError]=useState("");
  const [confirmLineDelete,setConfirmLineDelete]=useState(false);
  const lineSequence=useRef<Record<string,number>>({OP:0,MOP:0,DP:0,WL:0});
  const lineLabel=(d:(typeof designs)[number],i:number)=>designs.filter(x=>x.method===d.method).length<=1?d.method:d.method+(designs.slice(0,i+1).filter(x=>x.method===d.method).length);
  const designLabel=(d:(typeof designs)[number])=>d.name.trim()||product.trim();
  const orderRows=designs.filter(d=>Number(d.quantity)>0);
  const allocation=Object.fromEntries(methods.map(m=>[m,designs.filter(d=>d.method===m).reduce((n,d)=>n+Number(d.quantity||0),0)]));
  const allocated=designs.reduce((n,d)=>n+Number(d.quantity||0),0);
  const quantity=combinedIds.length?allocated:Number(totalInput);
  const remaining=quantity-allocated;
  const allocationFull=Number.isSafeInteger(quantity)&&quantity>0&&remaining<=0;
  const quantityValid=(!combinedIds.length||orderRows.length===combinedIds.length)&&designs.length>0&&designs.length<=100&&Number.isSafeInteger(quantity)&&quantity>0&&remaining===0&&orderRows.length>0&&orderRows.every(d=>designLabel(d)&&Number.isSafeInteger(Number(d.quantity))&&Number(d.quantity)>0&&d.codes.length>0&&d.codes.length<=100);
  const dueDate=orderRows.every(d=>d.delivery)?orderRows.map(d=>d.delivery).sort().slice(-1)[0]||null:null;
  function updateDesign(index:number, patch:Partial<(typeof designs)[number]>) {setDesigns(old=>old.map((d,i)=>i===index?{...d,...patch}:d));}
  function enterMethod(method:string, patch:Partial<(typeof designs)[number]>){
    const index=designs.findIndex(d=>d.method===method);
    setFocusedMethod(method);if(index>=0){updateDesign(index,patch);setActiveDesign(index);return;}
    if(busy||allocationFull||designs.length>=100||(!patch.quantity&&!patch.name))return;
    lineSequence.current[method]++;
    setDesigns(old=>[...old,{name:"",quantity:"",method,delivery:"",codes:methodCodes(selectedSteps,method),lineId:method+lineSequence.current[method],...patch}]);
    setActiveDesign(designs.length);
  }
  function openLine(method:string,index=-1,copy?: (typeof designs)[number]){
    if(index<0&&(designs.length>=100||allocationFull))return;
    const existing=designs.find(d=>d.method===method);
    const row=index>=0?{...designs[index],codes:[...designs[index].codes]}:{name:copy?.name||"",quantity:copy?.quantity||"",method,delivery:copy?.delivery||existing?.delivery||"",codes:methodCodes(copy?.codes??existing?.codes??selectedSteps,method),lineId:method+(lineSequence.current[method]+1)};
    setLineDraft({index,row});setLineError("");setConfirmLineDelete(false);
  }
  function copyDirectLine(index:number){
    const source=designs[index];if(!source||busy||allocationFull||designs.length>=100)return;
    const n=Number(source.quantity);if(!Number.isSafeInteger(n)||n<=0)return;
    if(totalInput!==""&&n>remaining){openLine(source.method,-1,source);return;}
    lineSequence.current[source.method]++;
    setDesigns(old=>[...old,{...source,codes:[...source.codes],lineId:source.method+lineSequence.current[source.method]}]);setActiveDesign(designs.length);
  }
  function closeLine(){setLineDraft(null);setLineError("");setConfirmLineDelete(false);}
  function saveLine(){if(!lineDraft)return;const {index,row}=lineDraft;const n=Number(row.quantity);const available=quantity-allocated+(index>=0?Number(designs[index].quantity):0);if(!Number.isSafeInteger(n)||n<=0){setLineError("Enter a positive whole-number quantity.");return;}if(totalInput!==""&&(!Number.isSafeInteger(quantity)||quantity<=0||n>available)){setLineError("Quantity exceeds available allocation or total quantity is invalid.");return;}if(index<0){lineSequence.current[row.method]++;setDesigns(old=>[...old,row]);setActiveDesign(designs.length);}else{updateDesign(index,row);setActiveDesign(index);}closeLine();}
  function removeLine(){if(!lineDraft||lineDraft.index<0)return;const index=lineDraft.index;setDesigns(old=>old.filter((_,i)=>i!==index));setActiveDesign(i=>Math.max(0,i>index?i-1:i===index?Math.min(i,designs.length-2):i));closeLine();}
  const [selectedSteps, setSelectedSteps] = useState<string[]>([]);
  useEffect(()=>{
    if(!ordersOnly||!libraryKey||(!admin&&user.role!=="employee"))return;
    const controller=new AbortController();
    (async()=>{try{
      const response=await fetch("/api/pre-order/master-library/orders",{headers:authHeaders(),signal:controller.signal});
      if(!response.ok)throw new Error("Unable to load approved master");
      const rows=await response.json();
      const item=Array.isArray(rows)?rows.find(x=>x.library_key===libraryKey):null;
      if(!item||!["ready_for_po","filed_pending_conversion"].includes(item.master_status)||!["OP","DP","WL"].includes(item.print_method))throw new Error("Master is not ready for production");
      if(controller.signal.aborted)return;
      if(combinedRoute){
        const ids=combinedRoute.split(",");
        if(ids.length<2||ids.length>50||new Set(ids).size!==ids.length||ids.some(id=>!(/^[1-9][0-9]{0,18}$/).test(id)))throw new Error("Invalid combined master selection");
        const selected=ids.map(id=>rows.find((x:any)=>x.library_key==="sample:"+id));
        if(selected.some((x:any)=>!x||!x.sample_required||x.production_linked||!["ready_for_po","filed_pending_conversion"].includes(x.master_status)||x.customer!==item.customer||x.print_method!==item.print_method||x.request_id==null||x.product_id==null||String(x.request_id)!==String(item.request_id)||String(x.product_id)!==String(item.product_id)||String(x.artwork_revision)!==String(item.artwork_revision)))throw new Error("Select unlinked filed masters from the same artwork group and printing method.");
        setCombinedIds(ids);setMaster(item);setCustomer(item.customer);setProduct(selected.map((x:any)=>x.product).join(" / "));setTotalInput("");setRegisterFields({...emptyRegister(),order_source:"Order Library"});setDesigns(selected.map((x:any,i:number)=>({name:x.product,quantity:"",method:x.print_method,delivery:"",codes:[],lineId:x.print_method+(i+1)})));setActiveDesign(0);setShowCreate(true);return;
      }
      setCombinedIds([]);setMaster(item);setCustomer(item.customer);setProduct(item.product);setTotalInput("");setRegisterFields({...emptyRegister(),order_source:"Order Library"});setDesigns([{name:item.product,quantity:"",method:item.print_method,delivery:"",codes:[],lineId:item.print_method+"1"}]);setActiveDesign(0);setShowCreate(true);
    }catch(e){if(!controller.signal.aborted)setMasterError(e instanceof Error?e.message:String(e));}})();
    return()=>controller.abort();
  },[admin,ordersOnly,libraryKey,user.role,combinedRoute]);
  const mandatoryCodes=master?requiredCodesForMethod(master.print_method).filter(c=>!inheritedMasterCodes.includes(c)):[];
  useEffect(()=>{if(master&&template.length)setDesigns(old=>old.map(d=>({...d,codes:Array.from(new Set([...d.codes,...mandatoryCodes]))})));},[master,template]);
  useEffect(()=>{if(!template.length)return;setDesigns(old=>{let changed=false;const next=old.map(d=>{const codes=master?dependencyClosure([...d.codes,...mandatoryCodes]):methodCodes(d.codes,d.method);if(codes.length===d.codes.length&&codes.every(c=>d.codes.includes(c)))return d;changed=true;return {...d,codes};});return changed?next:old;});},[template,templateDependencies,designs,master,requiredByMethod,inheritedMasterCodes]);
  const [mapView, setMapView] = useState(true);
  const [filter, setFilter] = useState("all");
  const [taskQuery, setTaskQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [taskSort, setTaskSort] = useState("operation");
  const [taskGroup, setTaskGroup] = useState("none");
  const [taskView,setTaskView]=useState<"list"|"card">("card");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const pendingOrder = useRef((ordersOnly ? readOrderRoute()?.id : null) || navigationTarget?.orderId || "");
  const [highlight, setHighlight] = useState(navigationTarget?.taskId || "");
  const targetCard = useRef<HTMLDivElement>(null);
  const refresh = useCallback(async () => {
    if (!admin && ordersOnly) { setLoading(false); return; }
    try {
      const orderData = await api<{ orders: Order[] }>("/orders");
      setOrders(orderData.orders || []);
      let remembered = "";
      try { remembered = sessionStorage.getItem(selectionKey) || ""; } catch { /* Storage unavailable */ }
      const available = orderData.orders || [];
      const target = pendingOrder.current;
      pendingOrder.current = "";
      if (target && !available.some(o => o.id === target)) { setError("The requested production order is no longer available."); setHighlight(""); setTab("overview"); if (ordersOnly) writeOrderRoute(undefined, undefined, "all", true); }
      rememberOrder(target && available.some(o => o.id === target) ? target : available.some(o => o.id === remembered) ? remembered : department ? "" : available[0]?.id || "");
      if (!admin) {
        const queue = await api<{ tasks: Task[] }>("/my-tasks");
        setMyTasks(queue.tasks || []);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load production data"); }
    finally { setLoading(false); }
  }, [admin, department, selectionKey, rememberOrder, ordersOnly]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!selectedId) { setDetails(null); setEvents([]); return; }
    let live = true;
    let pending = false;
    async function syncOrder() {
      if (!live || pending) return;
      pending = true;
      try {
        const [d, h] = await Promise.all([api<OrderDetails>(`/orders/${selectedId}`), api<{ events: HistoryEvent[] }>(`/orders/${selectedId}/history`)]);
        if (live) { setDetails(d); setEvents(h.events || []); }
      } catch (e) { if (live) setError(e instanceof Error ? e.message : "Could not sync order"); }
      finally { pending = false; }
    }
    void syncOrder();
    const timer = window.setInterval(() => { if (!document.hidden) void syncOrder(); }, 5000);
    const onFocus = () => { void syncOrder(); };
    window.addEventListener("focus", onFocus);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [selectedId, orders]);
  useEffect(() => {
    if (!admin && !(ordersOnly && libraryKey && user.role === "employee")) return;
    api<{departments:{id:string;name:string}[]}>("/departments").then(d=>setDepartments(d.departments)).catch(e=>setCatalogError(e.message));
    api<{ template: { is_active: boolean }; steps: TemplateStep[]; dependencies:TemplateDependency[];conditional_dependencies?:TemplateDependency[];required_by_method:Record<string,string[]>;inherited_master_codes:string[] }>("/template").then((d) => {
      if(!d.required_by_method || !["OP","MOP","DP","WL"].every(m=>Array.isArray(d.required_by_method[m])))throw new Error("Production safety policy unavailable. Update backend before creating orders.");if(!Array.isArray(d.inherited_master_codes))throw new Error("Order Library policy unavailable. Update backend.");setInheritedMasterCodes(d.inherited_master_codes);setRequiredByMethod(d.required_by_method);setTemplateDependencies(d.dependencies||[]);setConditionalDependencies(d.conditional_dependencies||[]);
      setTemplate(d.steps || []); setTemplateActive(Boolean(d.template?.is_active));
      setSelectedSteps((old) => dependencyClosure(old.length ? old : (d.steps || []).filter((s) => s.is_required).map((s) => s.step_code),d.steps||[],d.dependencies||[]));
    }).catch((e) => setError(e.message));
  }, [admin, ordersOnly, libraryKey, user.role]);

  useEffect(() => {
    if (!highlight || loading || tab !== "tasks" || details?.order.id !== selectedId) return;
    if (!details.tasks.some(t => t.id === highlight)) { setMessage("The requested operation is no longer available in this order."); setHighlight(""); return; }
    const frame = requestAnimationFrame(() => targetCard.current?.scrollIntoView({block:"center", behavior:"smooth"}));
    return () => cancelAnimationFrame(frame);
  }, [highlight, loading, tab, details, selectedId]);
  const tasks = (admin ? details?.tasks || [] : myTasks.filter((t) => t.order_id === selectedId)).filter(t => !department || t.department_name === department);
  const taskReads=useReadIndex("production-task",admin?(details?.tasks??[]):myTasks,t=>t.id,taskRevision);
  const departmentName = (t: Task) => t.department_name || "Not assigned";
  const employeeName = (t: Task) => [t.first_name, t.last_name].filter(Boolean).join(" ") || "Not assigned";
  const taskDepartments = Array.from(new Set(tasks.map(departmentName))).sort();
  const taskValue = (t: Task, field: string) => field === "department" ? departmentName(t) : field === "employee" ? employeeName(t) : field === "status" ? label(t.status) : t.step_name;
  const visibleTasks = tasks.filter(t => matchesProduct(t) && (filter === "all" || t.status === filter) && (departmentFilter === "all" || departmentName(t) === departmentFilter) && [t.step_name, departmentName(t), employeeName(t)].join(" ").toLowerCase().includes(taskQuery.trim().toLowerCase())).sort((a,b) => taskValue(a,taskSort).localeCompare(taskValue(b,taskSort)) || a.step_name.localeCompare(b.step_name));
  const groupedTasks = new Map<string, Task[]>();
  visibleTasks.forEach(t => { const key = taskValue(t, taskGroup); groupedTasks.set(key, [...(groupedTasks.get(key) || []), t]); });
  const counts = useMemo(() => {
    const all = (admin ? details?.tasks || [] : myTasks.filter(t => t.order_id === selectedId)).filter(t => (!department || t.department_name === department)&&(!scopedProduct||t.design_id===scopedProduct.id));
    return { ready: all.filter((t) => t.status === "ready").length, active: all.filter((t) => t.status === "in_progress").length, approval: all.filter((t) => t.status === "awaiting_approval").length, done: all.filter((t) => ["completed", "skipped"].includes(t.status)).length };
  }, [admin, details, myTasks, department, selectedId, scopedProduct]);

  const ordered = useMemo(() => {
    const pending = [...(details?.tasks || [])];
    const result: Task[] = [];
    const ids = new Set(pending.map(t => t.id));
    const done = new Set<string>();
    while (pending.length) {
      const index = pending.findIndex(t => (details?.dependencies || []).filter(e => e.task_id === t.id).every(e => !ids.has(e.prerequisite_task_id) || done.has(e.prerequisite_task_id)));
      if (index < 0) { result.push(...pending); break; }
      const [task] = pending.splice(index, 1); result.push(task); done.add(task.id);
    }
    return result.filter(t => (!department || t.department_name === department) && (!scopedProduct || t.design_id===scopedProduct.id));
  }, [details, department, scopedProduct]);
  const done = ordered.filter(t => ["completed", "skipped"].includes(t.status)).length;
  const progress = ordered.length ? Math.round(done / ordered.length * 100) : 0;
  const prerequisites = (t: Task) => (details?.dependencies || []).filter(e => e.task_id === t.id).map(e => details?.tasks.find(x => x.id === e.prerequisite_task_id)?.step_name || e.prerequisite_task_id);
  const canAct = (t: Task) => admin || myTasks.some(x => x.id === t.id);
  const [batch,setBatch]=useState<{task:Task;action:"start"|"complete";ids:string[]}|null>(null);
  const batchCandidates=(t:Task,action:"start"|"complete")=>tasks.filter(x=>x.order_id===t.order_id && x.design_id && x.step_code===t.step_code && x.department_name===t.department_name && canAct(x) && (action==="start"?x.status==="ready":["in_progress","needs_correction"].includes(x.status)));
  async function saveBatch(){
    if(!batch||batch.ids.length<2)return;
    const note=batch.action==="complete"?window.prompt("Completion note (optional):",""):"";
    if(note===null)return;
    setBusy(true);setError("");setMessage("");
    try{await api(`/orders/${batch.task.order_id}/tasks/batch`,{method:"PATCH",body:JSON.stringify({task_ids:batch.ids,action:batch.action,note})});setBatch(null);setMessage("Combined operation saved.");await refresh();}catch(e){setError(e instanceof Error?e.message:"Batch failed");}finally{setBusy(false);}
  }
  function taskActions(t: Task) {
    return <div className="pi-stage-actions">{isVerification(t.step_code)&&<VerificationStudio key={t.id+t.status} taskId={t.id} code={t.step_code} submit={canAct(t)&&["in_progress","needs_correction"].includes(t.status)} refresh={()=>void refresh()}/>} {canAct(t) && t.status === "ready" && <button disabled={busy} onClick={() => void act(t, "start")}>Start task</button>}{!isVerification(t.step_code) && canAct(t) && ["in_progress", "needs_correction"].includes(t.status) && <button disabled={busy} onClick={() => void act(t, "complete")}>Submit completion</button>}{admin && t.status === "awaiting_approval" && <button disabled={busy} onClick={() => void act(t, "review")}>Review</button>}{(["start","complete"] as const).map(action=>canAct(t)&&batchCandidates(t,action).some(x=>x.id===t.id)&&batchCandidates(t,action).length>1?<button key={action} disabled={busy} onClick={()=>setBatch({task:t,action,ids:[t.id]})}>{action==="start"?"Start multiple products":"Complete multiple products"}</button>:null)}{batch?.task.id===t.id&&<div style={{padding:10,border:"1px solid #cbd5e1",borderRadius:8}}><strong>Select products — {batch.action}</strong>{batchCandidates(t,batch.action).map(x=><label key={x.id} style={{display:"flex",gap:8,padding:5}}><input type="checkbox" checked={batch.ids.includes(x.id)} onChange={e=>setBatch(old=>old?{...old,ids:e.target.checked?[...old.ids,x.id]:old.ids.filter(id=>id!==x.id)}:null)}/>{productLines.find(d=>d.id===x.design_id)?productLabel(productLines.find(d=>d.id===x.design_id)!):x.design_id}</label>)}<button disabled={busy||batch.ids.length<2} onClick={()=>void saveBatch()}>Confirm {batch.ids.length} products</button><button disabled={busy} onClick={()=>setBatch(null)}>Cancel</button></div>}<IndividualTaskHistory key={t.id} taskId={t.id}/></div>;
  }
  function operationContent(t:Task, external=false) {
    if(external)return null;
    return <div className="wg-operation-details nodrag nopan nowheel"><div><UserRound size={15}/><span>Assigned employee<strong>{[t.first_name,t.last_name].filter(Boolean).join(" ")||"Not assigned"}</strong></span></div><div><ShieldCheck size={15}/><span>Approval required<strong>{t.requires_approval?"Yes":"No"}</strong></span></div><section><small>PREREQUISITES</small>{prerequisites(t).map((name,i)=><p key={i}>{name}</p>)}{!prerequisites(t).length&&<p>None</p>}</section>{t.description&&<section><small>INSTRUCTIONS</small><p>{t.description}</p></section>}{t.completion_note&&<section><small>COMPLETION NOTE</small><p>{t.completion_note}</p></section>}{taskActions(t)}</div>;
  }
  
function register(items: Task[], layout: "list"|"card" = "card") {
  return (
    <div className={`wg-operation-register oc-register wg-task-layout-${layout}`}>
      {items.map(t => (
        <div key={t.id} {...taskReads.attrs(t)} ref={t.id === highlight ? targetCard : undefined} className={`wg-task-item ${t.id === highlight ? "wg-task-highlight" : ""}`}>
        <div className="wg-task-product">{productLines.find(d=>d.id===t.design_id)?productLabel(productLines.find(d=>d.id===t.design_id)!):"Order operation"}</div><OperationCard
          key={t.id}
          task={t}
          onRead={()=>taskReads.markRead(t)}
          all={details?.tasks || tasks}
          dependencies={details?.dependencies || []}
          events={events}
          actions={taskActions(t)}
          scope={selectionKey}
          admin={admin && details?.order.status === "active"}
          onUpdated={refresh}
        />
        </div>
      ))}

      {!items.length && <p>No matching operations.</p>}
    </div>
  );
}


  async function act(task: Task, action: "start" | "complete" | "review") {
    let body: object | undefined;
    if (action === "complete") {
      const note = window.prompt("Completion note (optional):", "");
      if (note === null) return;
      body = { note };
    }
    if (action === "review") {
      const decision = window.confirm(`Approve ${task.step_name}?\nChoose Cancel to enter a rejection reason.`) ? "approved" : "rejected";
      const comment = decision === "rejected" ? window.prompt("Reason for rejection (required):") : window.prompt("Approval comment (optional):", "");
      if (comment === null || (decision === "rejected" && !comment.trim())) return;
      body = { decision, comment };
    }
    setBusy(true); setError(""); setMessage("");
    try {
      await api(`/tasks/${task.id}/${action}`, { method: "PATCH", body: body ? JSON.stringify(body) : undefined });
      setMessage(`${task.step_name}: action saved successfully.`);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Action failed"); }
    finally { setBusy(false); }
  }

  async function createOrder(event: FormEvent) {
    event.preventDefault();
    if(!["OP","MOP","DP","WL"].every(m=>Array.isArray(requiredByMethod[m]))){setError("Production safety policy unavailable. Reload the page.");return;}
    setError(""); setMessage("");
    if (!admin && !master) { setError("Select an approved master first."); return; }
    if(master&&(!registerFields.nlp_number.trim()||!registerFields.customer_po_number.trim()||mandatoryCodes.some(c=>!template.some(t=>t.step_code===c)))){setError("NLP number, PO number and configured verification operations are required.");return;}
    if (!quantityValid) {setError("Enter a positive total quantity, allocate it fully, and select operations for every product line.");return;}
    if (!orderRows.length || orderRows.some(d=>!d.codes.length||d.codes.length>100)) {setError("Each active print method requires 1–100 operations.");return;}
    for(const row of orderRows){if(!master&&dependencyClosure(row.codes).some(c=>template.some(t=>t.step_code===c&&!applicable(t,row.method)))){setError(`${designLabel(row)}: incompatible method prerequisite.`);return;}const issue=dependencyIssue([...new Set([...row.codes,...mandatoryCodes])]);if(issue){setError(`${designLabel(row)}: ${issue}`);return;}}
    if (!master) {
  for (const row of orderRows) {
    const required = requiredCodesForMethod(row.method);

    const missing = required.filter(code =>
      !template.some(t =>
        t.step_code === code &&
        applicable(t, row.method)
      ) || !row.codes.includes(code)
    );

    if (missing.length) {
      setError(
        `${designLabel(row)}: Missing mandatory operations: ${missing.join(", ")}`
      );
      return;
    }
  }
}
    setBusy(true);
    try {
      const data = await api<{ order: Order }>("/orders", { method: "POST", body: JSON.stringify({
        ...(combinedIds.length?{master_ids:combinedIds}:master?(master.sample_required?{master_id:String(master.master_id)}:{approved_record_id:String(master.master_id)}):{}), customer_name: customer, product_name: combinedIds.length?designs[0].name:product, quantity: Number(quantity), print_allocations: allocation, unit, priority,
        delivery_date: dueDate, ...registerPayload(registerFields), print_method: new Set(orderRows.map(d=>d.method)).size===1 ? orderRows[0].method : null,
        designs: orderRows.map(d=>({design_name:designLabel(d),quantity:Number(d.quantity),unit,print_method:d.method,delivery_date:d.delivery || null,selected_step_codes:dependencyClosure([...d.codes,...mandatoryCodes])})),
      }) });
      clearMasterRoute();setMaster(null);setCombinedIds([]);setShowCreate(false); setRegisterFields(emptyRegister()); setCustomer(""); setProduct("");  setDesigns([]);setActiveDesign(0);setFocusedMethod("");setTotalInput("");lineSequence.current={OP:0,MOP:0,DP:0,WL:0};closeLine();
      setOrderNotice({kind:"placed",number:data.order.order_number});
      await refresh(); rememberOrder(data.order.id); setOrderQuery(""); setOrderStatus("all"); setTab("overview");
    } catch (e) { setError(e instanceof Error ? e.message : "Order creation failed"); }
    finally { setBusy(false); }
  }

  
function closeCreate() {
  if (busy) return;

  if (!admin && ordersOnly) {
    window.location.replace("/dashboard?workspace=master-library");
    return;
  }

  setShowCreate(false);

  if (master) {
    clearMasterRoute();
    setMaster(null);setCombinedIds([]);
    setCustomer("");
    setProduct("");
    setTotalInput("");
    setDesigns([]);
    setRegisterFields(emptyRegister());
    setActiveDesign(0);
    setFocusedMethod("");
    closeLine();
  }
}

  const departmentStudio = Boolean(department);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [commandExpanded, setCommandExpanded] = useState(false);
  useEffect(() => { if (!commandExpanded) return; const close = (e: KeyboardEvent) => { if (e.key === "Escape") setCommandExpanded(false); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [commandExpanded]);
  useEffect(() => {
    if ((tab !== "workflow" && tab !== "overview") || departmentStudio) return;
    const root = workspaceRef.current;
    if (!root) return;
    root.scrollIntoView({block: "nearest"});
    const resize = () => {
      const top = Math.max(0, root.getBoundingClientRect().top);
      root.style.setProperty("--pi-workspace-height", `${Math.max(240, window.innerHeight - top - 16)}px`);
    };
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", resize, true);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", resize, true);
      root.style.removeProperty("--pi-workspace-height");
    };
  }, [tab, departmentStudio]);
  const registerScroll = useRef(0);
  const openOrderWorkspace = (id: string, view: "workflow" | "tasks", scope = "all") => {
    if (tab === "overview") registerScroll.current = workspaceRef.current?.querySelector(".pi-register-scroll")?.scrollTop || 0;
    if (id !== selectedId) { setDetails(null); setEvents([]); }
    setHighlight(""); setTaskQuery(""); setDepartmentFilter("all"); setFilter("all");
    rememberOrder(id); setProductScope(scope); setCommandExpanded(false); setTab(view);
    if (ordersOnly) writeOrderRoute(id, view, scope);
  };
  useEffect(() => {
    if (!ordersOnly || tab !== "overview") return;
    const frame = requestAnimationFrame(() => { const el = workspaceRef.current?.querySelector(".pi-register-scroll"); if (el) el.scrollTop = registerScroll.current; });
    return () => cancelAnimationFrame(frame);
  }, [ordersOnly, tab, loading]);
  useEffect(() => {
    if (!ordersOnly) return;
    const sync = () => {
      if (!window.location.pathname.startsWith(ORDER_REGISTER_PATH)) return;
      const route = readOrderRoute();
      if (!route) { setTab("overview"); setProductScope("all"); return; }
      rememberOrder(route.id); setProductScope(route.scope); setTab(route.view); setCommandExpanded(false); setHighlight("");
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [ordersOnly, rememberOrder]);
  const changeProductScope = (scope: string) => {
    setProductScope(scope);
    if (ordersOnly && selectedId && (tab === "workflow" || tab === "tasks")) writeOrderRoute(selectedId, tab, scope);
  };
  const workspaceOrder = orders.find(o => o.id === selectedId);
  if (admin && !department && !ordersOnly && !navigationTarget?.orderId && !navigationTarget?.taskId) return <ProductionControlTower/>;
  if (departmentStudio) return <div className="pi-root">
    {error && <div className="pi-alert pi-error" role="alert">{error}<button onClick={()=>setError("")}>×</button></div>}
    {message && <div className="pi-alert pi-success" role="status">{message}<button onClick={()=>setMessage("")}>×</button></div>}
    {!selectedId ? <><div className="pi-panel pi-empty">Select a production order in Production Overview to view order-specific operations. Daily reporting is available below without selecting an order.</div><DepartmentDailyReport key={department} department={department || ""} admin={admin}/></> : loading ? <div className="pi-panel">Loading production data…</div> : details?.order.id === selectedId ? <>{productSelector()}<DepartmentStudio admin={admin} key={`${selectedId}-${department}-${scopedProduct?.id||"all"}`} department={department || ""} order={details.order} tasks={ordered} all={details.tasks} dependencies={details.dependencies} events={events} busy={busy} refresh={()=>void refresh()} renderActions={taskActions} renderTasks={register}/></> : <div className="pi-panel">Loading selected order…</div>}
  </div>;
  return <div ref={workspaceRef} className={`pi-root ${ordersOnly ? "wg-individual-orders wg-clean-order-navigation" : ""} ${department ? "pi-department-page" : ""} ${tab === "workflow" && mapView ? "pi-full-workflow" : ""} ${ordersOnly && tab === "overview" ? `wg-command-center ${commandExpanded ? "wg-command-expanded" : ""}` : ""}`}>
    {ordersOnly && tab !== "overview" && <motion.header initial={{opacity:0,y:-8}} animate={{opacity:1,y:0}} className="wg-order-workspace-header wg-balanced-header">
      <div className="wg-order-workspace-nav"><button type="button" onClick={()=>{setHighlight("");setTab("overview");writeOrderRoute();}}>← My Orders</button></div>
      <div className="wg-order-workspace-info">
        <div className="wg-header-fields">
          <div><small>NLP number</small><strong>{workspaceOrder?.nlp_number ? `NLP ${workspaceOrder.nlp_number}` : workspaceOrder?.order_number || "—"}</strong></div>
          <div><small>Customer name</small><strong>{workspaceOrder?.customer_name || "—"}</strong></div>
          <div><small>Product name</small><strong>{workspaceOrder?.product_name || "Order workspace"}</strong>{scopedProduct && <small>{productLabel(scopedProduct)}</small>}</div>
          <div><small>Quantity</small><strong>{Number(workspaceOrder?.quantity||0).toLocaleString("en-IN")} pcs</strong></div>
        </div>
        <div className="wg-order-workspace-progress"><strong>{workspaceOrder ? percentage(workspaceOrder) : 0}%</strong><small>Order progress</small></div>
      </div>
    </motion.header>}
    {(!ordersOnly || tab !== "overview") && <div className="pi-toolbar"><div className="pi-tabs">{(["overview", "workflow", "tasks", "register"] as const).filter(item => (item !== "register" || ordersOnly) && (!(department || ordersOnly) || item !== "overview")).map((item) => <button type="button" key={item} className={`wg-workspace-tab ${tab === item ? "active" : ""}`} aria-pressed={tab === item} onClick={() => {setHighlight(""); setTab(item); if (ordersOnly && selectedId && item !== "overview") writeOrderRoute(selectedId,item,productScope);}}>{item === "overview" ? <LayoutDashboard size={17}/> : item === "workflow" ? <GitBranch size={17}/> : <ListChecks size={17}/>}<span>{item === "register" ? "NLP Register" : label(item)}</span></button>)}{department && <button type="button" onClick={() => void refresh()} disabled={busy}>↻ Refresh</button>}</div></div>}
    {error && <div className="pi-alert pi-error" role="alert">{error}<button onClick={() => setError("")}>×</button></div>}
    {message && <div className="pi-alert pi-success" role="status">{message}<button onClick={() => setMessage("")}>×</button></div>}
    {!admin && ordersOnly ? <div className="pi-panel"><h3>Order Library conversion</h3><p>{libraryKey ? "Loading approved master or preparing your order…" : "Select an approved master in My Pre-Orders to create another order."}</p><button type="button" className="pi-button pi-outline" onClick={()=>window.location.assign("/dashboard")}>Back to dashboard</button></div> : loading ? <div className="pi-panel">Loading production data…</div> : department && !selectedId ? <div className="pi-panel pi-empty">Select a production order in Production Overview first.</div> : <>
      {!ordersOnly && !department && tab === "overview" && <div className="pi-overview-summary">
    <div className="wg-premium-hero">
      <div className="wg-premium-copy"><span className="wg-premium-kicker"><i/> WORKGUARD 360 / OPERATIONS</span><h2>Production Command Center</h2><p>{orders.length} total orders · {orders.filter(o=>o.status==="active").length} active · {orders.filter(o=>o.status==="completed").length} completed</p></div>
      <svg className="wg-factory" viewBox="0 0 320 120" fill="none" aria-hidden="true"><g stroke="#74b8ff" strokeWidth="1.5" strokeLinejoin="round"><path d="M12 99H308M38 99V54L90 27V54L142 27V54L194 27V99M194 99V39H255V99M214 39V13H232V39M54 99V72H83V99M101 72H130V88H101ZM147 72H176V88H147ZM211 56H239V73H211Z" fill="#24518a" fillOpacity=".35"/><path d="M20 110H300M270 99V70H294V99M270 70L282 58L294 70"/><path d="M5 20H65M265 22H310" strokeDasharray="4 6"/></g><g fill="#6ee7d0"><circle cx="90" cy="27" r="3"/><circle cx="142" cy="27" r="3"/><circle cx="194" cy="27" r="3"/></g></svg>
      <div className="wg-premium-actions">{admin && !department && <button className="pi-button pi-primary" onClick={() => {setCatalogError("");setError("");setAdding(false);if(!designs.length)setActiveDesign(0);setShowCreate(true);}}><span aria-hidden="true">＋</span> New production order</button>}</div>
    </div>
    <div className="wg-premium-kpis">
      <button type="button" className="wg-kpi wg-kpi-progress" disabled={!selectedId} onClick={()=>{setHighlight("");setTab("workflow");}}><div className="wg-kpi-copy"><span>Selected order progress</span><strong>{progress}%</strong><small>{done} of {ordered.length} operations</small></div><svg className="wg-kpi-ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="none" stroke="currentColor" opacity=".18" strokeWidth="5"/><circle className="wg-ring-value" cx="32" cy="32" r="26" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" pathLength="100" strokeDasharray={`${progress} 100`} transform="rotate(-90 32 32)"/><path d="m24 32 5 5 11-11" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/></svg></button>
      {([{name:"Ready to start",value:counts.ready,caption:"Available operations",status:"ready",tone:"ready",symbol:"▷"},{name:"In progress",value:counts.active,caption:"Operations underway",status:"in_progress",tone:"active",symbol:"↗"},{name:"Awaiting approval",value:counts.approval,caption:"Pending reviewer approval",status:"awaiting_approval",tone:"approval",symbol:"◷"}]).map(k=><button type="button" key={k.status} className={`wg-kpi wg-kpi-${k.tone}`} disabled={!selectedId} onClick={()=>{setHighlight("");setTaskQuery("");setDepartmentFilter("all");setFilter(k.status);setTab("tasks");}}><div className="wg-kpi-copy"><span>{k.name}</span><strong>{k.value}</strong><small>{k.caption}</small></div><span className="wg-kpi-symbol" aria-hidden="true">{k.symbol}</span><span className="wg-kpi-arrow" aria-hidden="true">↗</span></button>)}
    </div>
      </div>}
      {tab === "overview" && (ordersOnly || !admin) && <section className="pi-panel pi-order-register">
        <div className="pi-panel-head"><div><span className="pi-eyebrow">PRODUCTION REGISTER</span><h3>{ordersOnly?"My Orders":"Production orders"}</h3></div><div className="wg-command-tools">{ordersOnly&&admin&&<button className="pi-button pi-primary" onClick={()=>{setCatalogError("");setError("");setAdding(false);if(!designs.length)setActiveDesign(0);setShowCreate(true);}}><Plus size={16}/> New order</button>}<span className="pi-muted">{visibleOrders.length} of {orders.length} orders</span><button type="button" className="pi-button pi-outline" aria-pressed={commandExpanded} onClick={()=>setCommandExpanded(v=>!v)}>{commandExpanded?"↙ Exit full view":"⛶ Full view"}</button></div></div>
        <div className="pi-register-tools"><select aria-label="Sort orders" value={orderSort} onChange={e=>setOrderSort(e.target.value)}><option value="default">Default order</option><option value="delivery">Delivery date</option><option value="progress">Progress</option></select><button className="pi-button pi-outline" onClick={()=>setOrderView(v=>v==="list"?"grid":"list")}>{orderView==="list"?"Grid view":"List view"}</button><label className="pi-register-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Search production orders" placeholder="Search NLP, OT, PO, customer, product or owner…" value={orderQuery} onChange={e => setOrderQuery(e.target.value)}/>{orderQuery && <button type="button" aria-label="Clear search" onClick={() => setOrderQuery("")}>×</button>}</label>
        <div className="pi-register-filters" role="group" aria-label="Order status">{["all", "active", "completed"].map(status => <button type="button" key={status} aria-pressed={orderStatus === status} className={orderStatus === status ? "active" : ""} onClick={() => setOrderStatus(status)}>{status === "all" ? "All orders" : label(status)} <span>{status === "all" ? orders.length : orders.filter(o => o.status === status).length}</span></button>)}</div></div>
        <div className="pi-register-scroll" tabIndex={0} aria-label="Production order list" style={ordersOnly?{overflowX:"hidden",minWidth:0,width:"100%"}:undefined}><div className="pi-register-columns" style={ordersOnly?{display:"grid",gridTemplateColumns:"minmax(48px,.65fr) minmax(85px,1.5fr) minmax(65px,1.15fr) minmax(40px,.55fr) minmax(45px,.6fr) minmax(48px,.65fr) minmax(76px,1fr) minmax(50px,.7fr) minmax(55px,.75fr) 76px",gap:8,minWidth:0,padding:"10px 12px",alignItems:"center",color:"#334155",fontWeight:600}:undefined}>{ordersOnly?<><span style={{color:"#334155",fontWeight:600}}>NLP No.</span><span style={{color:"#334155",fontWeight:600}}>Product Name</span><span style={{color:"#334155",fontWeight:600}}>Customer</span><span style={{color:"#334155",fontWeight:600}}>Method</span><span style={{color:"#334155",fontWeight:600}}>Products</span><span style={{color:"#334155",fontWeight:600}}>Progress</span><span style={{color:"#334155",fontWeight:600}}>Delivery Date</span><span style={{color:"#334155",fontWeight:600}}>Priority</span><span style={{color:"#334155",fontWeight:600}}>Status</span><span style={{color:"#334155",fontWeight:600}}>Actions</span></>:<><span>Order / Product / Customer</span><span>Progress</span><span>Delivery / Priority</span><span>Status</span><span>Actions</span></>}</div>
        <div className={`pi-order-list wg-orders-${orderView}`}><AnimatePresence initial={false}>{visibleOrders.map(o => <motion.article layout initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,scale:.96}} transition={{duration:.2}} className={`wg-register-item ${selectedId === o.id ? "is-selected" : ""}`} key={o.id}><div className="wg-register-main" style={ordersOnly?{display:"grid",gridTemplateColumns:"minmax(0,1fr) 76px",gap:8,minWidth:0,padding:"0 12px",alignItems:"center"}:undefined}><button type="button" {...orderReads.attrs(o)} aria-pressed={selectedId === o.id} className={`pi-order-card pi-register-row ${selectedId === o.id ? "selected" : ""}`} style={ordersOnly?{display:"grid",gridTemplateColumns:"minmax(48px,.65fr) minmax(85px,1.5fr) minmax(65px,1.15fr) minmax(40px,.55fr) minmax(45px,.6fr) minmax(48px,.65fr) minmax(76px,1fr) minmax(50px,.7fr) minmax(55px,.75fr)",gap:8,padding:"10px 0",width:"100%",minWidth:0,textAlign:"left",alignItems:"center",color:"#334155",fontWeight:500}:undefined} onClick={() => { orderReads.markRead(o); if(ordersOnly){openOrderWorkspace(o.id,"workflow");return;} setHighlight(""); setProductScope("all"); if((o.designs?.length||0)>1)setExpandedOrders(previous=>previous.includes(o.id)?previous.filter(id=>id!==o.id):ordersOnly?[o.id]:[...previous,o.id]); if(o.id !== selectedId) { setDetails(null); setEvents([]); } rememberOrder(o.id); }}>{ordersOnly?<><span style={{minWidth:0,overflowWrap:"anywhere",fontSize:12,color:"#0f172a",fontWeight:600}}>{o.nlp_number || "—"}</span><span style={{minWidth:0,overflowWrap:"anywhere",fontSize:12,color:"#0f172a",fontWeight:700}}>{o.product_name || "—"}</span><span style={{minWidth:0,overflowWrap:"anywhere",fontSize:12,color:"#334155",fontWeight:500}}>{o.customer_name || "—"}</span><span style={{minWidth:0,overflowWrap:"anywhere",fontSize:12,color:"#334155",fontWeight:500}}>{o.print_method || "—"}</span><span style={{minWidth:0,overflowWrap:"anywhere",fontSize:12,color:"#334155",fontWeight:500}}>{o.designs?.length || 1 || "—"}</span><span style={{fontSize:12,fontWeight:600,color:"#0f172a"}}>{percentage(o)}%</span><span style={{color:"#334155",fontWeight:500}}>{dateText(o.delivery_date)}</span><span style={{color:"#334155",fontWeight:500}}>{label(o.priority || "normal")}</span><span className={`pi-status pi-${o.status}`}>{label(o.status)}</span></>:<><div className="pi-register-identity"><span className="wg-selection-mark" aria-hidden="true"><CheckCircle2 size={19}/></span><small>{o.nlp_number ? `NLP ${o.nlp_number} · ` : ""}{o.order_number}</small><strong>{o.product_name}</strong><span>{o.customer_name}</span><small>Created: {createdText(o.created_at)}</small><small>{(o.designs?.length||0)>1?`${o.designs!.length} products · ${Number(o.quantity||0).toLocaleString("en-IN")} pcs`:null}</small><small>{[o.print_method,o.owner_name,o.current_stage,o.current_action].filter(Boolean).join(" · ") || "Register details not set"}</small></div><div className="pi-progress-wrap"><strong>{percentage(o)}%</strong><div className="pi-progress"><span style={{width: `${percentage(o)}%`}}/></div><small>{o.completed_tasks || 0}/{o.total_tasks || 0} operations</small></div><div className="pi-register-delivery"><strong>{dateText(o.delivery_date)}</strong><small>{label(o.priority || "normal")} priority</small></div><span className={`pi-status pi-${o.status}`}>{label(o.status)}</span></>}</button><div className="wg-register-actions">{!ordersOnly&&<button type="button" className="wg-row-details" title={expandedOrders.includes(o.id)?"Hide register details":"View register details"} aria-label={expandedOrders.includes(o.id)?"Hide register details":"View register details"} aria-expanded={expandedOrders.includes(o.id)} aria-controls={`${(o.designs?.length||0)>1?"products":"register"}-${o.id}`} onClick={()=>setExpandedOrders(previous=>previous.includes(o.id)?previous.filter(id=>id!==o.id):ordersOnly?[o.id]:[...previous,o.id])}><ChevronDown size={17} aria-hidden="true" className={expandedOrders.includes(o.id)?"wg-chevron expanded":"wg-chevron"}/></button>}{admin&&<><button type="button" className="wg-row-edit" title="Edit order register" aria-label="Edit order register" disabled={busy||!["draft","active","on_hold"].includes(o.status)} onClick={()=>openRegisterEdit(o)}><Pencil size={15} aria-hidden="true"/><span>Edit</span></button><button type="button" className="wg-row-delete" title="Delete order" aria-label="Delete order" disabled={busy} onClick={()=>{setError("");setDeleting(o);}}><Trash2 size={17} aria-hidden="true"/></button></>}</div></div>{!ordersOnly&&expandedOrders.includes(o.id)&&(o.designs?.length||0)>1&&<div id={`products-${o.id}`} style={{paddingLeft:24,borderLeft:"2px solid #cbd5e1",marginLeft:18}}>{o.designs!.map(d=>{const code=(d.print_method||"Product")+o.designs!.filter(x=>x.print_method===d.print_method&&x.design_number<=d.design_number).length;const progress=d.total_tasks?Math.round(d.completed_tasks/d.total_tasks*100):0;return <div key={d.id} className="wg-variant-workspace-row"><button type="button" aria-pressed={selectedId===o.id&&productScope===d.id} className={`pi-order-card pi-register-row ${selectedId===o.id&&productScope===d.id?"selected":""}`} style={{width:"100%",textAlign:"left",marginBottom:4}} {...productReads.attrs(d)} onClick={()=>{productReads.markRead(d);openOrderWorkspace(o.id,"workflow",d.id);}}><div className="pi-register-identity"><small>↳ NLP {o.nlp_number||o.order_number} / {code}</small><strong>{code} — {d.design_name}</strong><span>{Number(d.quantity).toLocaleString("en-IN")} pcs</span></div><div className="pi-progress-wrap"><strong>{progress}%</strong><div className="pi-progress"><span style={{width:`${progress}%`}}/></div><small>{d.completed_tasks}/{d.total_tasks} operations</small></div><div className="pi-register-delivery"><strong>{dateText(d.delivery_date)}</strong><small>{label(o.priority||"normal")} priority</small></div><span className={`pi-status pi-${progress===100?"completed":"active"}`}>{progress===100?"Completed":"Active"}</span></button>{ordersOnly&&<div className="wg-variant-workspace-actions"><button type="button" className="wg-direct-workflow" title="Product workflow" aria-label="Product workflow" onClick={()=>openOrderWorkspace(o.id,"workflow",d.id)}><GitBranch size={15}/><span>Workflow</span></button><button type="button" className="wg-direct-tasks" title="Product tasks" aria-label="Product tasks" onClick={()=>openOrderWorkspace(o.id,"tasks",d.id)}><ListChecks size={15}/><span>Tasks</span></button></div>}</div>})}</div>}{!ordersOnly&&expandedOrders.includes(o.id)&&(o.designs?.length||0)<=1&&<div id={`register-${o.id}`} className="pi-selected-register wg-inline-register"><h4>NLP register</h4><div className="pi-form-grid">{[["NLP number",o.nlp_number],["Created date & time",createdText(o.created_at)],["Customer OT",o.customer_ot_number],["Customer PO",o.customer_po_number],["Print method",o.print_method],["Source",o.order_source],["Owner",o.owner_name],["Current stage",o.current_stage],["Current action",o.current_action]].map(([name,value])=><div key={name}><small>{name}</small><div><strong>{value||"Not set"}</strong></div></div>)}</div></div>}</motion.article>)}</AnimatePresence></div></div>
        {!visibleOrders.length && <div className="pi-empty">{orders.length ? "No orders match your search or status filter." : "No production orders available for your account."}</div>}
      </section>}
      {!ordersOnly && !department && admin && <div className="wg-controller-picker"><label>Production order <select value={selectedId} onChange={e=>{setDetails(null);setEvents([]);setProductScope("all");rememberOrder(e.target.value);}}>{orders.map(o=><option key={o.id} value={o.id}>{o.order_number} · {o.product_name}</option>)}</select></label></div>}
      {ordersOnly && tab === "register" && <section className="pi-panel wg-nlp-register-page wg-enterprise-register">{workspaceOrder ? <EnterpriseRegister order={workspaceOrder} canEdit={admin && !busy && ["draft","active","on_hold"].includes(workspaceOrder.status)} onEdit={()=>openRegisterEdit(workspaceOrder)}/> : <p>Loading order information…</p>}</section>}
      {(tab === "workflow" || tab === "tasks") && (ordersOnly && workspaceOrder ? <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(280px,360px)",gap:16,alignItems:"start",minWidth:0}}><div style={{minWidth:0}}>{productSelector()}</div><aside aria-label="Order details" style={{background:"#f8fafc",border:"1px solid #dbe4ef",borderRadius:10,padding:"10px 12px",display:"grid",gridTemplateColumns:"1fr 1fr",gap:"8px 12px",color:"#172b46",fontSize:12}}>{[["Order No.",workspaceOrder.order_number],["Created date & time",createdText(workspaceOrder.created_at)],["Quantity",workspaceOrder.quantity==null?null:`${Number(workspaceOrder.quantity).toLocaleString("en-IN")} ${workspaceOrder.unit||"pcs"}`]].map(([name,value])=><div key={name} style={{minWidth:0,overflowWrap:"anywhere"}}><small style={{display:"block",color:"#64748b",fontSize:10,marginBottom:2}}>{name}</small><strong>{value||"—"}</strong></div>)}</aside></div> : productSelector())}
      {tab === "workflow" && <section className="pi-panel pi-tower"><div className="pi-panel-head"><div><span className="pi-eyebrow">INTERACTIVE OPERATIONS</span><h3>{department ? "Department workflow" : details?.order.product_name || "Select an order"}</h3></div><div className="pi-view-switch"><button className={mapView?"active":""} onClick={()=>setMapView(true)}>Workflow</button><button className={!mapView?"active":""} onClick={()=>setMapView(false)}>List</button></div></div>{details&&<>{mapView?(!department?<RadialProduction key={`${selectedId}-${scopedProduct?.id||"all"}`} tasks={ordered} dependencies={details.dependencies} render={operationContent} readState={taskReads.state} onRead={taskReads.markRead}/>:<ReactFlowProvider key={`${selectedId}-${department||"all"}-${scopedProduct?.id||"all"}`}><WorkflowCanvas items={ordered} all={details.tasks} dependencies={details.dependencies} render={operationContent} readState={taskReads.state} onRead={taskReads.markRead}/></ReactFlowProvider>):register(ordered)}</>}</section>}
      {tab === "tasks" && <section className="pi-panel pi-task-workspace">
        <div className="pi-panel-head wg-operations-heading"><div><h3>{admin ? `Order operations${details?.order.id === selectedId ? ` — ${details.order.product_name}` : ""}` : "My department tasks"}</h3></div><div className="wg-task-view-tools"><span className="pi-muted">{visibleTasks.length} of {tasks.length} operations</span><div className="pi-view-switch"><button type="button" className={taskView==="list"?"active":""} aria-pressed={taskView==="list"} onClick={()=>setTaskView("list")}><ListChecks size={15}/>List</button><button type="button" className={taskView==="card"?"active":""} aria-pressed={taskView==="card"} onClick={()=>setTaskView("card")}><LayoutDashboard size={15}/>Cards</button></div></div></div>
        <div className="pi-task-tools wg-operations-toolbar">
          <label className="pi-task-search"><div><Search size={16}/><input type="search" aria-label="Search operations" placeholder="Operation, department or employee…" value={taskQuery} onChange={e=>setTaskQuery(e.target.value)}/></div></label>
          <label>Department<select className="pi-filter" value={departmentFilter} onChange={e=>setDepartmentFilter(e.target.value)}><option value="all">All departments</option>{taskDepartments.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
          <label>Status<select className="pi-filter" value={filter} onChange={e=>setFilter(e.target.value)}>{["all", "ready", "in_progress", "awaiting_approval", "needs_correction", "blocked", "completed", "skipped"].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
          <label>Sort by<select className="pi-filter" value={taskSort} onChange={e=>setTaskSort(e.target.value)}>{["operation","department","employee","status"].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
          <label>Group by<select className="pi-filter" value={taskGroup} onChange={e=>setTaskGroup(e.target.value)}>{["none","department","status","employee"].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
          <div className="wg-reset-container">
  <button
    type="button"
    className="wg-operations-reset"
    onClick={() => {
      setTaskQuery("");
      setDepartmentFilter("all");
      setFilter("all");
      setTaskSort("operation");
      setTaskGroup("none");
    }}
  >
    <Eraser size={15} />
    <span>Reset</span>
  </button>
</div>
        </div>
        {!visibleTasks.length || taskGroup === "none" ? register(visibleTasks,taskView) : Array.from(groupedTasks.entries()).sort(([a],[b])=>a.localeCompare(b)).map(([name,items])=><section className="pi-task-group" key={name}><h4>{name} <small>{items.length} operations</small></h4>{register(items,taskView)}</section>)}
      </section>}
      {tab === "history" && <div className="pi-panel"><div className="pi-panel-head"><div><span className="pi-eyebrow">AUDIT TRAIL</span><h3>Production activity</h3></div></div>{events.filter(e => !department || ordered.some(t => t.id === e.task_id)).length ? <div className="pi-history">{events.filter(e => !department || ordered.some(t => t.id === e.task_id)).map((event) => <div key={event.id} {...eventReads.passive(event)}><span className="pi-history-dot" /><div><strong>{label(event.action)}</strong><p>{event.previous_status ? `${label(event.previous_status)} → ` : ""}{event.new_status ? label(event.new_status) : "Event recorded"}</p></div><time>{new Date(event.created_at).toLocaleString()}</time></div>)}</div> : <div className="pi-empty">No activity recorded for this order.</div>}</div>}
    </>}
    {orderNotice&&createPortal(<div className="wg-order-notice-overlay"><motion.div className="wg-order-notice" role="status" initial={{opacity:0,scale:.85,y:12}} animate={{opacity:1,scale:1,y:0}} transition={{type:"spring",stiffness:260,damping:22}}>
      {orderNotice.kind==="deleted"?<svg viewBox="0 0 200 190" width="190" height="180" aria-hidden="true"><ellipse cx="100" cy="166" rx="49" ry="7" fill="#e2e8f0"/><circle cx="100" cy="102" r="73" fill="#fff1f2"/><g className="wg-notice-paper"><rect x="78" y="27" width="44" height="58" rx="5" fill="white" stroke="#94a3b8"/><path d="M86 45h28M86 53h28M86 61h19" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round"/></g><g className="wg-notice-bin"><path d="M61 99L68 151Q69 160 80 160H120Q131 160 132 151L139 99Z" fill="#e11d48"/><path d="M78 112L81 145M100 112V145M122 112L119 145" stroke="#fda4af" strokeWidth="5" strokeLinecap="round"/><g className="wg-notice-lid"><rect x="53" y="90" width="94" height="12" rx="5" fill="#be123c"/><path d="M86 90v-7q0-5 5-5h18q5 0 5 5v7" fill="none" stroke="#be123c" strokeWidth="6"/></g></g></svg>:<div className="wg-notice-symbol">{orderNotice.kind==="placed"&&Array.from({length:12},(_,i)=><i key={i} style={{transform:`rotate(${i*30}deg)`,background:["#10b981","#2563eb","#f59e0b"][i%3]}}/>)}<svg viewBox="0 0 100 100" width="100" height="100"><circle cx="50" cy="50" r="46" fill="#dcfce7"/><circle cx="50" cy="50" r="35" fill="#059669"/><path className="wg-notice-tick" d="M32 50 L45 63 L69 37" fill="none" stroke="white" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/></svg></div>}
      <div className={orderNotice.kind==="deleted"?"wg-notice-reveal":""}><h2 style={{color:"#0f172a",opacity:1}}>{orderNotice.kind==="deleted"?"Order deleted!":orderNotice.kind==="placed"?"Order placed!":"Order updated!"}</h2><p style={{color:"#475569"}}>{orderNotice.number}</p><button type="button" style={{background:"#be123c",color:"#ffffff",borderColor:"#be123c",opacity:1}} className="pi-button pi-primary" onClick={()=>setOrderNotice(null)}>Done</button></div></motion.div></div>,document.body)}
    {permanentTarget&&admin&&createPortal(<div className="wg-permanent-overlay" onKeyDown={e=>{e.stopPropagation();if(e.key==="Escape"&&!busy)setPermanentTarget(null);if(e.key==="Tab"){const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));if(!buttons.length){e.preventDefault();return;}const first=buttons[0],last=buttons[buttons.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}}><motion.section className="wg-permanent-dialog" role="alertdialog" aria-modal="true" aria-labelledby="wg-permanent-title" initial={{opacity:0,y:14,scale:.96}} animate={{opacity:1,y:0,scale:1}}>
      <style>{` .wg-permanent-overlay{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:rgba(15,23,42,.65);backdrop-filter:blur(3px);padding:20px}.wg-permanent-dialog{box-sizing:border-box;width:min(440px,100%);max-height:90vh;overflow:auto;background:white;color:#173654;border-radius:20px;padding:26px;box-shadow:0 24px 80px #0005;text-align:center;color-scheme:light}.wg-permanent-dialog h2{font-size:22px;margin:8px 0;color:#173654}.wg-permanent-dialog p{font-size:14px;line-height:1.5;color:#475569;margin:10px 0}.wg-permanent-name{background:#f1f5f9;border-radius:10px;padding:12px;overflow-wrap:anywhere}.wg-permanent-actions{display:flex;gap:10px;margin-top:20px}.wg-permanent-actions button{flex:1;min-height:44px;border:1px solid #cbd5e1;border-radius:9px;background:white;color:#173654;font-weight:600;cursor:pointer}.wg-permanent-actions button.wg-permanent-danger{background:#be123c;color:white;border-color:#be123c}.wg-permanent-actions button:disabled{opacity:.6;cursor:wait}.wg-permanent-error{background:#fff1f2;color:#9f1239;padding:12px;border-radius:8px;margin-top:12px;overflow-wrap:anywhere}.wg-permanent-lid{transform-origin:37px 49px;animation:wgPermanentLid 2.8s ease-in-out infinite}.wg-permanent-paper{animation:wgPermanentPaper 2.8s ease-in-out infinite}@keyframes wgPermanentLid{0%,15%,85%,100%{transform:rotate(0)}35%,65%{transform:rotate(-28deg)}}@keyframes wgPermanentPaper{0%,15%{opacity:0;transform:translateY(-12px)}30%{opacity:1;transform:translateY(0)}65%{opacity:1;transform:translateY(45px)}75%,100%{opacity:0;transform:translateY(60px)}}@media(prefers-reduced-motion:reduce){.wg-permanent-lid,.wg-permanent-paper{animation:none}}`}</style>
      <svg width="132" height="122" viewBox="0 0 140 126" aria-hidden="true">{permanentDone?<><circle cx="70" cy="63" r="53" fill="#dcfce7"/><path d="M45 63l17 17 33-36" fill="none" stroke="#16a34a" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/></>:<><circle cx="70" cy="63" r="58" fill="#fff1f2"/><g className="wg-permanent-paper"><rect x="60" y="13" width="22" height="27" rx="3" fill="white" stroke="#be123c" strokeWidth="2"/><path d="M65 21h12m-12 6h9" stroke="#be123c" strokeWidth="2"/></g><path d="M43 53L48 104Q49 109 55 109H85Q91 109 92 104L97 53Z" fill="#fecdd3" stroke="#be123c" strokeWidth="3"/><path d="M60 66v29M70 66v29M80 66v29" stroke="#be123c" strokeWidth="3" strokeLinecap="round"/><g className="wg-permanent-lid"><rect x="37" y="44" width="66" height="10" rx="4" fill="#be123c"/><path d="M59 44v-7h22v7" stroke="#be123c" strokeWidth="4" fill="none"/></g></>}</svg>
      <h2 id="wg-permanent-title">{permanentDone?"Operation deleted":"Delete operation permanently?"}</h2><div className="wg-permanent-name"><strong>{permanentTarget.name}</strong><p>{permanentTarget.department_name||"Unassigned"}</p></div><p>{permanentDone?"The operation has been permanently removed.":"This action cannot be undone. Existing production references and dependencies will prevent deletion."}</p>{permanentError&&<div role="alert" className="wg-permanent-error">{permanentError}</div>}<div className="wg-permanent-actions"><button type="button" autoFocus disabled={busy} onClick={()=>setPermanentTarget(null)}>{permanentDone?"Done":"Cancel"}</button>{!permanentDone&&<button type="button" className="wg-permanent-danger" disabled={busy} onClick={()=>void confirmPermanentDelete(permanentTarget)}>{busy?"Deleting…":"Delete permanently"}</button>}</div>
    </motion.section></div>,document.body)}
    {deleting&&admin&&createPortal(<div className="wg-delete-overlay"><div className="wg-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="wg-delete-title" onKeyDown={e=>{if(e.key==="Escape"&&!busy)setDeleting(null);if(e.key==="Tab"){const controls=Array.from(e.currentTarget.querySelectorAll<HTMLElement>("input:not(:disabled), button:not(:disabled)"));const first=controls[0],last=controls[controls.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}}><div className="wg-delete-icon"><Trash2 size={26}/></div><h3 id="wg-delete-title">Delete production order?</h3><p><strong>{deleting.product_name}</strong> · {deleting.customer_name}</p><p>This permanently removes the order and its associated designs, tasks, notifications and history. This cannot be undone.</p><p><strong>Order number:</strong> {deleting.order_number}</p>{error&&<p role="alert">{error}</p>}<div className="wg-delete-footer"><button className="wg-delete-cancel" autoFocus disabled={busy} onClick={()=>setDeleting(null)}>Cancel</button><button className="wg-delete-confirm" disabled={busy} onClick={()=>void removeOrder()}>{busy?"Deleting…":"Permanently delete"}</button></div></div></div>,document.body)}
    {editingRegister && admin && <div className="pi-modal-backdrop"><div className="pi-modal" role="dialog" aria-modal="true" aria-label="Edit NLP register"><div className="pi-panel-head"><h3>Edit register · {editingRegister.order_number}</h3><button type="button" className="pi-close" disabled={busy} onClick={()=>setEditingRegister(null)}>×</button></div><form onSubmit={saveRegister}>{ownerError&&<p role="alert">{ownerError}</p>}{error&&<p role="alert">{error}</p>}<RegisterInputs fields={editFields} change={(key,value)=>setEditFields(old=>({...old,[key]:value}))} employees={registerEmployees} disabled={busy}/><div className="pi-modal-actions"><button type="button" className="pi-button pi-outline" disabled={busy} onClick={()=>setEditingRegister(null)}>Cancel</button><button type="submit" className="pi-button pi-primary" disabled={busy}>{busy?"Saving…":"Save register"}</button></div></form></div></div>}
    {masterError&&<div role="alert" className="pi-alert pi-error">{masterError}<button onClick={()=>{clearMasterRoute();setMasterError("");}}>×</button></div>}
    {showCreate && (admin || (user.role === "employee" && !!master)) && <div className="pi-modal-backdrop" onClick={() => {closeCreate();}}><div className="pi-modal wg-smart-order" role="dialog" aria-modal="true" aria-label="New production order" onClick={(e) => e.stopPropagation()}><div className="pi-panel-head"><h3>{combinedIds.length?`Convert ${combinedIds.length} products · A${master?.artwork_revision}`:master?`Convert ORDER-${master.master_id} · A${master.artwork_revision} / ${master.sample_required?"S"+master.sample_revision:"Sample not required"}`:"New production order"}</h3><button className="pi-close" disabled={busy} onClick={closeCreate}>×</button></div><form onSubmit={(e) => void createOrder(e)} onKeyDown={e=>{if(e.key!=="Enter"||e.nativeEvent.isComposing||!(e.target instanceof HTMLInputElement)||!["text","number","date"].includes(e.target.type))return;e.preventDefault();const fields=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input:not([type=checkbox]):not([disabled]):not([readonly]),select:not([disabled])')).filter(el=>el.getClientRects().length>0);fields[fields.indexOf(e.target)+1]?.focus();}}><div className="wg-order-top"><section className="wg-order-info"><h4>01 · Order information</h4><label>Customer name<input readOnly={!!master} required value={customer} onChange={e=>setCustomer(e.target.value)}/></label><label>Product name<input readOnly={!!master} required value={product} onChange={e=>setProduct(e.target.value)}/></label>{([{key:"nlp_number",label:"NLP number"},{key:"customer_ot_number",label:"Customer OT number"},{key:"customer_po_number",label:"Customer PO number"}] as const).map(f=><label key={f.key}>{f.label}<input required={!!master&&f.key!=="customer_ot_number"} maxLength={f.key==="nlp_number"?80:100} value={registerFields[f.key]} onChange={e=>setRegisterFields(old=>({...old,[f.key]:e.target.value}))}/></label>)}<label>Order source<select disabled={!!master} value={registerFields.order_source} onChange={e=>setRegisterFields(old=>({...old,order_source:e.target.value}))}><option value="">Select source</option>{["WhatsApp","Email","Phone Call","Direct Visit","Order Library"].map(v=><option key={v}>{v}</option>)}</select></label><label>Priority<select value={priority} onChange={e=>setPriority(e.target.value)}><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label></section><section className="wg-order-quantity"><h4>02 · Quantity & delivery</h4><label>Total quantity<input type="number" min="1" step="1" readOnly={combinedIds.length>0} value={combinedIds.length?String(allocated):totalInput} placeholder="0" onChange={e=>{setTotalInput(e.target.value);if(master)updateDesign(0,{quantity:e.target.value});}}/></label>{combinedIds.length?<div className="wg-variant-groups"><label>Product line<select value={activeDesign} onChange={e=>setActiveDesign(Number(e.target.value))}>{designs.map((d,i)=><option key={d.lineId} value={i}>{d.name} · {d.method} · {d.quantity||0} pcs</option>)}</select></label>{designs[activeDesign]&&<div><label>Product quantity<input type="number" min="1" step="1" value={designs[activeDesign].quantity} onChange={e=>updateDesign(activeDesign,{quantity:e.target.value})}/></label><label>Delivery date<IndianDateInput type="date" value={designs[activeDesign].delivery} onChange={e=>updateDesign(activeDesign,{delivery:e.target.value})}/></label></div>}</div>:master?<div><strong>{master.print_method} · {master.product}</strong><label>Delivery date<IndianDateInput type="date" value={designs[0]?.delivery||""} onChange={e=>updateDesign(0,{delivery:e.target.value})}/></label></div>:<div className="wg-variant-groups">{methods.map(m=>{const lines=designs.map((d,i)=>({d,i})).filter(x=>x.d.method===m);const visibleLine =
  lines.find(x => x.i === activeDesign) || lines[0];return <div className={`wg-variant-group ${!lines.length&&allocationFull?"wg-allocation-locked":""}`} key={m} onFocusCapture={()=>setFocusedMethod(m)} onClick={()=>{if(!busy&&(lines.length||!allocationFull))setFocusedMethod(m);}}><div className="wg-variant-head"><span className={`wg-method-heading ${(focusedMethod||designs[activeDesign]?.method)===m?"is-current":""}`}>{m}</span>{lines.length<=1&&<><button type="button" className="wg-inline-icon" title="Duplicate product line" aria-label="Duplicate product line" disabled={busy||!lines[0]||Number(lines[0].d.quantity)<=0||allocationFull||designs.length>=100} onClick={()=>{if(lines[0])copyDirectLine(lines[0].i);}}><Copy size={14}/></button>{lines[0]&&<button type="button" className="wg-inline-icon" title="Edit or remove product line" aria-label="Edit or remove product line" disabled={busy} onClick={()=>openLine(m,lines[0].i)}><Pencil size={14}/></button>}</>}<button type="button" className="wg-add-variant" aria-label={`Add ${m} product line`} disabled={busy||designs.length>=100||allocationFull} title={allocationFull?"Total quantity fully allocated":"Add product line"} onClick={()=>openLine(m)}><Plus size={19}/></button></div>{lines.length > 1 && (
  <div className="wg-compact-line-selector">
    <select
      aria-label={`${m} product line`}
      value={visibleLine?.i ?? ""}
      disabled={busy}
      onChange={e => {
        setActiveDesign(Number(e.target.value));
        setFocusedMethod(m);
      }}
    >
      {lines.map(({d, i}) => (
        <option key={d.lineId} value={i}>
          {lineLabel(d, i)} — {d.name || "Product"}
        </option>
      ))}
    </select>
  </div>
)}<div className={`wg-fixed-lines ${lines.length>1?"wg-multiple-lines":"wg-single-line"}`}>{(visibleLine?[visibleLine]:[{d:undefined,i:-1}]).map(({d,i})=><div className="wg-direct-line" key={i===lines[0]?.i||!d?`${m}-first`:d.lineId}>{lines.length>1&&<div className="wg-inline-line-head"><strong>{d?lineLabel(d,i):""}</strong><button type="button" className="wg-inline-icon" title="Duplicate product line" aria-label="Duplicate product line" disabled={busy||!d||Number(d.quantity)<=0||allocationFull||designs.length>=100} onClick={()=>copyDirectLine(i)}><Copy size={14}/></button>{d&&<button type="button" className="wg-inline-icon" title="Edit or remove product line" aria-label="Edit or remove product line" disabled={busy} onClick={()=>openLine(m,i)}><Pencil size={14}/></button>}</div>}<label>Product name<input maxLength={250} placeholder="Optional name" value={d?.name||""} disabled={busy||(!d&&allocationFull)} onFocus={()=>{if(d)setActiveDesign(i);}} onChange={e=>d?updateDesign(i,{name:e.target.value}):enterMethod(m,{name:e.target.value})}/></label><label>Quantity<input type="number" min="0" step="1" max={quantity>0?Math.max(0,remaining+Number(d?.quantity||0)):undefined} value={d?.quantity||""} placeholder="—" disabled={busy||(!d&&allocationFull)} onFocus={()=>{if(d)setActiveDesign(i);}} onChange={e=>d?updateDesign(i,{quantity:e.target.value}):enterMethod(m,{quantity:e.target.value})}/></label><label>Delivery date<IndianDateInput
  type="date" value={d?.delivery||""} disabled={busy||!d} onFocus={()=>{if(d)setActiveDesign(i);}} onChange={e=>updateDesign(i,{delivery:e.target.value})}/></label></div>)}</div><small className="wg-method-total">{allocation[m].toLocaleString("en-IN")} pcs</small></div>})}</div>}<div className="wg-allocation-status" role="status"><span>Allocated: {allocated.toLocaleString("en-IN")}</span><span style={{color:remaining<0?"#b91c1c":undefined}}>Remaining: {remaining.toLocaleString("en-IN")}</span></div></section></div><section className="wg-order-workflow"><div className="pi-catalog-head"><h4>03 · {(designs[activeDesign]&&lineLabel(designs[activeDesign],activeDesign)) || "Enter quantity to begin"} — Workflow operations <small>{designs[activeDesign]?.codes.length || 0} / {(master?masterTemplate:methodTemplate).length} selected</small></h4><div className="wg-workflow-controls"><div className="wg-workflow-tabs wg-workflow-method-tabs">{!master&&methods.map(m=><button key={m} type="button" aria-pressed={workflowMethod===m} className={workflowMethod===m?"wg-method-active":""} onClick={()=>{setFocusedMethod(m);setActiveDesign(designs.findIndex(d=>d.method===m));setCatalogError("");}}>{m}</button>)}</div><div className="wg-workflow-tabs wg-workflow-line-tabs">{designs.map((d,i)=><button key={i} type="button" aria-pressed={activeDesign===i} disabled={busy} className={activeDesign===i?"wg-method-active":""} onClick={()=>{setActiveDesign(i);setFocusedMethod(d.method);}}>{combinedIds.length?d.name:lineLabel(d,i)}</button>)}</div><div className="wg-workflow-actions"><button type="button" disabled={busy||!designs[activeDesign]?.codes.length} onClick={()=>setShowDependencyPreview(true)}>View workflow</button><button type="button" disabled={busy||!designs[activeDesign]} onClick={()=>updateDesign(activeDesign,{codes:master?masterTemplate.map(s=>s.step_code):methodCodes(methodTemplate.map(s=>s.step_code),workflowMethod)})}><Check size={14}/> Select all</button><button type="button" disabled={busy||!designs[activeDesign]} onClick={()=>updateDesign(activeDesign,{codes:master?dependencyClosure(mandatoryCodes):methodCodes([],workflowMethod)})}><Eraser size={14}/> Clear all</button>{admin&&<button type="button" disabled={busy} onClick={()=>void openOperation()}><Plus size={14}/> Add</button>}{admin&&<button type="button" disabled={busy} onClick={()=>{setCatalogError("");setShowOperationMaster(true);}}>Operation Master</button>}{admin&&<button type="button" disabled={busy} onClick={()=>archivedOperations===null?void openArchivedOperations():setArchivedOperations(null)}>Inactive</button>}</div></div></div>{catalogError&&<p role="alert" className="pi-warning">{catalogError}</p>}{error&&<p role="alert" className="pi-warning">{error}</p>}{admin&&archivedOperations!==null&&createPortal(<div className="wg-op-overlay"><section className="wg-op-dialog wg-om-inactive" role="dialog" aria-modal="true" aria-label="Inactive operations"><header><h3>Inactive operations</h3><button type="button" disabled={busy} onClick={()=>setArchivedOperations(null)} >Close</button></header><div className="wg-om-inactive-body">{catalogError&&<p role="alert" className="pi-warning">{catalogError}</p>}{archivedOperations.length===0&&<p>No inactive operations.</p>}{archivedOperations.map(s=><div key={s.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,padding:"4px 0"}}><span>{s.name} — {s.department_name||"Unassigned"}</span><button type="button" disabled={busy} onClick={()=>void reactivateOperation(s)}>Reactivate</button><button type="button" disabled={busy} onClick={()=>void permanentlyDeleteOperation(s)}>Delete permanently</button></div>)}</div></section></div>,document.body)}<div className="wg-department-grid">{Array.from(new Set([...['Sales','Planning','Purchase & Materials','Printing','In-House','Quality Checking','Packing & Delivery','Accounts'], ...(master?masterTemplate:methodTemplate).map(s=>s.department_name||'Unassigned')])).map(dept=>{const steps=(master?masterTemplate:methodTemplate).filter(s=>(s.department_name||'Unassigned')===dept);return <section className="wg-department-card" key={dept}><header><strong>{dept}</strong><small>{steps.filter(s=>designs[activeDesign]?.codes.includes(s.step_code)).length}/{steps.length}</small></header><div className="wg-department-items">{steps.map(s=><div className="pi-catalog-item" key={s.id}><label><input type="checkbox" checked={Boolean(designs[activeDesign]?.codes.includes(s.step_code))} disabled={busy||!designs[activeDesign]||dependencyClosure(master?mandatoryCodes:requiredCodesForMethod(workflowMethod)).includes(s.step_code)} onChange={e=>{toggleDependency(s.step_code,e.target.checked);}}/><span title={s.name}>{s.name}</span></label>{admin&&<button type="button" disabled={busy} aria-label={`Edit ${s.name}`} title={`Edit ${s.name}`} onClick={()=>void openOperation(s)}><Pencil size={12}/></button>}{admin&&<button type="button" disabled={busy||s.is_required} aria-label={`Deactivate ${s.name}`} title={`Deactivate ${s.name}`} onClick={()=>void deleteOperation(s)}>×</button>}</div>)}</div></section>;})}</div>{!templateActive && <p className="pi-warning">Workflow template is inactive. The backend will reject new orders until it is activated.</p>}</section><div className="pi-modal-actions"><strong className="wg-order-summary">{Number(quantity||0).toLocaleString()} {unit} · {orderRows.length} product line(s) · {orderRows.reduce((n,d)=>n+d.codes.length,0)} operations</strong><button type="button" className="pi-button pi-outline" disabled={busy} onClick={closeCreate}>Cancel</button><button type="submit" className="pi-button pi-primary" disabled={busy || !customer.trim() || !product.trim() || !quantityValid || !templateActive || orderRows.some(d=>!d.codes.length)||!orderRows.length}>{busy ? "Creating…" : <>Create order <ArrowRight size={16}/></>}</button></div></form></div></div>}
    {showCreate&&showDependencyPreview&&createPortal(<div className="wg-op-overlay" onKeyDown={e=>{if(e.key==="Escape")setShowDependencyPreview(false);}}><section className="wg-op-dialog" role="dialog" aria-modal="true" aria-label="Workflow preview" style={{width:"min(720px,94vw)",maxHeight:"85vh",overflow:"auto"}}><header><h3>Workflow preview — {designs[activeDesign]?lineLabel(designs[activeDesign],activeDesign):"Product line"}</h3><button type="button" onClick={()=>setShowDependencyPreview(false)}>×</button></header><p>Operations without prerequisites can run in parallel. All listed prerequisites must finish before a dependent operation starts.</p>{master&&<p>Approved-master conversion applies additional server-side rules; this is the template preview.</p>}{dependencyIssue(designs[activeDesign]?.codes||[])&&<p role="alert">{dependencyIssue(designs[activeDesign]?.codes||[])}</p>}{template.filter(t=>designs[activeDesign]?.codes.includes(t.step_code)).map(t=>{const ps=previewParents(t.id,designs[activeDesign]?.codes||[]);return <div key={t.id} style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,padding:"6px 0",borderBottom:"1px solid #dbe4ef",fontSize:12}}><strong>{t.name}{t.requires_approval?" · Verification":""}</strong><span>{ps.length?"Waits for: "+ps.map(p=>p.name).join(" + "):"No prerequisite · Ready"}</span></div>;})}<footer><button type="button" onClick={()=>setShowDependencyPreview(false)}>Close</button></footer></section></div>,document.body)}
    {admin&&showCreate&&showOperationMaster&&!adding&&createPortal(<div className="wg-op-overlay" onKeyDown={e=>{if(e.key==="Escape"&&!busy)setShowOperationMaster(false);}}><section className="wg-op-dialog wg-om-master" role="dialog" aria-modal="true" aria-label="Operation Master"><header><h3>Operation Master</h3><button type="button" disabled={busy} onClick={()=>setShowOperationMaster(false)}>×</button></header><small>Administrator configuration · Changes apply to future orders.</small><div className="wg-om-filters"><label>Search<input value={masterSearch} onChange={e=>setMasterSearch(e.target.value)} placeholder="Operation name"/></label><label>Method<select value={masterMethod} onChange={e=>setMasterMethod(e.target.value)}><option value="">All methods</option>{["OP","MOP","DP","WL"].map(m=><option key={m}>{m}</option>)}</select></label><label>Department<select value={masterDepartment} onChange={e=>setMasterDepartment(e.target.value)}><option value="">All departments</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label>Requirement<select value={masterRequirement} onChange={e=>setMasterRequirement(e.target.value)}><option value="">All requirements</option><option value="mandatory">Mandatory</option><option value="optional">Optional</option></select></label><button type="button" disabled={busy} onClick={()=>void openOperation()}>+ Add operation</button></div>{catalogError&&<p role="alert" className="pi-warning">{catalogError}</p>}<div className="wg-om-table"><table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr>{["Operation / Department","Methods","Requirement","Prerequisites","Approval","Actions"].map(h=><th key={h} style={{textAlign:"left",padding:6,borderBottom:"1px solid #cbd5e1"}}>{h}</th>)}</tr></thead><tbody>{template.filter(s=>(!masterSearch||`${s.name} ${s.department_name||""}`.toLowerCase().includes(masterSearch.toLowerCase()))&&(!masterMethod||applicable(s,masterMethod))&&(!masterDepartment||s.department_id===masterDepartment)&&(!masterRequirement||(masterRequirement==="mandatory"?s.is_required:!s.is_required))).map(s=><tr key={s.id} style={{borderBottom:"1px solid #e2e8f0"}}><td style={{padding:6}}><strong>{s.name}</strong><div>{s.department_name||"Unassigned"}</div></td><td>{(s.applicable_methods??["OP","MOP","DP","WL"]).join(" / ")}</td><td>{s.is_required?"Mandatory":"Optional"}</td><td>{templateDependencies.filter(d=>d.step_id===s.id).length} Always · {conditionalDependencies.filter(d=>d.step_id===s.id).length} If selected</td><td>{s.requires_approval?"Yes":"No"}</td><td><button type="button" disabled={busy} onClick={()=>void openOperation(s)}>Edit</button> <button type="button" disabled={busy||s.is_required} onClick={()=>void deleteOperation(s)}>Deactivate</button> <button type="button" disabled={busy} onClick={()=>void permanentlyDeleteOperation(s)}>Delete permanently</button></td></tr>)}</tbody></table></div>{resetNotice&&<p role="status" style={{margin:"0 20px",color:"#166534"}}>{resetNotice}</p>}{resetConfirm&&<div style={{margin:"0 20px",padding:12,border:"1px solid #fca5a5",borderRadius:8,background:"#fff1f2",color:"#991b1b"}}><strong>Reset entire workflow?</strong><p>All operations, including inactive ones, become Optional. All Always and If selected links are removed. Current draft selections will be cleared. Existing orders remain unchanged. Back up your database first.</p><button type="button" disabled={busy} onClick={()=>setResetConfirm(false)}>Cancel</button> <button type="button" disabled={busy} style={{background:"#b91c1c",color:"white"}} onClick={()=>void resetWorkflow()}>{busy?"Resetting…":"Confirm Reset"}</button></div>}<footer><button type="button" disabled={busy} onClick={()=>{setResetConfirm(true);setResetNotice("");setCatalogError("");}}>Reset Workflow</button><button type="button" disabled={busy} onClick={()=>{setShowOperationMaster(false);void openArchivedOperations();}}>Inactive operations</button><button type="button" disabled={busy} onClick={()=>setShowOperationMaster(false)}>Close</button></footer></section></div>,document.body)}
    {admin&&showCreate&&adding&&createPortal(<div className="wg-op-overlay" onKeyDown={e=>{if(e.key==="Escape"&&!busy)setAdding(false);}}><section className="wg-op-dialog wg-om-editor" role="dialog" aria-modal="true" aria-label={editingStep?"Edit workflow operation":"Add workflow operation"}><header><h3>{editingStep?"Edit workflow operation":"Add workflow operation"}</h3><button type="button" disabled={busy} onClick={()=>setAdding(false)}>×</button></header><div className="wg-om-editor-body"><label>Operation name<input autoFocus maxLength={200} value={newName} onChange={e=>setNewName(e.target.value)}/></label><div className="wg-op-grid"><label>Department<select value={newDepartment} onChange={e=>setNewDepartment(e.target.value)}><option value="">Select department</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label></div><fieldset style={{border:"1px solid #dbe4ef",borderRadius:6,padding:8}}><legend>Before starting this operation</legend><small>Always includes the prerequisite. If selected waits only when included. Existing archived links are retained.</small><div style={{maxHeight:190,overflowY:"auto",marginTop:6}}>{template.filter(t=>t.id!==editingStep).map(t=><div key={t.id} style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 120px",alignItems:"center",gap:8,padding:"3px 0"}}><span>{t.name}</span><select aria-label={`Dependency on ${t.name}`} disabled={busy} value={newParents.includes(t.id)?"always":newConditionalParents.includes(t.id)?"conditional":"none"} onChange={e=>{const v=e.target.value;setNewParents(old=>v==="always"?[...old.filter(x=>x!==t.id),t.id]:old.filter(x=>x!==t.id));setNewConditionalParents(old=>v==="conditional"?[...old.filter(x=>x!==t.id),t.id]:old.filter(x=>x!==t.id));}}><option value="none">None</option><option value="always">Always</option><option value="conditional">If selected</option></select></div>)}</div></fieldset><fieldset style={{border:"1px solid #dbe4ef",borderRadius:6,padding:8}}><legend>Applicable production methods</legend><div style={{display:"flex",flexWrap:"wrap",gap:12}}>{["OP","MOP","DP","WL"].map(m=><label key={m} style={{display:"flex",alignItems:"center",gap:4}}><input type="checkbox" style={{width:14,height:14}} checked={operationMethods.includes(m)} onChange={e=>setOperationMethods(old=>e.target.checked?[...old,m]:old.filter(x=>x!==m))}/>{m}</label>)}</div><small>Operations appear for their applicable production methods.</small></fieldset><div className="wg-op-approval"><div><strong>Operation requirement</strong><small>Mandatory or optional for applicable production methods.</small></div><div>{[true,false].map(v=><button key={String(v)} type="button" disabled={busy} aria-pressed={operationRequired===v} onClick={()=>setOperationRequired(v)}>{v?"Mandatory":"Optional"}</button>)}</div></div><div className="wg-op-approval"><div><strong>Approval required</strong><small>Verification before completing the operation.</small></div><div>{[false,true].map(v=><button key={String(v)} type="button" aria-pressed={approvalRequired===v} onClick={()=>{setApprovalRequired(v);if(!v)setApprover("");}}>{v?"Yes":"No"}</button>)}</div></div>{approvalRequired&&<label>Approved by *<select value={approver} onChange={e=>setApprover(e.target.value)}><option value="">Select approver</option>{approvers.map(u=><option key={u.id} value={u.id}>{u.name} — {u.role}</option>)}</select><small>Active employees with login accounts and administrators.</small></label>}{catalogError&&<p role="alert">{catalogError}</p>}</div><footer><button type="button" disabled={busy} onClick={()=>setAdding(false)}>Cancel</button><button type="button" disabled={busy||!operationMethods.length||!newName.trim()||!newDepartment||(approvalRequired&&!approver)} onClick={()=>void addOperation()}>Save operation</button></footer></section></div>,document.body)}
    {showCreate&&lineDraft&&createPortal(<div className="wg-line-overlay" onClick={closeLine} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();closeLine();}}}><div className="wg-line-dialog" role="dialog" aria-modal="true" aria-labelledby="wg-line-title" onClick={e=>e.stopPropagation()}><header><div><h3 id="wg-line-title">{lineDraft.row.lineId||lineLabel(lineDraft.row,lineDraft.index)}</h3><small>{lineDraft.index<0?"New product line":"Edit product line"}</small></div><button type="button" aria-label="Close" onClick={closeLine}><X size={18}/></button></header><form onSubmit={e=>{e.preventDefault();saveLine();}}><div className="wg-line-body"><label>Product name<input maxLength={250} placeholder="Optional for single product" value={lineDraft.row.name} onChange={e=>setLineDraft({...lineDraft,row:{...lineDraft.row,name:e.target.value}})}/></label><div className="wg-line-fields"><label>Quantity (pieces)<input autoFocus required type="number" min="1" step="1" value={lineDraft.row.quantity} onChange={e=>{setLineError("");setLineDraft({...lineDraft,row:{...lineDraft.row,quantity:e.target.value}});}}/></label><label>Delivery date<IndianDateInput
  type="date" value={lineDraft.row.delivery} onChange={e=>setLineDraft({...lineDraft,row:{...lineDraft.row,delivery:e.target.value}})}/></label></div><div className="wg-line-available"><small>Available quantity for this line</small><strong>{totalInput===""?"Not specified":(remaining+(lineDraft.index>=0?Number(designs[lineDraft.index].quantity):0)).toLocaleString("en-IN")+" pcs"}</strong></div>{lineError&&<p role="alert">{lineError}</p>}{confirmLineDelete&&<p role="alert">Remove this product line and its quantity?</p>}</div><footer>{lineDraft.index>=0&&<><button type="button" className="wg-line-danger" onClick={()=>confirmLineDelete?removeLine():setConfirmLineDelete(true)}>{confirmLineDelete?"Confirm delete":"Delete"}</button><button type="button" title="Duplicate product line" aria-label="Duplicate product line" disabled={designs.length>=100||allocationFull} onClick={()=>openLine(lineDraft.row.method,-1,lineDraft.row)}><Copy size={16}/></button></>}<span className="wg-line-spacer"/><button type="button" onClick={closeLine}>Cancel</button><button className="wg-line-save" type="submit">Save</button></footer></form></div></div>,document.body)}

  </div>;
}
