import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { ReactFlow, Background, Controls, Handle, Position, MarkerType, useNodesState, useReactFlow, ReactFlowProvider } from "@xyflow/react";
import type { Node, Edge as FlowEdge, NodeProps } from "@xyflow/react";
import ELK from "elkjs/lib/elk.bundled.js";
import { CheckCircle2, GitBranch, UserRound, ShieldCheck, Activity, Search, Trash2, ChevronDown, Pencil, Plus, Copy, Monitor, Check, X, ArrowRight, Eraser } from "lucide-react";
import { motion } from "framer-motion";
import "@xyflow/react/dist/style.css";
import type { FormEvent, ReactNode } from "react";
import { authHeaders } from "../utils/auth";
import "./ProductionIntelligence.css";
import "./SmartOrder.css";
import OperationCard from "./OperationCard";
import DepartmentStudio from "./DepartmentStudio";
import DepartmentDailyReport from "./DepartmentDailyReport";
import { Graph } from "@antv/g6";
type RoleUser = { role: string; username?: string };
type RegisterFields = { nlp_number: string; order_date: string; customer_ot_number: string; customer_po_number: string; print_method: string; order_source: string; owner_employee_id: string; current_stage: string; current_action: string };
type RegisterEmployee = { id: string; first_name: string; last_name?: string; employee_code?: string; employment_status: string };
const emptyRegister = (): RegisterFields => ({nlp_number:"",order_date:"",customer_ot_number:"",customer_po_number:"",print_method:"",order_source:"",owner_employee_id:"",current_stage:"",current_action:""});
const registerPayload = (fields: RegisterFields) => Object.fromEntries(Object.entries(fields).filter(([key])=>key!=="order_date").map(([key,value])=>[key,value.trim() || null]));
function RegisterInputs({fields,change,employees,disabled,hideWorkflowFields=false}: {fields:RegisterFields;change:(key:keyof RegisterFields,value:string)=>void;employees:RegisterEmployee[];disabled:boolean;hideWorkflowFields?:boolean}) {
 const inputs: {key:keyof RegisterFields;label:string;max:number}[] = [{key:"nlp_number",label:"NLP number",max:80},{key:"customer_ot_number",label:"Customer OT number",max:100},{key:"customer_po_number",label:"Customer PO number",max:100},{key:"order_source",label:"Order source",max:100},{key:"current_stage",label:"Current stage",max:100},{key:"current_action",label:"Current action",max:150}];
 return <fieldset disabled={disabled} className="pi-form-grid" style={{border:0,padding:0,margin:"12px 0"}}><legend>NLP register information</legend>{inputs.filter(f=>!hideWorkflowFields || (f.key!=="current_stage" && f.key!=="current_action")).map(f=><label key={f.key}>{f.label}<input maxLength={f.max} value={fields[f.key]} onChange={e=>change(f.key,e.target.value)}/></label>)}{!hideWorkflowFields&&<label>Print method<select value={fields.print_method} onChange={e=>change("print_method",e.target.value)}><option value="">Not set</option><option value="OP">OP — Offset Print</option><option value="DP">DP — Digital Print</option><option value="WL">WL — Label Print</option></select></label>}<label>Order owner<select value={fields.owner_employee_id} onChange={e=>change("owner_employee_id",e.target.value)}><option value="">Not assigned</option>{fields.owner_employee_id&&!employees.some(e=>e.id===fields.owner_employee_id)&&<option value={fields.owner_employee_id}>Existing owner (unavailable)</option>}{employees.map(e=><option key={e.id} value={e.id}>{[e.first_name,e.last_name].filter(Boolean).join(" ")} {e.employee_code?`(${e.employee_code})`:""}</option>)}</select></label></fieldset>;
}
export type Order = Partial<{[K in keyof RegisterFields]: string | null}> & { owner_name?: string | null; id: string; order_number: string; customer_name: string; product_name: string; quantity?: number; unit?: string; priority?: string; delivery_date?: string | null; status: string; total_tasks?: number; completed_tasks?: number; created_at?: string };
export type Task = { id: string; order_id: string; step_code: string; step_name: string; description?: string | null; status: string; department_name?: string | null; assigned_employee_id?: string | null; requires_approval?: boolean; completion_note?: string | null; order_number?: string; customer_name?: string; product_name?: string; queue_type?: string; first_name?: string; last_name?: string };
export type Edge = { task_id: string; prerequisite_task_id: string };
type TemplateStep = { id: string; step_code: string; name: string; is_required: boolean; department_name?: string | null; display_order: number };
export type HistoryEvent = { id: string; task_id?: string; action: string; previous_status?: string | null; new_status?: string | null; created_at: string; details?: unknown };
type OrderDetails = { order: Order; tasks: Task[]; dependencies: Edge[] };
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

