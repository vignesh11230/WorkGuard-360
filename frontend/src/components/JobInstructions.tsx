import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { authHeaders } from "../utils/auth";
import "./JobInstructions.css";

type Scope = "artwork" | "sample" | "production";
type Instruction = {
  id: string; source_job_id: string; job_label: string; recipient_name: string;
  sender_name: string; priority: "normal" | "important"; message: string;
  attachment_name: string | null; created_at: string; notified_at: string | null;
  read_at: string | null; acknowledged_at: string | null; completed_at: string | null;
};
type Data = {job:{label:string;recipientName:string;canSend:boolean};items:Instruction[]};
const date = (v:string|null) => v ? new Date(v).toLocaleString("en-IN") : "";
const status = (i:Instruction) => i.completed_at ? "Completed" : i.acknowledged_at ? "Acknowledged" : i.read_at ? "Read" : i.notified_at ? "Sent" : "Saved · notification not delivered";
async function request<T>(url:string, init:RequestInit={}) {
  const r=await fetch(url,{...init,headers:authHeaders()});
  const data=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(data.message||"Unable to load job instructions.");
  return data as T;
}

export default function JobInstructions({scope,jobId,admin,eager=false,disabled=false,onChanged}
  :{scope:Scope;jobId:string;admin:boolean;eager?:boolean;disabled?:boolean;onChanged?:()=>void}) {
  const base="/api/job-instructions/"+scope+"/"+encodeURIComponent(String(jobId));
  const [open,setOpen]=useState(false),[data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(false);
  const [expanded,setExpanded]=useState<string|null>(null),[message,setMessage]=useState("");
  const [priority,setPriority]=useState<"normal"|"important">("normal"),[file,setFile]=useState<File|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const trigger=useRef<HTMLButtonElement>(null),dialog=useRef<HTMLDivElement>(null),fileInput=useRef<HTMLInputElement>(null);
  const lock=useRef(false),seq=useRef(0);
  const load=useCallback(async(showLoading=false)=>{
    const id=++seq.current;
    if(showLoading)setLoading(true);
    try{const result=await request<Data>(base);if(id===seq.current){setData(result);setError("");}}
    catch(e){if(id===seq.current&&showLoading){setError(e instanceof Error?e.message:"Unable to load instructions.");setData(null);}}
    finally{if(id===seq.current)setLoading(false);}
  },[base]);
  useEffect(()=>{setData(null);setExpanded(null);setMessage("");setFile(null);setNotice("");setError("");setOpen(false);return()=>{seq.current++;};},[base]);
  useEffect(()=>{
    if(!open&&!eager)return;
    void load(open);
    const handle=window.setInterval(()=>{if(!lock.current)void load(false);},15000);
    return()=>{window.clearInterval(handle);seq.current++;};
  },[open,eager,load]);
  useEffect(()=>{
    if(!open)return;
    dialog.current?.focus();
    function escape(e:KeyboardEvent){if(e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();if(!lock.current)setOpen(false);}}
    window.addEventListener("keydown",escape,true);
    return()=>{window.removeEventListener("keydown",escape,true);trigger.current?.focus();};
  },[open]);
  const unread=data?.items.filter(i=>!i.read_at).length??0;
  const update=async(i:Instruction,action:"read"|"acknowledge"|"complete")=>{
    if(lock.current)return;
    lock.current=true;seq.current++;setLoading(false);setBusy(true);setError("");setNotice("");
    try{
      const updated=await request<Instruction>(base+"/"+i.id+"/"+action,{method:"POST"});
      setData(previous=>previous?{...previous,items:previous.items.map(x=>x.id===updated.id?updated:x)}:previous);
      if(action!=="read")setNotice(action==="acknowledge"?"Instruction acknowledged.":"Instruction marked completed.");
    }catch(e){setError(e instanceof Error?e.message:"Unable to update instruction.");}
    finally{lock.current=false;setBusy(false);}
  };
  const expand=(i:Instruction)=>{
    const next=expanded===i.id?null:i.id;
    setExpanded(next);
    if(next&&!admin&&!i.read_at)void update(i,"read");
  };
  const send=async()=>{
    if(lock.current||!message.trim()||!data?.job.canSend)return;
    lock.current=true;seq.current++;setLoading(false);setBusy(true);setError("");setNotice("");
    try{
      const form=new FormData();form.append("message",message.trim());form.append("priority",priority);
      if(file)form.append("attachment",file);
      const result=await request<{id:string;notified:boolean}>(base,{method:"POST",body:form});
      setMessage("");setPriority("normal");setFile(null);if(fileInput.current)fileInput.current.value="";
      await load(false);setExpanded(result.id);
      setNotice(result.notified?"Instruction sent to the assigned employee.":"Instruction saved, but no active employee login was available for notification.");
      // The existing list reader will recognize updated_at when refreshed.
      onChanged?.();
    }catch(e){setError(e instanceof Error?e.message:"Unable to send instruction.");}
    finally{lock.current=false;setBusy(false);}
  };
  const download=async(i:Instruction)=>{
    try {
      const r=await fetch(base+"/"+i.id+"/attachment",{headers:authHeaders()});
      if(!r.ok)throw Error("Unable to download reference.");
      const url=URL.createObjectURL(await r.blob());
      const link=document.createElement("a");link.href=url;link.download=i.attachment_name||"reference";document.body.appendChild(link);link.click();link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){setError(e instanceof Error?e.message:"Unable to download reference.");}
  };
  return <>
    <button type="button" ref={trigger} className={"wgji-trigger"+(!admin&&unread?" wgji-unread":"")} disabled={disabled} onClick={()=>{setError("");setNotice("");setOpen(true);}}>
      {admin?"Job instructions / Send":"Job instructions"}{!admin&&unread>0&&<span className="wgji-count">{unread} new</span>}
    </button>
    {open&&createPortal(
      <div className="wgji-backdrop" onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget&&!busy)setOpen(false);}} onMouseDown={e=>e.stopPropagation()}>
        <div className="wgji-dialog" role="dialog" aria-modal="true" aria-label="Job instructions" tabIndex={-1} ref={dialog}
          onKeyDown={e=>{
            if(e.key==="Tab"){const nodes=Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href]"));const first=nodes[0],last=nodes[nodes.length-1];
              if(e.shiftKey&&document.activeElement===first&&last){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last&&first){e.preventDefault();first.focus();}}
          }}>
          <header className="wgji-header"><div><h2>Job instructions</h2><p>{data?.job.label||"Loading job…"}</p>{data?.job.recipientName&&<p>Assigned to: <strong>{data.job.recipientName}</strong></p>}</div><button type="button" className="wgji-close" aria-label="Close job instructions" disabled={busy} onClick={()=>setOpen(false)}>×</button></header>
          <div className="wgji-body">
            {error&&<p role="alert" className="wgji-error">{error}</p>}
            {notice&&<p role="status" className="wgji-notice">{notice}</p>}
            {loading&&!data&&<p>Loading instructions…</p>}
            {admin&&data?.job.canSend&&<section className="wgji-compose">
              <h3>Send instruction</h3>
              <label className="wgji-label">Instruction type<select value={priority} disabled={busy} onChange={e=>setPriority(e.target.value as "normal"|"important")}><option value="normal">General instruction</option><option value="important">Important alteration — acknowledgement required</option></select></label>
              <label className="wgji-label">Instruction details<textarea rows={4} maxLength={4000} value={message} disabled={busy} onChange={e=>setMessage(e.target.value)} placeholder="Example: Change hang tag size from 50 × 80 mm to 60 × 90 mm." /></label>
              <label className="wgji-label">Reference attachment (optional, maximum 5 MB)<input type="file" ref={fileInput} disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f&&f.size>5*1024*1024){setFile(null);e.target.value="";setError("Attachment exceeds 5 MB.");}else{setFile(f||null);setError("");}}}/></label>
              <p className="wgji-hint">Sending an instruction does not change an approved artwork, sample revision or workflow status. Use the existing correction process when required.</p>
              <button className="wgji-primary" type="button" disabled={busy||!message.trim()} onClick={()=>void send()}>Send to assigned employee</button>
            </section>}
            {admin&&data&&!data.job.canSend&&<p className="wgji-hint">This job is closed or has no eligible assigned employee. Instruction history is available below.</p>}
            <div className="wgji-history-head"><h3>Instruction history {data?`(${data.items.length})`:""}</h3><button type="button" disabled={busy||loading} onClick={()=>void load(true)}>Refresh</button></div>
            {data&&!data.items.length&&<p className="wgji-hint">No instructions recorded for this job.</p>}
            {data?.items.map(i=><article className={"wgji-item"+(!admin&&!i.read_at?" wgji-item-unread":"")} key={i.id}>
              <button className="wgji-item-head" type="button" disabled={busy} aria-expanded={expanded===i.id} onClick={()=>expand(i)}>
                <div><span className="wgji-item-title">{i.priority==="important"?"Important alteration":"General instruction"}</span><span className="wgji-preview">{i.message.split("\n")[0]}</span><small>{i.sender_name} · {date(i.created_at)}</small></div>
                <span className={"wgji-status"+(i.completed_at?" wgji-done":i.acknowledged_at?" wgji-ack":"")}>{status(i)}</span>
              </button>
              {expanded===i.id&&<div className="wgji-item-body">
                <p className="wgji-message">{i.message}</p>
                <dl className="wgji-timestamps"><div><dt>Recipient</dt><dd>{i.recipient_name}</dd></div><div><dt>Read</dt><dd>{date(i.read_at)||"Not yet"}</dd></div><div><dt>Acknowledged</dt><dd>{date(i.acknowledged_at)||"Not yet"}</dd></div><div><dt>Completed</dt><dd>{date(i.completed_at)||"Not yet"}</dd></div></dl>
                {i.attachment_name&&<button type="button" onClick={()=>void download(i)}>Download reference: {i.attachment_name}</button>}
                {!admin&&!i.completed_at&&<div className="wgji-actions">
                  {!i.acknowledged_at&&<button type="button" className="wgji-primary" disabled={busy} onClick={()=>void update(i,"acknowledge")}>Acknowledge instruction</button>}
                  <button type="button" disabled={busy||(i.priority==="important"&&!i.acknowledged_at)} onClick={()=>void update(i,"complete")}>Mark alteration completed</button>
                </div>}
              </div>}
            </article>)}
          </div>
        </div>
      </div>,document.body)}
  </>;
}
