import { useEffect, useMemo, useState } from "react";
import type { MouseEvent, KeyboardEvent } from "react";
import { authHeaders, getSavedUser } from "./auth";
import "./readUnread.css";

type Entry = { key: string; revision: string; changedAt: string | null; legacy: boolean | null };
type State = "read" | "unread" | "unknown";
export type ReadRowProps = { "data-wg-read-state": State; tabIndex: number; onClick:(e:MouseEvent<HTMLElement>)=>void; onKeyDown:(e:KeyboardEvent<HTMLElement>)=>void };
type Row = object;
const record = (r: Row) => r as Record<string, unknown>;

// Stable JSON, independent of object-property order. Only actual record data
// is hashed; no credentials or business content are sent to the receipt API.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object")
    return "{" + Object.entries(value).filter(([k,v]) => v !== undefined && k !== "wg_read_legacy")
      .sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([k,v]) => JSON.stringify(k) + ":" + canonical(v)).join(",") + "}";
  return JSON.stringify(value) ?? "null";
}
function fingerprint(value: unknown): string {
  const s = canonical(value);
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ s.charCodeAt(i), 0x85ebca6b);
  }
  return (a >>> 0).toString(16).padStart(8,"0") + (b >>> 0).toString(16).padStart(8,"0");
}
const timeNames = new Set(["read_changed_at","created_at","updated_at","applied_at","reviewed_at","submitted_at","completed_at","filed_at","instructions_updated_at","assigned_at","started_at","approved_at","modified_at","last_event_at","last_action_at","last_updated_at"]);
function changedAt(value: unknown): string | null {
  let max = -Infinity;
  function walk(x: unknown) {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!x || typeof x !== "object") return;
    for (const [k,v] of Object.entries(x)) {
      if (timeNames.has(k) && typeof v === "string") {
        const t = Date.parse(v);
        if (Number.isFinite(t)) max = Math.max(max,t);
      } else if (v && typeof v === "object") walk(v);
    }
  }
  walk(value);
  return Number.isFinite(max) ? new Date(max).toISOString() : null;
}
export function fields(row: Row, names: string[]) {
  const r = record(row);
  return names.map(name => r[name] ?? null);
}
// The task endpoints both return t.* but join different display columns.
// Use the same actual task fields on every screen.
export function taskRevision(t: Row) {
  return fields(t, ["id","step_code","step_name","status","assigned_employee_id","department_id",
    "description","admin_instructions","instructions_updated_at","completion_note","requires_approval",
    "approver_user_id","assignment_mode","updated_at","last_event_id","last_event_at"]);
}
export function orderRevision(o: Row) {
  return fields(o, ["id","order_number","nlp_number","customer_name","product_name","quantity","priority",
    "status","delivery_date","order_date","print_method","customer_ot_number","customer_po_number",
    "order_source","owner_employee_id","current_stage","current_action","total_tasks","completed_tasks",
    "designs","updated_at","read_changed_at"]);
}
export function productRevision(o: Row) {
  return fields(o, ["id","design_number","design_name","quantity","print_method","delivery_date","total_tasks","completed_tasks","wg_read_version","read_changed_at"]);
}
export function eventRevision(e: Row) {
  return fields(e, ["id","action","created_at"]);
}
const identity = (r: Row) => String(record(r).id ?? "");
const token = (e: Pick<Entry,"key"|"revision">) => JSON.stringify([e.key,e.revision]);
async function api(path: string, scope: string, entries: Entry[], signal?: AbortSignal) {
  const res = await fetch("/api/read-receipts/" + path, {
    method: "POST", headers: authHeaders({"Content-Type":"application/json"}),
    body: JSON.stringify({scope,entries}), signal
  });
  if (!res.ok) throw Error("Read status unavailable");
  return await res.json();
}
// One shared in-memory cache per authenticated account and index. Receipts
// persist in PostgreSQL; the cache only synchronizes mounted views promptly.
type Cache = { read: Set<string>; known: Set<string>; pending: Set<string>; listeners: Set<() => void> };
const caches = new Map<string,Cache>();
function getCache(key: string): Cache {
  let c = caches.get(key);
  if (!c) { c = {read:new Set(),known:new Set(),pending:new Set(),listeners:new Set()}; caches.set(key,c); }
  return c;
}
const notify = (c: Cache) => c.listeners.forEach(f => f());