type OperationNode = Node<{task: Task; external: boolean; content: ReactNode}, "operation">;
function Operation({data}: NodeProps<OperationNode>) {
  const t = data.task;
  return <motion.div initial={{opacity:0}} animate={{opacity:1}} className={`wg-operation wg-operation-${t.status} ${data.external ? "wg-external" : ""}`}>
    <Handle type="target" position={Position.Left}/>
    <div className="wg-operation-kicker"><GitBranch size={14}/>{data.external ? "LINKED DEPARTMENT" : "PRODUCTION OPERATION"}</div>
    <h4>{t.step_name}</h4><div className="wg-operation-status">{t.status === "completed" ? <CheckCircle2 size={15}/> : <Activity size={15}/>} {label(t.status)}</div>
    <small>{t.department_name || "Unassigned"}</small>
    {data.content}
    <Handle type="source" position={Position.Right}/>
  </motion.div>;
}
const operationTypes = {operation: Operation};
const elk = new ELK();
function WorkflowCanvas({items, all, dependencies, render}: {items: Task[]; all: Task[]; dependencies: Edge[]; render: (t:Task, external:boolean)=>ReactNode}) {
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
  useEffect(()=>{setNodes(previous=>included.map(t=>({id:t.id,type:"operation",position:previous.find(n=>n.id===t.id)?.position||positions[t.id]||{x:0,y:0},data:{task:t,external:!ids.has(t.id),content:render(t,!ids.has(t.id))}})));},[render,positions,setNodes]);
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
      const cx=width/2, cy=height/2;
      const rx=Math.max(100,width/2-110), ry=Math.max(100,height/2-85);
      const nodes=[{id:"order",style:{x:cx,y:cy,size:110,fill:"#15365e",stroke:"#60a5fa",lineWidth:4,halo:true,haloStroke:"#93c5fd",haloLineWidth:10,label:false,icon:true,iconText:`${progress}%`,iconFill:"#ffffff",iconFontSize:30,iconFontWeight:700,iconTextAlign:"center" as const,iconTextBaseline:"middle" as const}} , ...groups.map((g,i)=>{const angle=i*2*Math.PI/groups.length-Math.PI/2;const done=finished(g.tasks);const color=g.tasks.length&&done===g.tasks.length?"#059669":g.tasks.some(t=>["ready","in_progress","awaiting_approval","needs_correction"].includes(t.status))?"#1685e8":"#94a3b8";return {id:`dept-${i}`,style:{x:cx+rx*Math.cos(angle),y:cy+ry*Math.sin(angle),size:66,fill:"#ffffff",stroke:color,lineWidth:3,iconText:g.name.split(/\s+/).filter(w=>w!=="&").slice(0,2).map(w=>w[0]).join(""),iconFill:color,iconFontSize:17,iconFontWeight:700,labelText:`${g.name}\n${done}/${g.tasks.length} operations`,labelFill:"#17365e",labelPlacement:"bottom" as const,labelFontSize:12}};})];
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
  return <div style={{display:"flex",flexDirection:"column",flex:1,minHeight:0,height:"100%",gap:8}}>
    <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}><strong>360° Production Network</strong><button className="pi-button pi-outline" onClick={()=>void graphRef.current?.fitView()}>Fit view</button><button className="pi-button pi-outline" onClick={()=>setFocus("")}>Reset focus</button><small>Spokes represent department membership, not prerequisites.</small></div>
    {graphError&&<p role="alert">Network error: {graphError}</p>}
    <div style={{display:"flex",flex:1,minHeight:0,gap:12}}><div className="pi-radar-shell"><div ref={host} className="pi-radar-canvas"/><section className="pi-radar-summary" aria-label="Production progress"><div className="pi-radar-kicker"><Activity size={13}/> PRODUCTION PROGRESS</div><div className="pi-radar-number">{completed}<span> / {total}</span></div><div className="pi-radar-caption">Operations finished</div><div className="pi-radar-track" role="progressbar" aria-label="Order progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{width:`${progress}%`}}/></div><div className="pi-radar-remaining">{total-completed} operations remaining</div></section></div>{focused&&<aside style={{width:320,maxWidth:"40%",overflowY:"auto",padding:12,border:"1px solid #dbe7f5",borderRadius:12,background:"white"}}><h3>{focused.name}</h3><p>{finished(focused.tasks)}/{focused.tasks.length} operations finished</p>{focused.tasks.map(t=><article key={t.id} className={`wg-operation wg-operation-${t.status}`} style={{width:"auto",marginBottom:10}}><h4>{t.step_name}</h4><span className="wg-operation-status">{label(t.status)}</span>{render(t,false)}</article>)}<h4>Actual dependency connections</h4>{linked.map(e=><p key={`${e.prerequisite_task_id}-${e.task_id}`} style={{fontSize:12}}>{tasks.find(t=>t.id===e.prerequisite_task_id)?.step_name||e.prerequisite_task_id} → {tasks.find(t=>t.id===e.task_id)?.step_name||e.task_id}</p>)}</aside>}</div>
    <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>{groups.map(g=><button key={g.name} type="button" className="pi-button pi-outline" aria-pressed={focus===g.name} onClick={()=>setFocus(g.name)} style={{fontSize:11,padding:"5px 8px",borderColor:focus===g.name?"#1685e8":undefined}}>{g.name}</button>)}</div>
  </div>;
}

export default function ProductionIntelligence({ user, department, navigationTarget }: { user: RoleUser; department?: string; navigationTarget?: {orderId: string | null; taskId: string | null} | null }) {
  const admin = user.role === "admin";
  const [tab, setTab] = useState<"overview" | "workflow" | "tasks" | "history">(navigationTarget?.orderId && !department ? "tasks" : department ? "workflow" : "overview");
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderQuery, setOrderQuery] = useState("");
  const [orderStatus, setOrderStatus] = useState("all");
  const visibleOrders = orders.filter(o => (orderStatus === "all" || o.status === orderStatus) && [o.order_number, o.customer_name, o.product_name, o.nlp_number, o.customer_ot_number, o.customer_po_number, o.owner_name, o.current_stage, o.current_action, o.print_method].join(" ").toLowerCase().includes(orderQuery.trim().toLowerCase()));
  const [myTasks, setMyTasks] = useState<Task[]>([]);
  const selectionKey = `wg360.production.order.${user.role}.${user.username || ""}`;
  const [selectedId, setSelectedId] = useState(() => {
    if (navigationTarget?.orderId && !department) return navigationTarget.orderId;
    try { return sessionStorage.getItem(selectionKey) || ""; } catch { return ""; }
  });
  const rememberOrder = useCallback((id: string) => {
    try { if (id) sessionStorage.setItem(selectionKey, id); else sessionStorage.removeItem(selectionKey); } catch { /* Storage unavailable */ }
    setSelectedId(id);
  }, [selectionKey]);
  const [details, setDetails] = useState<OrderDetails | null>(null);
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const [template, setTemplate] = useState<TemplateStep[]>([]);
  const [templateActive, setTemplateActive] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [catalogError,setCatalogError]=useState("");
  const [adding,setAdding]=useState(false);
  const [newName,setNewName]=useState("");
  const [newDepartment,setNewDepartment]=useState("");
  const [newParent,setNewParent]=useState("");
  const [departments,setDepartments]=useState<{id:string;name:string}[]>([]);
  async function reloadTemplate(){const d=await api<{template:{is_active:boolean};steps:TemplateStep[]}>("/template");setTemplate(d.steps);setTemplateActive(d.template.is_active);setSelectedSteps(old=>old.filter(code=>d.steps.some(s=>s.step_code===code)));setDesigns(old=>old.map(item=>({...item,codes:item.codes.filter(code=>d.steps.some(s=>s.step_code===code))})));}
  async function addOperation(){setBusy(true);setCatalogError("");try{const d=await api<{step:TemplateStep}>("/template/steps",{method:"POST",body:JSON.stringify({name:newName,department_id:newDepartment,prerequisite_ids:newParent?[newParent]:[]})});await reloadTemplate();setSelectedSteps(old=>[...old,d.step.step_code]);setDesigns(old=>old.map((item,i)=>i===activeDesign?{...item,codes:[...item.codes,d.step.step_code]}:item));setAdding(false);setNewName("");setNewParent("");}catch(e){setCatalogError(e instanceof Error?e.message:"Unable to add operation");}finally{setBusy(false);}}
  async function deleteOperation(s:TemplateStep){if(!window.confirm(`Remove ${s.name} from future orders? Existing orders are unchanged.`))return;setBusy(true);setCatalogError("");try{await api(`/template/steps/${s.id}`,{method:"DELETE"});await reloadTemplate();}catch(e){setCatalogError(e instanceof Error?e.message:"Unable to remove operation");}finally{setBusy(false);}}

  const [registerFields,setRegisterFields]=useState<RegisterFields>(emptyRegister);
  const [registerEmployees,setRegisterEmployees]=useState<RegisterEmployee[]>([]);
  const [ownerError,setOwnerError]=useState("");
  const [editingRegister,setEditingRegister]=useState<Order|null>(null);
  const [deleting,setDeleting]=useState<Order|null>(null);
  const [confirmation,setConfirmation]=useState("");
  async function removeOrder(){if(!admin||busy||!deleting||confirmation!==deleting.order_number)return;setBusy(true);setError("");try{await api(`/orders/${deleting.id}`,{method:"DELETE",body:JSON.stringify({confirmation})});if(selectedId===deleting.id){rememberOrder("");setDetails(null);setEvents([]);}setOrders(previous=>previous.filter(o=>o.id!==deleting.id));setExpandedOrders(previous=>previous.filter(id=>id!==deleting.id));setDeleting(null);setMessage("Order deleted.");await refresh();}catch(e){setError(e instanceof Error?e.message:"Delete failed");}finally{setBusy(false);}}
  const [expandedOrders,setExpandedOrders]=useState<string[]>([]);
  const [editFields,setEditFields]=useState<RegisterFields>(emptyRegister);
  useEffect(()=>{if(!admin)return;let live=true;fetch("/api/employees",{headers:authHeaders()}).then(async r=>{if(!r.ok)throw new Error("Unable to load order owners");return r.json();}).then(d=>{if(live)setRegisterEmployees((d.employees||[]).filter((e:RegisterEmployee)=>e.employment_status==="active"));}).catch(e=>{if(live)setOwnerError(e.message);});return()=>{live=false;};},[admin]);
  function openRegisterEdit(order:Order){const fields=emptyRegister();for(const key of Object.keys(fields) as (keyof RegisterFields)[])fields[key]=order[key]||"";fields.order_date=fields.order_date.slice(0,10);setEditFields(fields);setError("");setEditingRegister(order);}
  async function saveRegister(event:FormEvent){event.preventDefault();if(!editingRegister)return;setBusy(true);setError("");try{const payload=registerPayload(editFields);if(editFields.owner_employee_id===(editingRegister.owner_employee_id||""))delete payload.owner_employee_id;await api(`/orders/${editingRegister.id}/register`,{method:"PATCH",body:JSON.stringify(payload)});setEditingRegister(null);setMessage("Order register updated.");await refresh();}catch(e){setError(e instanceof Error?e.message:"Unable to update register");}finally{setBusy(false);}}
  const [customer, setCustomer] = useState("");
  const [product, setProduct] = useState("");
  const [designs, setDesigns] = useState<{name:string; quantity:string; method:string; delivery:string; codes:string[]; lineId?:string}[]>([]);
  const methods = ["OP","DP","WL"] as const;
  const [activeDesign,setActiveDesign]=useState(0);
  const unit="pieces";
  const [priority,setPriority]=useState("normal");
  const [totalInput,setTotalInput]=useState("");
  const [lineDraft,setLineDraft]=useState<{index:number; row:(typeof designs)[number]}|null>(null);
  const [lineError,setLineError]=useState("");
  const [confirmLineDelete,setConfirmLineDelete]=useState(false);
  const lineSequence=useRef<Record<string,number>>({OP:0,DP:0,WL:0});
  const lineLabel=(d:(typeof designs)[number],i:number)=>d.lineId||d.method+(designs.slice(0,i+1).filter(x=>x.method===d.method).length);
  const designLabel=(d:(typeof designs)[number])=>d.name.trim()||product.trim();
  const orderRows=designs.filter(d=>Number(d.quantity)>0);
  const allocation=Object.fromEntries(methods.map(m=>[m,designs.filter(d=>d.method===m).reduce((n,d)=>n+Number(d.quantity||0),0)]));
  const allocated=designs.reduce((n,d)=>n+Number(d.quantity||0),0);
  const quantity=Number(totalInput);
  const remaining=quantity-allocated;
  const allocationFull=Number.isSafeInteger(quantity)&&quantity>0&&remaining<=0;
  const quantityValid=designs.length>0&&designs.length<=100&&Number.isSafeInteger(quantity)&&quantity>0&&remaining===0&&orderRows.length>0&&orderRows.every(d=>designLabel(d)&&Number.isSafeInteger(Number(d.quantity))&&Number(d.quantity)>0&&d.codes.length>0&&d.codes.length<=100);
  const dueDate=orderRows.every(d=>d.delivery)?orderRows.map(d=>d.delivery).sort().slice(-1)[0]||null:null;
  function updateDesign(index:number, patch:Partial<(typeof designs)[number]>) {setDesigns(old=>old.map((d,i)=>i===index?{...d,...patch}:d));}
  function enterMethod(method:string, patch:Partial<(typeof designs)[number]>){
    const index=designs.findIndex(d=>d.method===method);
    if(index>=0){updateDesign(index,patch);setActiveDesign(index);return;}
    if(busy||allocationFull||designs.length>=100||!patch.quantity)return;
    lineSequence.current[method]++;
    setDesigns(old=>[...old,{name:"",quantity:"",method,delivery:"",codes:[...selectedSteps],lineId:method+lineSequence.current[method],...patch}]);
    setActiveDesign(designs.length);
  }
  function openLine(method:string,index=-1,copy?: (typeof designs)[number]){
    if(index<0&&(designs.length>=100||allocationFull))return;
    const existing=designs.find(d=>d.method===method);
    const row=index>=0?{...designs[index],codes:[...designs[index].codes]}:{name:copy?.name||"",quantity:copy?.quantity||"",method,delivery:copy?.delivery||existing?.delivery||"",codes:[...(copy?.codes??existing?.codes??selectedSteps)],lineId:method+(lineSequence.current[method]+1)};
    setLineDraft({index,row});setLineError("");setConfirmLineDelete(false);
  }
  function closeLine(){setLineDraft(null);setLineError("");setConfirmLineDelete(false);}
  function saveLine(){if(!lineDraft)return;const {index,row}=lineDraft;const n=Number(row.quantity);const available=quantity-allocated+(index>=0?Number(designs[index].quantity):0);if(!Number.isSafeInteger(n)||n<=0){setLineError("Enter a positive whole-number quantity.");return;}if(totalInput!==""&&(!Number.isSafeInteger(quantity)||quantity<=0||n>available)){setLineError("Quantity exceeds available allocation or total quantity is invalid.");return;}if(index<0){lineSequence.current[row.method]++;setDesigns(old=>[...old,row]);setActiveDesign(designs.length);}else{updateDesign(index,row);setActiveDesign(index);}closeLine();}
  function removeLine(){if(!lineDraft||lineDraft.index<0)return;const index=lineDraft.index;setDesigns(old=>old.filter((_,i)=>i!==index));setActiveDesign(i=>Math.max(0,i>index?i-1:i===index?Math.min(i,designs.length-2):i));closeLine();}
  const [selectedSteps, setSelectedSteps] = useState<string[]>([]);
  const [mapView, setMapView] = useState(true);
  const [filter, setFilter] = useState("all");
  const [taskQuery, setTaskQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [taskSort, setTaskSort] = useState("operation");
  const [taskGroup, setTaskGroup] = useState("none");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const pendingOrder = useRef(navigationTarget?.orderId || "");
  const [highlight, setHighlight] = useState(navigationTarget?.taskId || "");
  const targetCard = useRef<HTMLDivElement>(null);
  const refresh = useCallback(async () => {
    try {
      const orderData = await api<{ orders: Order[] }>("/orders");
      setOrders(orderData.orders || []);
      let remembered = "";
      try { remembered = sessionStorage.getItem(selectionKey) || ""; } catch { /* Storage unavailable */ }
      const available = orderData.orders || [];
      const target = pendingOrder.current;
      pendingOrder.current = "";
      if (target && !available.some(o => o.id === target)) { setError("The requested production order is no longer available."); setHighlight(""); setTab("overview"); }
      rememberOrder(target && available.some(o => o.id === target) ? target : available.some(o => o.id === remembered) ? remembered : department ? "" : available[0]?.id || "");
      if (!admin) {
        const queue = await api<{ tasks: Task[] }>("/my-tasks");
        setMyTasks(queue.tasks || []);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load production data"); }
    finally { setLoading(false); }
  }, [admin, department, selectionKey, rememberOrder]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!selectedId) { setDetails(null); setEvents([]); return; }
    let live = true;
    Promise.all([api<OrderDetails>(`/orders/${selectedId}`), api<{ events: HistoryEvent[] }>(`/orders/${selectedId}/history`)]).then(([d, h]) => {
      if (live) { setDetails(d); setEvents(h.events || []); }
    }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [selectedId, orders]);
  useEffect(() => {
    if (!admin) return;
    api<{departments:{id:string;name:string}[]}>("/departments").then(d=>setDepartments(d.departments)).catch(e=>setCatalogError(e.message));
    api<{ template: { is_active: boolean }; steps: TemplateStep[] }>("/template").then((d) => {
      setTemplate(d.steps || []); setTemplateActive(Boolean(d.template?.is_active));
      setSelectedSteps((old) => old.length ? old : (d.steps || []).filter((s) => s.is_required).map((s) => s.step_code));
    }).catch((e) => setError(e.message));
  }, [admin]);

  useEffect(() => {
    if (!highlight || loading || tab !== "tasks" || details?.order.id !== selectedId) return;
    if (!details.tasks.some(t => t.id === highlight)) { setMessage("The requested operation is no longer available in this order."); setHighlight(""); return; }
    const frame = requestAnimationFrame(() => targetCard.current?.scrollIntoView({block:"center", behavior:"smooth"}));
    return () => cancelAnimationFrame(frame);
  }, [highlight, loading, tab, details, selectedId]);
  const tasks = (admin ? details?.tasks || [] : myTasks.filter((t) => t.order_id === selectedId)).filter(t => !department || t.department_name === department);
  const departmentName = (t: Task) => t.department_name || "Not assigned";
  const employeeName = (t: Task) => [t.first_name, t.last_name].filter(Boolean).join(" ") || "Not assigned";
  const taskDepartments = Array.from(new Set(tasks.map(departmentName))).sort();
  const taskValue = (t: Task, field: string) => field === "department" ? departmentName(t) : field === "employee" ? employeeName(t) : field === "status" ? label(t.status) : t.step_name;
  const visibleTasks = tasks.filter(t => (filter === "all" || t.status === filter) && (departmentFilter === "all" || departmentName(t) === departmentFilter) && [t.step_name, departmentName(t), employeeName(t)].join(" ").toLowerCase().includes(taskQuery.trim().toLowerCase())).sort((a,b) => taskValue(a,taskSort).localeCompare(taskValue(b,taskSort)) || a.step_name.localeCompare(b.step_name));
  const groupedTasks = new Map<string, Task[]>();
  visibleTasks.forEach(t => { const key = taskValue(t, taskGroup); groupedTasks.set(key, [...(groupedTasks.get(key) || []), t]); });
  const counts = useMemo(() => {
    const all = (admin ? details?.tasks || [] : myTasks.filter(t => t.order_id === selectedId)).filter(t => !department || t.department_name === department);
    return { ready: all.filter((t) => t.status === "ready").length, active: all.filter((t) => t.status === "in_progress").length, approval: all.filter((t) => t.status === "awaiting_approval").length, done: all.filter((t) => ["completed", "skipped"].includes(t.status)).length };
  }, [admin, details, myTasks, department, selectedId]);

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
    return result.filter(t => !department || t.department_name === department);
  }, [details, department]);
  const done = ordered.filter(t => ["completed", "skipped"].includes(t.status)).length;
  const progress = ordered.length ? Math.round(done / ordered.length * 100) : 0;
  const prerequisites = (t: Task) => (details?.dependencies || []).filter(e => e.task_id === t.id).map(e => details?.tasks.find(x => x.id === e.prerequisite_task_id)?.step_name || e.prerequisite_task_id);
  const canAct = (t: Task) => admin || myTasks.some(x => x.id === t.id);
  function taskActions(t: Task) {
    return <div className="pi-stage-actions">{canAct(t) && t.status === "ready" && <button disabled={busy} onClick={() => void act(t, "start")}>Start task</button>}{canAct(t) && ["in_progress", "needs_correction"].includes(t.status) && <button disabled={busy} onClick={() => void act(t, "complete")}>Submit completion</button>}{admin && t.status === "awaiting_approval" && <button disabled={busy} onClick={() => void act(t, "review")}>Review</button>}</div>;
  }
  function operationContent(t:Task, external=false) {
    if(external)return null;
    return <div className="wg-operation-details nodrag nopan nowheel"><div><UserRound size={15}/><span>Assigned employee<strong>{[t.first_name,t.last_name].filter(Boolean).join(" ")||"Not assigned"}</strong></span></div><div><ShieldCheck size={15}/><span>Approval required<strong>{t.requires_approval?"Yes":"No"}</strong></span></div><section><small>PREREQUISITES</small>{prerequisites(t).map((name,i)=><p key={i}>{name}</p>)}{!prerequisites(t).length&&<p>None</p>}</section>{t.description&&<section><small>INSTRUCTIONS</small><p>{t.description}</p></section>}{t.completion_note&&<section><small>COMPLETION NOTE</small><p>{t.completion_note}</p></section>}{taskActions(t)}</div>;
  }
  
function register(items: Task[]) {
  return (
    <div className="wg-operation-register oc-register">
      {items.map(t => (
        <div key={t.id} ref={t.id === highlight ? targetCard : undefined} style={t.id === highlight ? {outline:"2px solid #1463ff",outlineOffset:3,borderRadius:12,minWidth:0} : {display:"contents"}}>
        <OperationCard
          key={t.id}
          task={t}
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
    event.preventDefault(); setError(""); setMessage("");
    if (!quantityValid) {setError("Enter a positive total quantity, allocate it fully, and select operations for every product line.");return;}
    if (!orderRows.length || orderRows.some(d=>!d.codes.length||d.codes.length>100)) {setError("Each active print method requires 1–100 operations.");return;}
    setBusy(true);
    try {
      const data = await api<{ order: Order }>("/orders", { method: "POST", body: JSON.stringify({
        customer_name: customer, product_name: product, quantity: Number(quantity), print_allocations: allocation, unit, priority,
        delivery_date: dueDate, ...registerPayload(registerFields), print_method: new Set(orderRows.map(d=>d.method)).size===1 ? orderRows[0].method : null,
        designs: orderRows.map(d=>({design_name:designLabel(d),quantity:Number(d.quantity),unit,print_method:d.method,delivery_date:d.delivery || null,selected_step_codes:d.codes})),
      }) });
      setShowCreate(false); setRegisterFields(emptyRegister()); setCustomer(""); setProduct("");  setDesigns([]);setActiveDesign(0);setTotalInput("");lineSequence.current={OP:0,DP:0,WL:0};closeLine();
      setMessage(`Production order ${data.order.order_number} created.${data.order.created_at ? ` ${createdText(data.order.created_at)}` : ""}`);
      await refresh(); rememberOrder(data.order.id); setOrderQuery(""); setOrderStatus("all"); setTab("overview");
    } catch (e) { setError(e instanceof Error ? e.message : "Order creation failed"); }
    finally { setBusy(false); }
  }

  const departmentStudio = Boolean(department);
  const workspaceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab !== "workflow" || departmentStudio) return;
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
  if (departmentStudio) return <div className="pi-root">
    {error && <div className="pi-alert pi-error" role="alert">{error}<button onClick={()=>setError("")}>×</button></div>}
    {message && <div className="pi-alert pi-success" role="status">{message}<button onClick={()=>setMessage("")}>×</button></div>}
    {!selectedId ? <><div className="pi-panel pi-empty">Select a production order in Production Overview to view order-specific operations. Daily reporting is available below without selecting an order.</div><DepartmentDailyReport key={department} department={department || ""} admin={admin}/></> : loading ? <div className="pi-panel">Loading production data…</div> : details?.order.id === selectedId ? <DepartmentStudio admin={admin} key={`${selectedId}-${department}`} department={department || ""} order={details.order} tasks={ordered} all={details.tasks} dependencies={details.dependencies} events={events} busy={busy} refresh={()=>void refresh()} renderActions={taskActions} renderTasks={register}/> : <div className="pi-panel">Loading selected order…</div>}
  </div>;
  return <div ref={workspaceRef} className={`pi-root ${department ? "pi-department-page" : ""} ${tab === "workflow" && mapView ? "pi-full-workflow" : ""}`}>
    <div className="pi-toolbar"><div className="pi-tabs">{(["overview", "workflow", "tasks", "history"] as const).filter(item => !department || item !== "overview").map((item) => <button key={item} className={tab === item ? "active" : ""} onClick={() => {setHighlight(""); setTab(item);}}>{label(item)}</button>)}{department && <button type="button" onClick={() => void refresh()} disabled={busy}>↻ Refresh</button>}</div></div>
    {error && <div className="pi-alert pi-error" role="alert">{error}<button onClick={() => setError("")}>×</button></div>}
    {message && <div className="pi-alert pi-success" role="status">{message}<button onClick={() => setMessage("")}>×</button></div>}
    {loading ? <div className="pi-panel">Loading production data…</div> : department && !selectedId ? <div className="pi-panel pi-empty">Select a production order in Production Overview first.</div> : <>
      {!department && tab === "overview" && <div className="pi-overview-summary">
    <div className="wg-premium-hero">
      <div className="wg-premium-copy"><span className="wg-premium-kicker"><i/> WORKGUARD 360 / OPERATIONS</span><h2>Production Control Tower</h2><p>Monitor orders, coordinate workflows and review production work.</p></div>
      <svg className="wg-factory" viewBox="0 0 320 120" fill="none" aria-hidden="true"><g stroke="#74b8ff" strokeWidth="1.5" strokeLinejoin="round"><path d="M12 99H308M38 99V54L90 27V54L142 27V54L194 27V99M194 99V39H255V99M214 39V13H232V39M54 99V72H83V99M101 72H130V88H101ZM147 72H176V88H147ZM211 56H239V73H211Z" fill="#24518a" fillOpacity=".35"/><path d="M20 110H300M270 99V70H294V99M270 70L282 58L294 70"/><path d="M5 20H65M265 22H310" strokeDasharray="4 6"/></g><g fill="#6ee7d0"><circle cx="90" cy="27" r="3"/><circle cx="142" cy="27" r="3"/><circle cx="194" cy="27" r="3"/></g></svg>
      <div className="wg-premium-actions">{admin && !department && <button className="pi-button pi-primary" onClick={() => {setCatalogError("");setError("");setAdding(false);if(!designs.length)setActiveDesign(0);setShowCreate(true);}}><span aria-hidden="true">＋</span> New production order</button>}</div>
    </div>
    <div className="wg-premium-kpis">
      <button type="button" className="wg-kpi wg-kpi-progress" disabled={!selectedId} onClick={()=>{setHighlight("");setTab("workflow");}}><div className="wg-kpi-copy"><span>Selected order progress</span><strong>{progress}%</strong><small>{done} of {ordered.length} operations</small></div><svg className="wg-kpi-ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="none" stroke="currentColor" opacity=".18" strokeWidth="5"/><circle className="wg-ring-value" cx="32" cy="32" r="26" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" pathLength="100" strokeDasharray={`${progress} 100`} transform="rotate(-90 32 32)"/><path d="m24 32 5 5 11-11" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/></svg></button>
      {([{name:"Ready to start",value:counts.ready,caption:"Available operations",status:"ready",tone:"ready",symbol:"▷"},{name:"In progress",value:counts.active,caption:"Operations underway",status:"in_progress",tone:"active",symbol:"↗"},{name:"Awaiting approval",value:counts.approval,caption:"Pending Admin review",status:"awaiting_approval",tone:"approval",symbol:"◷"}]).map(k=><button type="button" key={k.status} className={`wg-kpi wg-kpi-${k.tone}`} disabled={!selectedId} onClick={()=>{setHighlight("");setTaskQuery("");setDepartmentFilter("all");setFilter(k.status);setTab("tasks");}}><div className="wg-kpi-copy"><span>{k.name}</span><strong>{k.value}</strong><small>{k.caption}</small></div><span className="wg-kpi-symbol" aria-hidden="true">{k.symbol}</span><span className="wg-kpi-arrow" aria-hidden="true">↗</span></button>)}
    </div>
      </div>}
      {tab === "overview" && <section className="pi-panel pi-order-register">
        <div className="pi-panel-head"><div><span className="pi-eyebrow">PRODUCTION REGISTER</span><h3>Production orders</h3></div><span className="pi-muted">{visibleOrders.length} of {orders.length} orders</span></div>
        <div className="pi-register-tools"><label className="pi-register-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Search production orders" placeholder="Search NLP, OT, PO, customer, product or owner…" value={orderQuery} onChange={e => setOrderQuery(e.target.value)}/>{orderQuery && <button type="button" aria-label="Clear search" onClick={() => setOrderQuery("")}>×</button>}</label>
        <div className="pi-register-filters" role="group" aria-label="Order status">{["all", "active", "completed"].map(status => <button type="button" key={status} aria-pressed={orderStatus === status} className={orderStatus === status ? "active" : ""} onClick={() => setOrderStatus(status)}>{status === "all" ? "All orders" : label(status)} <span>{status === "all" ? orders.length : orders.filter(o => o.status === status).length}</span></button>)}</div></div>
        <div className="pi-register-scroll" tabIndex={0} aria-label="Production order list"><div className="pi-register-columns"><span>Order / Product / Customer</span><span>Progress</span><span>Delivery / Priority</span><span>Status</span><span>Actions</span></div>
        <div className="pi-order-list">{visibleOrders.map(o => <article className={`wg-register-item ${selectedId === o.id ? "is-selected" : ""}`} key={o.id}><div className="wg-register-main"><button type="button" aria-pressed={selectedId === o.id} className={`pi-order-card pi-register-row ${selectedId === o.id ? "selected" : ""}`} onClick={() => { setHighlight(""); if(o.id !== selectedId) { setDetails(null); setEvents([]); } rememberOrder(o.id); }}><div className="pi-register-identity"><span className="wg-selection-mark" aria-hidden="true"><CheckCircle2 size={19}/></span><small>{o.nlp_number ? `NLP ${o.nlp_number} · ` : ""}{o.order_number}</small><strong>{o.product_name}</strong><span>{o.customer_name}</span><small>Created: {createdText(o.created_at)}</small><small>{[o.print_method,o.owner_name,o.current_stage,o.current_action].filter(Boolean).join(" · ") || "Register details not set"}</small></div><div className="pi-progress-wrap"><strong>{percentage(o)}%</strong><div className="pi-progress"><span style={{width: `${percentage(o)}%`}}/></div><small>{o.completed_tasks || 0}/{o.total_tasks || 0} operations</small></div><div className="pi-register-delivery"><strong>{dateText(o.delivery_date)}</strong><small>{label(o.priority || "normal")} priority</small></div><span className={`pi-status pi-${o.status}`}>{label(o.status)}</span></button><div className="wg-register-actions"><button type="button" className="wg-row-details" title={expandedOrders.includes(o.id)?"Hide register details":"View register details"} aria-label={expandedOrders.includes(o.id)?"Hide register details":"View register details"} aria-expanded={expandedOrders.includes(o.id)} aria-controls={`register-${o.id}`} onClick={()=>setExpandedOrders(previous=>previous.includes(o.id)?previous.filter(id=>id!==o.id):[...previous,o.id])}><ChevronDown size={17} aria-hidden="true" className={expandedOrders.includes(o.id)?"wg-chevron expanded":"wg-chevron"}/></button>{admin&&<><button type="button" className="wg-row-edit" title="Edit order register" aria-label="Edit order register" disabled={busy||!["draft","active","on_hold"].includes(o.status)} onClick={()=>openRegisterEdit(o)}><Pencil size={15} aria-hidden="true"/><span>Edit</span></button><button type="button" className="wg-row-delete" title="Delete order" aria-label="Delete order" disabled={busy} onClick={()=>{setError("");setConfirmation("");setDeleting(o);}}><Trash2 size={17} aria-hidden="true"/></button></>}</div></div>{expandedOrders.includes(o.id)&&<div id={`register-${o.id}`} className="pi-selected-register wg-inline-register"><h4>NLP register</h4><div className="pi-form-grid">{[["NLP number",o.nlp_number],["Created date & time",createdText(o.created_at)],["Customer OT",o.customer_ot_number],["Customer PO",o.customer_po_number],["Print method",o.print_method],["Source",o.order_source],["Owner",o.owner_name],["Current stage",o.current_stage],["Current action",o.current_action]].map(([name,value])=><div key={name}><small>{name}</small><div><strong>{value||"Not set"}</strong></div></div>)}</div></div>}</article>)}</div></div>
        {!visibleOrders.length && <div className="pi-empty">{orders.length ? "No orders match your search or status filter." : "No production orders available for your account."}</div>}
      </section>}
      {tab === "workflow" && <section className="pi-panel pi-tower"><div className="pi-panel-head"><div><span className="pi-eyebrow">INTERACTIVE OPERATIONS</span><h3>{department ? "Department workflow" : details?.order.product_name || "Select an order"}</h3><p>{done} of {ordered.length} operations finished · Drag, pan or zoom to explore</p></div><div className="pi-view-switch"><button className={mapView?"active":""} onClick={()=>setMapView(true)}>Workflow</button><button className={!mapView?"active":""} onClick={()=>setMapView(false)}>List</button></div></div>{details&&<>{mapView?(!department?<RadialProduction key={selectedId} tasks={details.tasks} dependencies={details.dependencies} render={operationContent}/>:<ReactFlowProvider key={`${selectedId}-${department||"all"}`}><WorkflowCanvas items={ordered} all={details.tasks} dependencies={details.dependencies} render={operationContent}/></ReactFlowProvider>):register(ordered)}</>}</section>}
      {tab === "tasks" && <section className="pi-panel pi-task-workspace">
        <div className="pi-panel-head"><div><span className="pi-eyebrow">TASK WORKSPACE</span><h3>{admin ? `Order operations${details?.order.id === selectedId ? ` — ${details.order.product_name}` : ""}` : "My department tasks"}</h3></div><span className="pi-muted">{visibleTasks.length} of {tasks.length} operations</span></div>
        <div className="pi-task-tools">
          <label className="pi-task-search"><span>Search jobs</span><div><Search size={16}/><input type="search" placeholder="Operation, department or employee…" value={taskQuery} onChange={e=>setTaskQuery(e.target.value)}/></div></label>
          <label>Department<select className="pi-filter" value={departmentFilter} onChange={e=>setDepartmentFilter(e.target.value)}><option value="all">All departments</option>{taskDepartments.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
          <label>Status<select className="pi-filter" value={filter} onChange={e=>setFilter(e.target.value)}>{["all", "ready", "in_progress", "awaiting_approval", "needs_correction", "blocked", "completed", "skipped"].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
          <label>Sort by<select className="pi-filter" value={taskSort} onChange={e=>setTaskSort(e.target.value)}>{["operation","department","employee","status"].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
          <label>Group by<select className="pi-filter" value={taskGroup} onChange={e=>setTaskGroup(e.target.value)}>{["none","department","status","employee"].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
          <button type="button" className="pi-button pi-outline" onClick={()=>{setTaskQuery("");setDepartmentFilter("all");setFilter("all");setTaskSort("operation");setTaskGroup("none");}}>Reset</button>
        </div>
        {!visibleTasks.length || taskGroup === "none" ? register(visibleTasks) : Array.from(groupedTasks.entries()).sort(([a],[b])=>a.localeCompare(b)).map(([name,items])=><section className="pi-task-group" key={name}><h4>{name} <small>{items.length} operations</small></h4>{register(items)}</section>)}
      </section>}
      {tab === "history" && <div className="pi-panel"><div className="pi-panel-head"><div><span className="pi-eyebrow">AUDIT TRAIL</span><h3>Production activity</h3></div></div>{events.filter(e => !department || ordered.some(t => t.id === e.task_id)).length ? <div className="pi-history">{events.filter(e => !department || ordered.some(t => t.id === e.task_id)).map((event) => <div key={event.id}><span className="pi-history-dot" /><div><strong>{label(event.action)}</strong><p>{event.previous_status ? `${label(event.previous_status)} → ` : ""}{event.new_status ? label(event.new_status) : "Event recorded"}</p></div><time>{new Date(event.created_at).toLocaleString()}</time></div>)}</div> : <div className="pi-empty">No activity recorded for this order.</div>}</div>}
    </>}
    {deleting&&admin&&createPortal(<div className="wg-delete-overlay"><div className="wg-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="wg-delete-title" onKeyDown={e=>{if(e.key==="Escape"&&!busy)setDeleting(null);if(e.key==="Tab"){const controls=Array.from(e.currentTarget.querySelectorAll<HTMLElement>("input:not(:disabled), button:not(:disabled)"));const first=controls[0],last=controls[controls.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}}><div className="wg-delete-icon"><Trash2 size={26}/></div><h3 id="wg-delete-title">Delete production order?</h3><p><strong>{deleting.product_name}</strong> · {deleting.customer_name}</p><p>This permanently removes the order and its associated designs, tasks, notifications and history. This cannot be undone.</p><label>Type <strong>{deleting.order_number}</strong> to confirm<input autoFocus value={confirmation} disabled={busy} onChange={e=>setConfirmation(e.target.value)}/></label>{error&&<p role="alert">{error}</p>}<div className="wg-delete-footer"><button className="wg-delete-cancel" disabled={busy} onClick={()=>setDeleting(null)}>Cancel</button><button className="wg-delete-confirm" disabled={busy||confirmation!==deleting.order_number} onClick={()=>void removeOrder()}>{busy?"Deleting…":"Permanently delete"}</button></div></div></div>,document.body)}
    {editingRegister && admin && <div className="pi-modal-backdrop"><div className="pi-modal" role="dialog" aria-modal="true" aria-label="Edit NLP register"><div className="pi-panel-head"><h3>Edit register · {editingRegister.order_number}</h3><button type="button" className="pi-close" disabled={busy} onClick={()=>setEditingRegister(null)}>×</button></div><form onSubmit={saveRegister}>{ownerError&&<p role="alert">{ownerError}</p>}{error&&<p role="alert">{error}</p>}<RegisterInputs fields={editFields} change={(key,value)=>setEditFields(old=>({...old,[key]:value}))} employees={registerEmployees} disabled={busy}/><div className="pi-modal-actions"><button type="button" className="pi-button pi-outline" disabled={busy} onClick={()=>setEditingRegister(null)}>Cancel</button><button type="submit" className="pi-button pi-primary" disabled={busy}>{busy?"Saving…":"Save register"}</button></div></form></div></div>}
    {showCreate && admin && <div className="pi-modal-backdrop" onClick={() => {if(!busy)setShowCreate(false);}}><div className="pi-modal wg-smart-order" role="dialog" aria-modal="true" aria-label="New production order" onClick={(e) => e.stopPropagation()}><div className="pi-panel-head"><h3>New production order</h3><button className="pi-close" disabled={busy} onClick={() => setShowCreate(false)}>×</button></div><form onSubmit={(e) => void createOrder(e)} onKeyDown={e=>{if(e.key!=="Enter"||e.nativeEvent.isComposing||!(e.target instanceof HTMLInputElement)||!["text","number","date"].includes(e.target.type))return;e.preventDefault();const fields=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input:not([type=checkbox]):not([disabled]):not([readonly]),select:not([disabled])')).filter(el=>el.getClientRects().length>0);fields[fields.indexOf(e.target)+1]?.focus();}}><div className="wg-order-top"><section className="wg-order-info"><h4>01 · Order information</h4><label>Customer name<input required value={customer} onChange={e=>setCustomer(e.target.value)}/></label><label>Product name<input required value={product} onChange={e=>setProduct(e.target.value)}/></label>{([{key:"nlp_number",label:"NLP number"},{key:"customer_ot_number",label:"Customer OT number"},{key:"customer_po_number",label:"Customer PO number"}] as const).map(f=><label key={f.key}>{f.label}<input maxLength={f.key==="nlp_number"?80:100} value={registerFields[f.key]} onChange={e=>setRegisterFields(old=>({...old,[f.key]:e.target.value}))}/></label>)}<label>Order source<select value={registerFields.order_source} onChange={e=>setRegisterFields(old=>({...old,order_source:e.target.value}))}><option value="">Select source</option>{["WhatsApp","Email","Phone Call","Direct Visit"].map(v=><option key={v}>{v}</option>)}</select></label><label>Priority<select value={priority} onChange={e=>setPriority(e.target.value)}><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label></section><section className="wg-order-quantity"><h4>02 · Quantity & delivery</h4><label>Total quantity<input type="number" min="1" step="1" value={totalInput} placeholder="0" onChange={e=>setTotalInput(e.target.value)}/></label><div className="wg-variant-groups">{methods.map(m=>{const lines=designs.map((d,i)=>({d,i})).filter(x=>x.d.method===m);return <div className={`wg-variant-group ${!lines.length&&allocationFull?"wg-allocation-locked":""}`} key={m}><div className="wg-variant-head"><span className={`wg-method-heading ${designs[activeDesign]?.method===m?"is-current":""}`}>{m}</span>{lines.length<=1&&<><button type="button" className="wg-inline-icon" title="Duplicate product line" aria-label="Duplicate product line" disabled={busy||!lines[0]||Number(lines[0].d.quantity)<=0||allocationFull||designs.length>=100} onClick={()=>{if(lines[0])copyDirectLine(lines[0].i);}}><Copy size={14}/></button>{lines[0]&&<button type="button" className="wg-inline-icon" title="Edit or remove product line" aria-label="Edit or remove product line" disabled={busy} onClick={()=>openLine(m,lines[0].i)}><Pencil size={14}/></button>}</>}<button type="button" className="wg-add-variant" aria-label={`Add ${m} product line`} disabled={busy||designs.length>=100||allocationFull} title={allocationFull?"Total quantity fully allocated":"Add product line"} onClick={()=>openLine(m)}><Plus size={19}/></button></div><div className="wg-fixed-lines">{lines.length<=1?<div className="wg-direct-line"><label>Quantity<input type="number" min="0" step="1" max={quantity>0?Math.max(0,remaining+Number(lines[0]?.d.quantity||0)):undefined} value={lines[0]?.d.quantity||""} placeholder="—" disabled={busy||(!lines.length&&allocationFull)} onFocus={()=>{if(lines.length)setActiveDesign(lines[0].i);}} onChange={e=>enterMethod(m,{quantity:e.target.value})}/></label><label>Delivery date<IndianDateInput
  type="date" value={lines[0]?.d.delivery||""} disabled={busy||!lines.length} onFocus={()=>{if(lines.length)setActiveDesign(lines[0].i);}} onChange={e=>enterMethod(m,{delivery:e.target.value})}/></label>{lines.length>0&&<button type="button" className="wg-direct-edit" onClick={()=>openLine(m,lines[0].i)}>Details / Remove</button>}</div>:lines.map(({d,i})=><button key={lineLabel(d,i)} type="button" className={`wg-saved-line ${activeDesign===i?"is-active":""}`} onClick={()=>openLine(m,i)}><strong>{lineLabel(d,i)}</strong><span>{Number(d.quantity).toLocaleString("en-IN")} pcs</span><Pencil size={13}/><small>{d.name||product||"Main product"} · {d.delivery||"No date"}</small></button>)}</div><small className="wg-method-total">{allocation[m].toLocaleString("en-IN")} pcs</small></div>})}</div><div className="wg-allocation-status" role="status"><span>Allocated: {allocated.toLocaleString("en-IN")}</span><span style={{color:remaining<0?"#b91c1c":undefined}}>Remaining: {remaining.toLocaleString("en-IN")}</span></div></section></div><section className="wg-order-workflow"><div className="pi-catalog-head"><h4>03 · {(designs[activeDesign]&&lineLabel(designs[activeDesign],activeDesign)) || "Enter quantity to begin"} — Workflow operations <small>{designs[activeDesign]?.codes.length || 0} / {template.length} selected</small></h4><div className="wg-workflow-controls"><div className="wg-workflow-tabs">{designs.map((d,i)=><button key={i} type="button" aria-pressed={activeDesign===i} disabled={busy} className={activeDesign===i?"wg-method-active":""} onClick={()=>setActiveDesign(i)}>{lineLabel(d,i)}</button>)}</div><div className="wg-workflow-actions"><button type="button" disabled={busy||!designs[activeDesign]} onClick={()=>updateDesign(activeDesign,{codes:template.map(s=>s.step_code)})}><Check size={14}/> Select all</button><button type="button" disabled={busy||!designs[activeDesign]} onClick={()=>updateDesign(activeDesign,{codes:[]})}><Eraser size={14}/> Clear all</button><button type="button" disabled={busy} onClick={()=>setAdding(v=>!v)}><Plus size={14}/> Add</button></div></div></div>{catalogError&&<p role="alert" className="pi-warning">{catalogError}</p>}{error&&<p role="alert" className="pi-warning">{error}</p>}{adding&&<div className="pi-catalog-add"><input aria-label="Operation name" placeholder="Operation name" maxLength={200} value={newName} onChange={e=>setNewName(e.target.value)}/><select aria-label="Department" value={newDepartment} onChange={e=>setNewDepartment(e.target.value)}><option value="">Select department</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select><select aria-label="Prerequisite" value={newParent} onChange={e=>setNewParent(e.target.value)}><option value="">No prerequisite (ready immediately)</option>{template.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select><button type="button" disabled={busy||!newName.trim()||!newDepartment} onClick={()=>void addOperation()}>Save operation</button></div>}<div className="pi-step-list pi-catalog-list">{template.map(s=><div className="pi-catalog-item" key={s.id}><label><input type="checkbox" checked={Boolean(designs[activeDesign]?.codes.includes(s.step_code))} disabled={busy||!designs[activeDesign]} onChange={e=>{const codes=designs[activeDesign]?.codes||[];updateDesign(activeDesign,{codes:e.target.checked?[...codes,s.step_code]:codes.filter(x=>x!==s.step_code)});}}/><span title={s.name}>{s.name}</span></label><button type="button" disabled={busy} aria-label={`Delete ${s.name}`} title={`Remove ${s.name}`} onClick={()=>void deleteOperation(s)}>×</button></div>)}</div>{!templateActive && <p className="pi-warning">Workflow template is inactive. The backend will reject new orders until it is activated.</p>}</section><div className="pi-modal-actions"><strong className="wg-order-summary">{Number(quantity||0).toLocaleString()} {unit} · {orderRows.length} product line(s) · {orderRows.reduce((n,d)=>n+d.codes.length,0)} operations</strong><button type="button" className="pi-button pi-outline" disabled={busy} onClick={() => setShowCreate(false)}>Cancel</button><button type="submit" className="pi-button pi-primary" disabled={busy || !customer.trim() || !product.trim() || !quantityValid || !templateActive || orderRows.some(d=>!d.codes.length)||!orderRows.length}>{busy ? "Creating…" : <>Create order <ArrowRight size={16}/></>}</button></div></form></div></div>}
    {showCreate&&lineDraft&&createPortal(<div className="wg-line-overlay" onClick={closeLine} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();closeLine();}}}><div className="wg-line-dialog" role="dialog" aria-modal="true" aria-labelledby="wg-line-title" onClick={e=>e.stopPropagation()}><header><div><h3 id="wg-line-title">{lineDraft.row.lineId||lineLabel(lineDraft.row,lineDraft.index)}</h3><small>{lineDraft.index<0?"New product line":"Edit product line"}</small></div><button type="button" aria-label="Close" onClick={closeLine}><X size={18}/></button></header><form onSubmit={e=>{e.preventDefault();saveLine();}}><div className="wg-line-body"><label>Product / variant name<input maxLength={250} placeholder="Optional for single product" value={lineDraft.row.name} onChange={e=>setLineDraft({...lineDraft,row:{...lineDraft.row,name:e.target.value}})}/></label><div className="wg-line-fields"><label>Quantity (pieces)<input autoFocus required type="number" min="1" step="1" value={lineDraft.row.quantity} onChange={e=>{setLineError("");setLineDraft({...lineDraft,row:{...lineDraft.row,quantity:e.target.value}});}}/></label><label>Delivery date<IndianDateInput
  type="date" value={lineDraft.row.delivery} onChange={e=>setLineDraft({...lineDraft,row:{...lineDraft.row,delivery:e.target.value}})}/></label></div><div className="wg-line-available"><small>Available quantity for this line</small><strong>{totalInput===""?"Not specified":(remaining+(lineDraft.index>=0?Number(designs[lineDraft.index].quantity):0)).toLocaleString("en-IN")+" pcs"}</strong></div>{lineError&&<p role="alert">{lineError}</p>}{confirmLineDelete&&<p role="alert">Remove this product line and its quantity?</p>}</div><footer>{lineDraft.index>=0&&<><button type="button" className="wg-line-danger" onClick={()=>confirmLineDelete?removeLine():setConfirmLineDelete(true)}>{confirmLineDelete?"Confirm delete":"Delete"}</button><button type="button" disabled={designs.length>=100||allocationFull} onClick={()=>openLine(lineDraft.row.method,-1,lineDraft.row)}>Duplicate</button></>}<span className="wg-line-spacer"/><button type="button" onClick={closeLine}>Cancel</button><button className="wg-line-save" type="submit">Save</button></footer></form></div></div>,document.body)}

  </div>;
}