export function useReadIndex<T extends Row>(scope: string, rows: readonly T[],
  id: (row:T) => string = identity, revision: (row:T) => unknown = row => row) {
  const account = getSavedUser<{id?:string;username?:string}>()?.id ?? getSavedUser<{username?:string}>()?.username ?? "";
  const cache = getCache(account + ":" + scope);
  const [, redraw] = useState(0);
  const entry = (row:T): Entry => ({key:String(id(row)), revision:fingerprint(revision(row)), changedAt:changedAt(row), legacy:typeof record(row).wg_read_legacy === "boolean" ? record(row).wg_read_legacy as boolean : null});
  const entries = Array.from(new Map(rows.map(row => {const e=entry(row); return [token(e),e];})).values())
    .filter(e => e.key && e.key.length <= 180).sort((a,b) => token(a).localeCompare(token(b)));
  const signature = JSON.stringify(entries);
  const stable = useMemo(() => JSON.parse(signature) as Entry[], [signature]);
  useEffect(() => {
    const listener = () => redraw(n => n + 1);
    cache.listeners.add(listener);
    return () => { cache.listeners.delete(listener); };
  }, [cache]);
  useEffect(() => {
    if (!account || !stable.length) return;
    const controller = new AbortController();
    let running = false;
    const refresh = async () => {
      if (running || controller.signal.aborted) return;
      running = true;
      try {
        for (let i=0;i<stable.length;i+=600) {
          const batch=stable.slice(i,i+600);
          const data=await api("status", scope, batch, controller.signal);
          if (controller.signal.aborted) return;
          batch.forEach(e=>cache.known.add(token(e)));
          (data.read ?? []).forEach((e:Entry)=>cache.read.add(token(e)));
          notify(cache);
        }
      } catch { /* existing screens work normally even if receipt API is offline */ }
      finally { running=false; }
    };
    void refresh();
    const timer=window.setInterval(refresh,30000);
    window.addEventListener("focus",refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus",refresh); };
  }, [account,scope,stable,cache]);

  function state(row:T):State {
    const k=token(entry(row));
    return cache.read.has(k)||cache.pending.has(k) ? "read" : cache.known.has(k) ? "unread" : "unknown";
  }
  function markRead(row:T) {
    const e=entry(row), k=token(e);
    if (!account||!e.key||cache.read.has(k)||cache.pending.has(k)) return;
    cache.pending.add(k); notify(cache);
    void api("mark",scope,[e]).then(()=>{ cache.read.add(k);cache.known.add(k); })
      .catch(()=>{ /* keep unread on failure so the user can retry */ })
      .finally(()=>{cache.pending.delete(k);notify(cache);});
  }
  function groupState(group:readonly T[]):State {
    const states=group.map(state);
    return states.includes("unread")?"unread":states.includes("unknown")?"unknown":"read";
  }
  function attrs(row:T) { return {"data-wg-read-state":state(row)} as const; }
  function groupAttrs(group:readonly T[]) { return {"data-wg-read-state":groupState(group)} as const; }
  // For records that do not already open a workspace: select/click the row,
  // or use Enter/Space. Do not intercept form, delete, or other nested actions.
  function passive(row:T):ReadRowProps {
    const interactive = (target:EventTarget|null, root:HTMLElement) =>
      target instanceof Element && Boolean(target.closest("button,a,input,select,textarea,summary,[role=button]") &&
        target.closest("button,a,input,select,textarea,summary,[role=button]") !== root);
    return { ...attrs(row), tabIndex:0,
      onClick:(e:MouseEvent<HTMLElement>)=>{ if(!interactive(e.target,e.currentTarget))markRead(row); },
      onKeyDown:(e:KeyboardEvent<HTMLElement>)=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();markRead(row);}}
    };
  }
  return {state,attrs,groupAttrs,markRead,passive};
}
