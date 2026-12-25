import ActivityDecisionBadge from "./ActivityDecisionBadge";
import JobInstructions from "./JobInstructions";
import { useReadIndex } from "../utils/readUnread";
import {
  Download, Pencil, Trash2,
  X,
  Package,
  Printer,
  Layers,
  PackageCheck,
  CalendarDays,
  CircleCheck,
  FolderOpen,
  FileText,
  FileCheck,
  Image,
  History,
  ChevronRight
} from 'lucide-react';
import PreOrderUpload from './PreOrderUpload';
import { useEffect, useState } from 'react';
import { authHeaders } from '../utils/auth';
import './DigitalSampleStudio.css';

type User = {
  role: string;
  employeeId?: string | null;
};

type Employee = {
  id: string;
  first_name: string;
  last_name?: string;
};

type Sample = {
  id: string;
  product_id: string;
  product: string;
  customer: string;
  status: string;
  sample_revision: number;
  artwork_revision: number;
  requested_quantity: number;
  prepared_quantity: number;
  assigned_employee_id: string;
  quality_employee_id: string | null;
  sample_method: string;
  target_date: string;
  material_details: string;
  finishing_details: string;
  physical_location: string;
  master_sample_reference: string;
};

type SampleProcessRequirement = { id: string; label: string; detail?: string };
type SampleEvent = {
  id: string;
  action: string;
  note: string;
  actor: string;
  created_at: string;
  sample_revision?: number;
};
type Detail = {
  sample: Sample;
  checks: Record<string, boolean> | null;
  process_requirements?: SampleProcessRequirement[];
  process_confirmation?: { actor: string; created_at: string } | null;
  events: SampleEvent[];
  // Display-only timeline includes authorized decisions from earlier sample revisions.
  history_events?: SampleEvent[];
  files: {
    id: string;
    file_type: string;
    original_name: string;
  }[];
};

const root = '/api/pre-order';
const materials: Record<string, string[]> = {
  Board: ['Artboard', 'Kraftboard', 'Cyber XL', 'White Back', 'Grey Back'],
  Stickers: ['Normal stickers', 'Passion stickers', 'PVC stickers', 'Synthetic stickers'],
  Washcare: ['Satin', 'Taffeta', 'Cotton tape']
};
const sheetSizes = ['20" × 30"', '22" × 28"', '23" × 36"', '25" × 36"', '30" × 40"', '31.5" × 41.5"', '13" × 19"'];
const finishOptions: Record<string, string[]> = {
  Varnish: ['Matt', 'Gloss'], Lamination: ['Matt', 'Gloss'],
  'UV finish': [], Foil: ['Gold', 'Silver', 'Custom'], Emboss: []
};
const emptySpec = () => ({category: '', material: '', size: '', custom: '', gsm: '', finishes: {} as Record<string, boolean>, types: {} as Record<string, string>, foil: '', notes: '', dieMethod: '', washcareMethod: ''});

function readSpec(r: Sample) {
 const x=emptySpec();
 const [category='',material='',size='',gsm='']=(r.material_details||'').split(' · ');
 if(materials[category]?.includes(material)) {
 x.category=category; x.material=material;
 const sizes=category==='Washcare'?['1"','0.5"','0.75"']:sheetSizes;
 x.size=sizes.includes(size)?size:size?'Custom size':''; x.custom=x.size==='Custom size'?size:''; x.gsm=gsm.replace(/ GSM$/,'');
 }
 const notes:string[]=[];
 for(const part of (r.finishing_details||'').split('; ')) {
 if(!part||part==='None')continue;
 const [name,...rest]=part.split(' — '); const type=rest.join(' — ');
 if(name==='Die cutting' && ['Smart Cut Machine','Punching Machine'].includes(type)){x.dieMethod=type;continue;}
 if(name==='Washcare printing' && ['Block','Digital'].includes(type)){x.washcareMethod=type;continue;}
 if(!(name in finishOptions)){notes.push(part);continue;}
 x.finishes[name]=true;
 if(name==='Foil'&&type&&!finishOptions.Foil.includes(type)){x.types[name]='Custom';x.foil=type;}else{x.types[name]=type;}
 }
 x.notes=notes.join('; '); return x;
}




const label = (s: string) => s.replace(/_/g, ' ');
const displayStage = (s: string) => ['planning','quality_check'].includes(s) ? 'preparation' : s;

async function api<T>(
  p: string,
  body?: unknown,
  method?: string
): Promise<T> {
  const form = body instanceof FormData;

  const r = await fetch(root + p, {
    method: method || (body === undefined ? 'GET' : 'POST'),
    headers: authHeaders(
      form ? {} : { 'Content-Type': 'application/json' }
    ),
    ...(body === undefined
      ? {}
      : {
          body: form ? body : JSON.stringify(body)
        })
  });

  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw Error(e.message || `HTTP ${r.status}`);
  }

  return r.json();
}

export default function DigitalSampleStudio({
  user,
  products,
  employees,
  onChange, initialProductId, onInitialConsumed, onHandoverRequested, notificationSampleId, onNotificationConsumed
}: {
  user: User;
  products: {
    id: string;
    product: string;
    customer: string;
    stage: string;
    owner_id?: string;
    request_id?: string;
  }[];
  employees: Employee[];
  onChange: () => Promise<void>;
  initialProductId?: string;
  onInitialConsumed?: () => void;
  notificationSampleId?: string;
  onNotificationConsumed?: () => void;
  onHandoverRequested?: (id:string) => void;
}) {
  const [eligibleProducts,setEligibleProducts]=useState<typeof products>([]);
  const admin = user.role === 'admin';

  const [rows, R] = useState<Sample[]>([]);
  const reads=useReadIndex("samples",rows);
  const [selected, S] = useState('');
  const [groupKey, setGroupKey] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => { setHistoryOpen(false); }, [selected]);
  const [detail, D] = useState<Detail | null>(null);
  const [error, E] = useState('');
  const [busy, B] = useState(false);
  const [reload, Q] = useState(0);
  const [planning, P] = useState(false);
  const [editing, setEditing] = useState<Sample | null>(null);
  const [deleting, setDeleting] = useState<Sample | null>(null);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('recent');

  const [plan, F] = useState({
    product_id: '',
    sample_method: 'Digital printing',
    requested_quantity: '2',
    assigned_employee_id: '',
    quality_employee_id: '',
    target_date: ''
  });

  const [spec, setSpec] = useState(emptySpec);
  const [queued,setQueued]=useState<{plan:typeof plan;spec:typeof spec;material_details:string;finishing_details:string}[]>([]);
  const [anchor,setAnchor]=useState('');
  const [physicalName,setPhysicalName]=useState('');
  const [pageRef,setPageRef]=useState('');
  const [draftMeta,setDraftMeta]=useState<{name:string;page:string}[]>([]);
  const sizes = spec.category === 'Washcare' ? ['1"', '0.5"', '0.75"'] : sheetSizes;
  const materialSummary = [spec.category, spec.material, spec.size === 'Custom size' ? spec.custom.trim() : spec.size, spec.category === 'Board' && spec.gsm ? `${spec.gsm} GSM` : ''].filter(Boolean).join(' · ');
  const finishingSummary = Object.keys(finishOptions).filter(k => spec.finishes[k]).map(k => [k, spec.types[k] === 'Custom' ? spec.foil.trim() : spec.types[k]].filter(Boolean).join(' — ')).concat(plan.sample_method === 'Digital printing' && spec.dieMethod ? [`Die cutting — ${spec.dieMethod}`] : [], spec.category === 'Washcare' && spec.washcareMethod ? [`Washcare printing — ${spec.washcareMethod}`] : [], spec.notes.trim() ? [spec.notes.trim()] : []).join('; ');
  const [fields, G] = useState<Record<string, string>>({});
  const [processChecks,setProcessChecks]=useState<string[]>([]);
  // Never carry confirmations from a different sample or employee.
  // A same-sample photo refresh keeps only matching server-generated checklist IDs.
  useEffect(()=>{setProcessChecks([]);},[selected,user.employeeId,user.role]);
  const [customerDecision, setCustomerDecision] = useState<'approve' | 'correct' | 'artwork_correct' | ''>('');
  const [retained, T] = useState<boolean | null>(null);
  const [batchRetention,setBatchRetention]=useState<Record<string,boolean>>({});

  useEffect(() => {
    let live = true;

    api<Sample[]>('/samples')
      .then(x => {
        if (live) {
          R(x);
          if(notificationSampleId){const match=x.find(s=>String(s.id)===notificationSampleId);if(match){reads.markRead(match);S(match.id);}else E('This sample is no longer available to your account.');onNotificationConsumed?.();}else S(old => x.some(s => s.id === old) ? old : '');
        }
      })
      .catch(e => {
        if (live) E(String(e));
      });

    return () => {
      live = false;
    };
  }, [reload, user.employeeId, user.role]);

  useEffect(() => {
    let live = true;

    D(null);
    G({});
    T(null);
    setBatchRetention({});
    setCustomerDecision('');

    if (selected) {
      api<Detail>(`/samples/${selected}`)
        .then(x => {
          if (live) D(x);
        })
        .catch(e => {
          if (live) E(String(e));
        });
    }

    return () => {
      live = false;
    };
  }, [selected, reload]);

  useEffect(() => {
    if (!planning && !selected && !editing && !deleting && !groupKey) return;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [planning, selected, editing, deleting, groupKey]);

  const closePlan=()=>{P(false);setEditing(null);setQueued([]);setAnchor('');setPhysicalName('');setPageRef('');setDraftMeta([]);};

  useEffect(() => {
    function handleEscape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || busy) return;

      if (deleting) { setDeleting(null); } else if (planning) {
        closePlan();
      } else if (selected) {
        if (historyOpen) setHistoryOpen(false);
        else S('');
      } else if (groupKey) setGroupKey('');
    }

    window.addEventListener('keydown', handleEscape);

    return () => {
      window.removeEventListener('keydown', handleEscape);
    };
  }, [planning, selected, busy, editing, deleting, plan.product_id, initialProductId, onHandoverRequested, historyOpen, groupKey]);

  const run = async (
    fn: () => Promise<unknown>,
    refresh = true
  ) => {
    B(true);
    E('');

    try {
      await fn();

      if (refresh) {
        Q(x => x + 1);
        await onChange();
      }
    } catch (e) {
      E(String(e));
    } finally {
      B(false);
    }
  };

  const s = detail?.sample;
  const historyEvents = detail?.history_events ?? detail?.events ?? [];
  const processRequirementsAvailable=Array.isArray(detail?.process_requirements);
  const processRequirements=processRequirementsAvailable?(detail?.process_requirements??[]):[];
  const confirmedProcessCount=processRequirements.filter(step=>processChecks.includes(step.id)).length;
  const processChecklistReady=processRequirementsAvailable&&confirmedProcessCount===processRequirements.length;
  const filingSiblings = s?.status==='approved' ? rows.filter(r=>String(r.id)!==String(s.id)&&String(r.product_id)===String(s.product_id)&&r.artwork_revision===s.artwork_revision&&r.status==='approved'&&String(r.assigned_employee_id)===String(user.employeeId||'')) : [];
  const batchItems = filingSiblings.filter(r=>typeof batchRetention[r.id]==='boolean');
  const fileTogether=()=>{if(!s||retained===null||!batchItems.length||busy)return;void run(()=>api('/samples/batch-file',{items:[{id:String(s.id),retained,note:fields.note||''},...batchItems.map(r=>({id:String(r.id),retained:batchRetention[r.id],note:''}))]}));};

  const visible = rows
    .filter(
      r =>
        (filter === 'all' || displayStage(r.status) === filter) &&
        `${r.customer} ${r.product}`
          .toLowerCase()
          .includes(search.toLowerCase().trim())
    )
    .sort((a, b) =>
      sort === 'customer'
        ? a.customer.localeCompare(b.customer)
        : sort === 'oldest'
          ? Number(a.id) - Number(b.id)
          : Number(b.id) - Number(a.id)
    );

  const sampleGroupKey = (r: Sample) => JSON.stringify([String(r.product_id), String(r.artwork_revision)]);
  const grouped = new Map<string, Sample[]>();
  for (const r of visible) {
    const key = sampleGroupKey(r);
    grouped.set(key, [...(grouped.get(key) || []), r]);
  }
  const groupMembers = rows.filter(r => sampleGroupKey(r) === groupKey);

  const mine = (id: string) =>
    String(user.employeeId || '') === String(id);

  const latest = new Map<string, Sample>();

  for (const r of rows) {
    const old = latest.get(r.product_id);

    if (!old || old.sample_revision < r.sample_revision) {
      latest.set(r.product_id, r);
    }
  }

  useEffect(()=>{if(!planning)return;let live=true;api<typeof products>('/sample-eligible-products').then(x=>{if(live)setEligibleProducts(x)}).catch(e=>{if(live){setEligibleProducts([]);E(String(e));}});return()=>{live=false;};},[planning,reload]);
  const eligible = eligibleProducts;
  useEffect(()=>{if(initialProductId){P(true);setEditing(null);setQueued([]);setAnchor('');setPhysicalName('');setPageRef('');setDraftMeta([]);setSpec(emptySpec());}},[initialProductId]);
  useEffect(()=>{if(!initialProductId)return;const p=eligibleProducts.find(x=>String(x.id)===String(initialProductId));if(p){F(old=>({...old,product_id:String(p.id),assigned_employee_id:p.owner_id||'',quality_employee_id:''}));onInitialConsumed?.();}},[initialProductId,eligibleProducts]);

  const field = (
    k: string,
    title: string,
    type = 'text'
  ) => (
    <label data-field={k}>
      {title}
      <input
        type={type}
        value={fields[k] ?? (k === 'prepared_quantity' && s?.status === 'quality_check' ? String(s.prepared_quantity) : '')}
        onChange={e =>
          G(old => ({
            ...old,
            [k]: e.target.value
          }))
        }
      />
    </label>
  );

  const act = (action: string) => {
    if (!s) return;
    if (action==='deliver'&&!processChecklistReady) {
      E(processRequirementsAvailable?'Confirm every selected process before recording client delivery.':'Process checklist unavailable. Reopen this sample after updating the backend.');
      return;
    }

    void run(() =>
      api(`/samples/${s.id}/action`, {
        ...fields,
        action,
        status: s.status,
        prepared_quantity: Number(fields.prepared_quantity ?? (s.status === 'quality_check' ? s.prepared_quantity : '')),
        delivered_quantity: Number(fields.delivered_quantity),
        ...(action==='deliver'
          ? {process_checks:processRequirements.filter(step=>processChecks.includes(step.id)).map(step=>step.id)}
          : {}),
        retained
      })
    );
  };

  const button = (a: string, title: string) => (
  <button
    type="button"
    className="po-primary"
    disabled={
      busy ||
      (
        s?.status !== 'quality_check' &&
        s?.status !== 'preparation' &&
        s?.status !== 'planning' &&
        !(s?.status === 'ready_for_delivery' && a === 'deliver') &&
        !(s?.status === 'customer_review' && a === 'approve') &&
        !(s?.status === 'approved' && a === 'file') &&
        !fields.note?.trim()
      ) ||
      (a === 'file' && retained === null) ||
      (a==='deliver'&&!processChecklistReady)
    }
    onClick={() => act(a)}
  >
    {title}
  </button>
);
  const processChecklist = () => (
    <fieldset className="ds-process-checklist">
      <legend><CircleCheck size={15}/> Pre-delivery process confirmation <span>*</span></legend>
      {!processRequirementsAvailable ? (
        <p className="ds-process-pending" role="status">Checklist unavailable. Update the backend and reopen this sample.</p>
      ) : (
        <>
          <div className="ds-process-progress-head">
            <span>Confirm only the operations selected in the sample plan.</span>
            <strong aria-live="polite">{confirmedProcessCount}/{processRequirements.length} confirmed</strong>
          </div>
          <div className="ds-process-progress" role="progressbar" aria-label="Process confirmation progress"
            aria-valuemin={0} aria-valuemax={processRequirements.length} aria-valuenow={confirmedProcessCount}>
            <span style={{width:`${confirmedProcessCount/processRequirements.length*100}%`}}/>
          </div>
          <div className="ds-process-items">
            {processRequirements.map(step=>(
              <label key={step.id} className={`ds-process-item ${processChecks.includes(step.id)?'is-confirmed':''}`}>
                <input type="checkbox" checked={processChecks.includes(step.id)} disabled={busy}
                  onChange={e=>{const checked=e.target.checked;setProcessChecks(old=>checked?[...old.filter(id=>id!==step.id),step.id]:old.filter(id=>id!==step.id));}}/>
                <span><strong>{step.label}</strong>{step.detail&&<small>{step.detail}</small>}</span>
              </label>
            ))}
          </div>
          <p className={processChecklistReady?'ds-process-ready':'ds-process-pending'} role="status">
            {processChecklistReady?'All required processes confirmed. Ready to record client delivery.':'Confirm every applicable process before client delivery.'}
          </p>
        </>
      )}
    </fieldset>
  );

  const upload = (type: string, title: string) =>
    s && (
      <PreOrderUpload
        key={s.id + type}
        title={title}
        accept=".png,.jpg,.jpeg,.pdf"
        limit={20}
        url={`${root}/samples/${s.id}/files`}
        fields={{ file_type: type }}
        disabled={busy}
        onDone={async () => {
          D(await api<Detail>(`/samples/${s.id}`));
        }}
      />
    );

  const download = async (
    f: Detail['files'][number]
  ) => {
    if (!s) return;

    await run(async () => {
      const r = await fetch(
        `${root}/samples/${s.id}/files/${f.id}`,
        { headers: authHeaders() }
      );

      if (!r.ok) {
        throw Error(`Download failed (${r.status})`);
      }

      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');

      a.href = url;
      a.download = f.original_name;
      a.click();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, false);
  };

  return (
    <section className="ds-studio po-sample-v2">

      {/* Page header */}

      <header>
        <div>
          <h3>Digital Sample Studio</h3>
          <small>
            Preparation · Delivery · Approval · Filing
          </small>
        </div>

        <div>
          {(admin || user.role === 'employee') && (
            <button
              type="button"
              className="po-primary"
              disabled={busy}
              onClick={() => {
                E('');
                S('');
                setEditing(null);setQueued([]);setAnchor('');setPhysicalName('');setPageRef('');setDraftMeta([]);
                F({product_id:'',sample_method:'Digital printing',requested_quantity:'2',assigned_employee_id:'',quality_employee_id:'',target_date:''});
                setSpec(emptySpec());
                P(true);
              }}
            >
              + New sample
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => Q(x => x + 1)}
          >
            Refresh
          </button>
        </div>
      </header>

      {error && !planning && !selected && (
        <p role="alert" className="po-error">
          {error}
        </p>
      )}

      {deleting && <div className="po-overlay ds-plan-overlay" onClick={()=>{if(!busy)setDeleting(null);}}>
        <div className="ds-plan-modal ds-confirm-modal" role="dialog" aria-modal="true" aria-label="Delete sample" onClick={e=>e.stopPropagation()}>
          <div className="ds-plan-header"><div><h3>Delete sample?</h3><small>{deleting.product} · {deleting.customer}</small></div><button type="button" disabled={busy} aria-label="Close" onClick={()=>setDeleting(null)}><X size={20}/></button></div>
          <div className="ds-confirm-body"><Trash2 size={24}/><p>Are you sure you want to delete this sample? Approved artwork and history will be retained.</p></div>
          {error && <p className="po-error" role="alert">{error}</p>}
          <div className="ds-confirm-footer"><button disabled={busy} onClick={()=>setDeleting(null)}>Cancel</button><button className="po-primary" disabled={busy} onClick={()=>void run(async()=>{await api(`/samples/${deleting.id}`,{status:deleting.status},'DELETE');setDeleting(null);})}>{busy?'Deleting…':'Confirm'}</button></div>
        </div>
      </div>}
      {/* New sample planning popup */}

      {planning && (
        <div
          className="po-overlay ds-plan-overlay ds-smart-overlay"
          onClick={() => {
            if (!busy) closePlan();
          }}
        >
          <div
            className="ds-plan-modal ds-smart-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ds-plan-title"
            onClick={e => e.stopPropagation()}
          >
            <div className="ds-plan-header">
              <div>
                <h3 id="ds-plan-title">{editing ? "Edit sample plan" : "New sample"}</h3>
                <small>{editing ? "Update sample plan; started samples require fresh approval" : "Create a sample preparation plan"}</small>
              </div>

              <button
                type="button"
                className="ds-plan-close"
                aria-label="Close"
                disabled={busy}
                onClick={closePlan}
              >
                <X size={19} />
              </button>
            </div>

            <form
              className="ds-form ds-plan-form ds-smart-form"
              onSubmit={e => {
                e.preventDefault();

                if (busy) return;
                if (!editing && (queued.length || pageRef.trim()) && !physicalName.trim()) { E('Enter the current physical product name.'); return; }
                if ((spec.size === 'Custom size' && !spec.custom.trim()) || (spec.finishes.Foil && spec.types.Foil === 'Custom' && !spec.foil.trim())) { E('Enter the custom specification.'); return; }

                void run(async () => {
                  if (!editing) {
                    const item={...plan,assignment_reason:'',material_details:materialSummary,finishing_details:finishingSummary||'None',requested_quantity:Number(plan.requested_quantity)};
                    if (queued.length || physicalName.trim() || pageRef.trim()) {
                      const items=[...queued.map((q,i)=>({...q.plan,assignment_reason:'',material_details:q.material_details,finishing_details:q.finishing_details,requested_quantity:Number(q.plan.requested_quantity),physical_product_name:draftMeta[i]?.name.trim()||'',artwork_page_reference:draftMeta[i]?.page||''})),{...item,physical_product_name:physicalName.trim(),artwork_page_reference:pageRef}];
                      if(items.some(x=>String(x.product_id)!==String(plan.product_id))) throw new Error('All sample products must belong to the same approved artwork. Remove the other drafts and try again.');
                      if(items.some(x=>!x.physical_product_name||!Number.isSafeInteger(x.requested_quantity)||x.requested_quantity<1||!x.material_details||!x.target_date)) throw new Error('Complete all product specifications before saving.');
                      await api('/physical-sample-batch',{product_id:plan.product_id,items});
                    } else await api('/sample-batch',{items:[item]});
                  } else { const result=await api<{instruction_notified?:boolean}>(
                    editing ? `/samples/${editing.id}` : `/${plan.product_id}/samples`,
                    {
                      ...plan,
                      assignment_reason: "",
                      material_details: materialSummary,
                      finishing_details: finishingSummary || "None",
                      requested_quantity: Number(
                        plan.requested_quantity
                      ), status: editing?.status || "planning"
                    }, editing ? "PATCH" : "POST"
                  );
                    if(result.instruction_notified===false)E("Plan saved. Instruction recorded, but the assigned employee has no active login for notification.");
                  }

                  closePlan();
                });
              }}
            >
              <div className="ds-smart-body">
              <div className="ds-smart-fields">
              <h4 className="ds-smart-heading ds-full">01 · Sample information</h4>
              {!editing && <div className="ds-full" style={{padding:12,border:'1px solid #cbd5e1',borderRadius:8}}>
                <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}><strong>Sample Products</strong><small>{queued.length+1} {queued.length?'products':'product'} · {queued.reduce((n,q)=>n+(Number(q.plan.requested_quantity)||0),0)+(Number(plan.requested_quantity)||0)} pcs</small></div>
                <div style={{display:'flex',gap:6,overflowX:'auto',padding:'4px 0',alignItems:'center'}}>{queued.map((q,i)=><div key={i} style={{display:'flex',flexShrink:0,border:'1px solid #cbd5e1',borderRadius:6,alignItems:'center'}}><button type="button" disabled={!physicalName.trim()} onClick={()=>{const current={plan:{...plan},spec,material_details:materialSummary,finishing_details:finishingSummary||'None'};setQueued(old=>old.map((x,j)=>j===i?current:x));setDraftMeta(old=>old.map((x,j)=>j===i?{name:physicalName.trim(),page:pageRef}:x));F(q.plan);setSpec(q.spec);setPhysicalName(draftMeta[i]?.name||'');setPageRef(draftMeta[i]?.page||'');}}>{draftMeta[i]?.name||'Product '+(i+1)} · {q.plan.requested_quantity} pcs</button><button type="button" aria-label={'Remove '+(draftMeta[i]?.name||'product')} onClick={()=>{setQueued(old=>old.filter((_,j)=>j!==i));setDraftMeta(old=>old.filter((_,j)=>j!==i));}}>×</button></div>)}<strong style={{flexShrink:0,padding:'8px 12px',background:'#e8efff',color:'#1d4ed8',borderRadius:6,border:'1px solid #2563eb'}}>{physicalName.trim()||'Product '+(queued.length+1)} · Editing</strong></div>
              </div>}


              {error && (
                <p
                  role="alert"
                  className="po-error ds-full"
                >
                  {error}
                </p>
              )}

              <label className="ds-full">
                <span>
                  Approved product <em>*</em>
                </span>

                <select
                  required
                  autoFocus
                  disabled={!!editing||!!anchor}
                  value={plan.product_id}
                  onChange={e =>
                    F({
                      ...plan,
                      product_id: e.target.value,
                      assigned_employee_id: eligible.find(p=>String(p.id)===e.target.value)?.owner_id || "",
                      quality_employee_id: ""
                    })
                  }
                >
                  <option value="">
                    Select approved artwork
                  </option>

                  {(editing ? [{id:editing.product_id,customer:editing.customer,product:editing.product}] : eligible).map(p => (
                    <option key={p.id} value={p.id}>
                      {p.customer} · {p.product}
                    </option>
                  ))}
                </select>
              </label>

              {!editing && <><label><span>Product name (required for multiple products)</span><input maxLength={200} value={physicalName} onChange={e=>setPhysicalName(e.target.value)} placeholder="Hang Tag, Header Card…"/></label><label><span>Artwork page / reference</span><input maxLength={200} value={pageRef} onChange={e=>setPageRef(e.target.value)}/></label></>}
              <label>
                <span>
                  Sample method <em>*</em>
                </span>

                <select
                  required
                  value={plan.sample_method}
                  onChange={e =>
                    F({
                      ...plan,
                      sample_method: e.target.value
                    })
                  }
                >
                  {[
                    'Digital printing',
                    'Offset proof',
                    'Woven label sample',
                    'External sample'
                  ].map(m => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>

              <label>
                <span>
                  Quantity <em>*</em>
                </span>

                <input
                  required
                  type="number"
                  min="1"
                  max="1000000"
                  value={plan.requested_quantity}
                  onChange={e =>
                    F({
                      ...plan,
                      requested_quantity: e.target.value
                    })
                  }
                />
              </label>

              {plan.sample_method === 'Digital printing' && <label>
                <span>Die cutting method (optional)</span>
                <select value={spec.dieMethod} onChange={e => setSpec(old => ({...old, dieMethod:e.target.value}))}>
                  <option value="">Not required</option>
                  <option>Smart Cut Machine</option>
                  <option>Punching Machine</option>
                </select>
              </label>}
              <label className="ds-full">
                <span>Target date <em>*</em></span>
                <span className="ds-indian-date">
                  <span aria-hidden="true" className="ds-indian-date-display">
                    {plan.target_date ? plan.target_date.split('-').reverse().join('/') : 'DD/MM/YYYY'}
                    <CalendarDays size={17} />
                  </span>
                  <input required type="date" lang="en-IN"
                    aria-label="Target date"
                    value={plan.target_date}
                    onClick={e => { try { e.currentTarget.showPicker?.(); } catch { /* native picker fallback */ } }}
                    onChange={e => F(old => ({ ...old, target_date: e.target.value }))}
                  />
                </span>
              </label>

              <fieldset className="ds-spec-panel ds-full">
                <legend>02 · Material specifications</legend>
                {editing && !readSpec(editing).category && <small>Previous material: {editing.material_details}. Select matching specifications before saving.</small>}
                <div className="ds-spec-grid">
                  <label>Material category <select required value={spec.category} onChange={e => setSpec(old => ({...old, category:e.target.value, material:'', size:'', custom:'', gsm:''}))}><option value="">Select category</option>{Object.keys(materials).map(k => <option key={k}>{k}</option>)}</select></label>
                  <label>Material type <select required disabled={!spec.category} value={spec.material} onChange={e => setSpec(old => ({...old, material:e.target.value}))}><option value="">Select material</option>{(materials[spec.category] || []).map(k => <option key={k}>{k}</option>)}</select></label>
                  <label>{spec.category === 'Washcare' ? 'Tape width' : 'Sheet size'} <select required disabled={!spec.category} value={spec.size} onChange={e => setSpec(old => ({...old,size:e.target.value,custom:''}))}><option value="">Select size</option>{[...sizes,'Custom size'].map(k => <option key={k}>{k}</option>)}</select></label>
                  {spec.size === 'Custom size' && <label>Custom size (include unit)<input required maxLength={80} value={spec.custom} onChange={e => setSpec(old => ({...old,custom:e.target.value}))} placeholder='e.g. 12.5 × 18.5 inches'/></label>}
                  {spec.category === 'Washcare' && <label>Printing method<select value={spec.washcareMethod} onChange={e => setSpec(old => ({...old,washcareMethod:e.target.value}))}><option value="">Select printing method</option><option>Block</option><option>Digital</option></select></label>}
                  {spec.category === 'Board' && <label>Board GSM<input required type="number" min="1" max="2000" step="1" value={spec.gsm} onChange={e => setSpec(old => ({...old,gsm:e.target.value}))} placeholder="350"/></label>}
                </div>
              </fieldset>
              <fieldset className="ds-spec-panel ds-full">
                <legend>03 · Finishing details</legend>
                <div className="ds-finish-grid ds-exec-finish-grid">
                  {Object.keys(finishOptions).map(name => <button type="button" key={name} aria-pressed={!!spec.finishes[name]} className={`ds-exec-finish-choice ${spec.finishes[name] ? 'is-selected' : ''}`} onClick={() => setSpec(old => ({...old,finishes:{...old.finishes,[name]:!old.finishes[name]},types:{...old.types,[name]:''},...(name==='Foil'?{foil:''}:{})}))}><span>{name}</span><span aria-hidden="true">{spec.finishes[name] ? '✓' : '+'}</span></button>)}
                </div>
                {Object.entries(finishOptions).filter(([name,types]) => spec.finishes[name] && types.length > 0).map(([name,types]) => <div className="ds-exec-finish-config" key={name}>
                  <strong>{name} type</strong><div className="ds-exec-finish-types" role="group" aria-label={`${name} type`}>
                    {types.map(t => <label key={t} className={spec.types[name]===t?'is-selected':''}><input type="radio" name={`finish-type-${name}`} required checked={spec.types[name]===t} onChange={() => setSpec(old => ({...old,types:{...old.types,[name]:t},...(name==='Foil'?{foil:''}:{})}))}/><span>{t}</span></label>)}
                  </div>
                  {name==='Foil' && spec.types[name]==='Custom' && <input aria-label="Custom foil colour" required maxLength={80} value={spec.foil} onChange={e => setSpec(old => ({...old,foil:e.target.value}))} placeholder="Enter foil colour"/>}
                </div>)}
                <label>Additional finishing instructions<textarea rows={2} maxLength={1000} value={spec.notes} onChange={e => setSpec(old => ({...old,notes:e.target.value}))} placeholder="Cutting, folding, scoring, etc."/></label>
              </fieldset>
              </div>
              <div role="region" className="ds-live-spec ds-smart-preview" aria-label="Live specification preview">
                <header className="ds-live-head"><span className="ds-live-icon"><Layers size={19}/></span><div><strong>Specification summary</strong><small>Material &amp; finishing configuration</small></div><span className="ds-live-status"><i/> Live</span></header>
                <div className="ds-live-material" key={materialSummary}>
                  <div className={`ds-live-visual ${spec.material === 'Kraftboard' ? 'is-kraft' : ''} ${spec.category === 'Washcare' ? 'is-tape' : ''}`} aria-hidden="true"><i/></div>
                  <div className="ds-live-material-info"><small>{spec.category || 'Material category'}</small><strong>{spec.material || 'Select material'}</strong><div className="ds-live-metrics"><div><b>{(spec.size === 'Custom size' ? spec.custom : spec.size) || '—'}</b><small>{spec.category === 'Washcare' ? 'Tape width' : 'Sheet size'}</small></div>{spec.category === 'Board' && <div><b>{spec.gsm || '—'} GSM</b><small>Board weight</small></div>}</div></div>
                </div>
                <div className="ds-live-finishes"><small>FINISHING PROCESSES · {Object.keys(finishOptions).filter(k => spec.finishes[k]).length}</small><div className="ds-live-chips">{Object.keys(finishOptions).filter(k => spec.finishes[k]).map(k => <div className="ds-smart-chip" key={k + (spec.types[k] || '') + (k === 'Foil' ? spec.foil : '')}><CircleCheck size={15}/><span><b>{k}</b>{finishOptions[k].length > 0 && <small>{(spec.types[k] === 'Custom' ? spec.foil : spec.types[k]) || 'Select type'}</small>}</span></div>)}{!Object.keys(finishOptions).some(k => spec.finishes[k]) && <span>No finishing selected</span>}</div>{spec.notes.trim() && <p className="ds-live-notes">{spec.notes}</p>}</div>
                {plan.sample_method === 'Digital printing' && spec.dieMethod && <div className="ds-smart-quantity"><small>Die cutting method</small><strong>{spec.dieMethod}</strong></div>}
                {spec.category === 'Washcare' && spec.washcareMethod && <div className="ds-smart-quantity"><small>Washcare printing method</small><strong>{spec.washcareMethod}</strong></div>}
                <div className="ds-smart-quantity"><small>Sample quantity</small><strong>{plan.requested_quantity || '—'} pcs</strong></div>
                <div className="ds-live-footer" aria-live="polite"><span><CircleCheck size={14}/> Live form preview</span><small>Changes saved when sample plan is submitted</small></div>
              </div>

              </div>
              <div className="ds-plan-footer ds-full">
                <small>
                  <em>*</em> Required fields
                </small>

                <div className="ds-plan-actions">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={closePlan}
                  >
                    Cancel
                  </button>

                  {!editing && [false,true].map(copy=><button key={String(copy)} type="button" disabled={busy||!plan.product_id||!physicalName.trim()||queued.length>=49} onClick={e=>{
                    if(!physicalName.trim()||!e.currentTarget.form?.reportValidity())return;
                    if ((spec.size === 'Custom size' && !spec.custom.trim()) || (spec.finishes.Foil && spec.types.Foil === 'Custom' && !spec.foil.trim())) { E('Enter the custom specification.'); return; }
                    setAnchor(plan.product_id);setQueued(old=>[...old,{plan:{...plan},spec,material_details:materialSummary,finishing_details:finishingSummary||'None'}]);setDraftMeta(old=>[...old,{name:physicalName.trim(),page:pageRef}]);setPhysicalName(copy?physicalName+' Copy':'');setPageRef('');if(!copy){F({...plan,requested_quantity:'2'});setSpec(emptySpec());}E('');
                  }}>{copy?'Copy product':'+ Add product'}</button>)}
                  {!editing && !queued.length && onHandoverRequested && eligible.some(p=>String(p.id)===String(plan.product_id) && (admin || String(p.owner_id)===String(user.employeeId))) && <button type="button" disabled={busy} onClick={()=>{const id=String(plan.product_id);closePlan();onHandoverRequested(id);}}>Handover</button>}
                  <button
                    type="submit"
                    className="po-primary"
                    disabled={busy||(!editing&&(queued.length>0||!!pageRef.trim())&&!physicalName.trim())}
                  >
                    {busy
                      ? 'Saving...'
                      : editing ? 'Save changes & notify' : 'Create sample plan'} 
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sample metrics */}

      <div className="sample-metrics">
        {[
          ['all', 'All samples'],
          ['preparation', 'Preparation'],
          ['ready_for_delivery', 'Delivery'],
          ['customer_review', 'Customer approval'],
          ['filed', 'Filed']
        ].map(([key, title]) => (
          <button
            key={key}
            data-stage={key} aria-pressed={filter === key} className={filter === key ? 'chosen' : ''}
            onClick={() => setFilter(key)}
          >
            <span className="po-metric-icon">{key === 'all' ? <Layers size={19}/> : key === 'planning' ? <CalendarDays size={19}/> : key === 'preparation' ? <Printer size={19}/> : key === 'quality_check' ? <FileCheck size={19}/> : key === 'filed' ? <CircleCheck size={19}/> : <PackageCheck size={19}/>}</span><small>{title}</small>

            <strong>
              {
                rows.filter(
                  r => key === 'all' || displayStage(r.status) === key
                ).length
              }
            </strong>
          </button>
        ))}
      </div>

      {/* Search and filters */}

      <div className="po-record-toolbar">
        <input
          aria-label="Search samples"
          placeholder="Search customer or product..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />

        <select
          aria-label="Sample stage"
          value={filter}
          onChange={e => setFilter(e.target.value)}
        >
          <option value="all">All stages</option>

          {Array.from(
            new Set([
              ...rows.map(r => displayStage(r.status)),
              filter
            ])
          )
            .filter(k => k !== 'all')
            .map(k => (
              <option key={k} value={k}>
                {label(k)}
              </option>
            ))}
        </select>

        <select
          aria-label="Sort samples"
          value={sort}
          onChange={e => setSort(e.target.value)}
        >
          <option value="recent">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="customer">Customer A–Z</option>
        </select>
      </div>

      {/* Sample records table */}

      <div className="po-record-table">
        <table>
          <thead>
            <tr>
              {[
                'Product Name',
                'Customer Name',
                'Artwork',
                'Sample',
                'Quantity',
                'Stage', 'File Count', 'Actions'
              ].map(h => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>

          <tbody>
            {Array.from(grouped.entries()).map(([key, matches]) => {
              const r = matches[0];
              const members = rows.filter(x => sampleGroupKey(x) === key);
              const combined = members.length > 1;
              const stages = Array.from(new Set(members.map(x => displayStage(x.status))));
              const revisions = Array.from(new Set(members.map(x => `S${x.sample_revision}`)));
              const open = () => { if (!busy) { E(''); if (combined) { S(''); setGroupKey(key); } else {reads.markRead(r);S(r.id);} } };
              return <tr key={key} {...reads.groupAttrs(members)} tabIndex={0} className={members.some(x=>x.id===selected) || groupKey===key ? 'chosen' : ''} onClick={open} onKeyDown={e=>{if(e.target===e.currentTarget && (e.key==='Enter'||e.key===' ')){e.preventDefault();open();}}}>
                <td><strong>{members.map(x=>x.product).join(' / ')}</strong></td>
                <td>{r.customer}</td><td>A{r.artwork_revision}</td><td>{revisions.join(' / ')}</td>
                <td>{members.reduce((n,x)=>n+Number(x.prepared_quantity||0),0)} / {members.reduce((n,x)=>n+Number(x.requested_quantity||0),0)}</td>
                <td>{stages.length===1 ? <span className="po-record-status" data-stage={stages[0]}>{label(stages[0])}</span> : <span>Mixed stages</span>}</td>
                <td>{members.length}</td>
                <td><div className="ds-row-actions" onClick={e => e.stopPropagation()}>
                  {combined ? members.some(r=>(admin || (String(r.assigned_employee_id)===String(user.employeeId||'')&&!['approved','filed'].includes(r.status)))) && <button type="button" title="Choose sample to delete" aria-label="Choose sample to delete" disabled={busy} onClick={()=>{E('');S('');setGroupKey(key);}}><Trash2 size={20}/></button> : (<>{(admin || (String(r.assigned_employee_id)===String(user.employeeId||'')&&!['approved','filed'].includes(r.status)))&&<button type="button" title="Remove sample" aria-label="Delete sample" disabled={busy} onClick={() => { E(''); S(''); setGroupKey(''); setDeleting(r); }}><Trash2 size={20}/></button>}</>)}
                </div></td>
              </tr>;
            })}
          </tbody>
        </table>

        {!visible.length && (
          <p className="po-record-empty">
            No samples found.
          </p>
        )}
      </div>

      {groupKey && !selected && !planning && !deleting && (
        <div className="po-overlay ds-plan-overlay" onClick={()=>{if(!busy)setGroupKey('');}}>
          <div className="ds-plan-modal" role="dialog" aria-modal="true" aria-label="Sample products" onClick={e=>e.stopPropagation()}>
            <div className="ds-plan-header"><div><h3>Sample products</h3><small>{groupMembers[0]?.customer} · Artwork A{groupMembers[0]?.artwork_revision}</small></div><button type="button" aria-label="Close" disabled={busy} onClick={()=>setGroupKey('')}><X size={20}/></button></div>
            <div style={{padding:16,display:'grid',gap:8,maxHeight:'65vh',overflowY:'auto'}}>
              {groupMembers.map(r=><div key={r.id} {...reads.attrs(r)} role="button" tabIndex={busy?-1:0} aria-label={`Open sample workspace for ${r.product}`} aria-disabled={busy} onClick={()=>{if(!busy){reads.markRead(r);E('');S(r.id);}}} onKeyDown={e=>{if(e.target===e.currentTarget&&!busy&&(e.key==='Enter'||e.key===' ')){e.preventDefault();reads.markRead(r);E('');S(r.id);}}} style={{display:'flex',alignItems:'center',gap:12,padding:12,border:'1px solid #dbe2ea',borderRadius:8,flexWrap:'wrap',cursor:busy?'default':'pointer'}}>
                <div style={{flex:1,minWidth:140}}><strong>{r.product}</strong><div style={{fontSize:12,color:'#64748b'}}>A{r.artwork_revision} / S{r.sample_revision} · {r.prepared_quantity} / {r.requested_quantity} pcs</div></div>
                <span className="po-record-status" data-stage={displayStage(r.status)}>{label(displayStage(r.status))}</span>
                <div className="ds-row-actions" onClick={e => e.stopPropagation()}>
                  {admin&&<button type="button" title="Edit sample plan" aria-label="Edit sample" disabled={busy} onClick={() => { E(''); S(''); setGroupKey(''); setEditing(r); setQueued([]);setAnchor('');setPhysicalName('');setPageRef('');setDraftMeta([]); F({product_id:r.product_id,sample_method:r.sample_method,requested_quantity:String(r.requested_quantity),assigned_employee_id:r.assigned_employee_id,quality_employee_id:r.quality_employee_id || '',target_date:String(r.target_date || '').slice(0,10)}); setSpec(readSpec(r)); P(true); }}><Pencil size={20}/></button>}
                  {(admin || (String(r.assigned_employee_id)===String(user.employeeId||'')&&!['approved','filed'].includes(r.status)))&&<button type="button" title="Remove sample" aria-label="Delete sample" disabled={busy} onClick={() => { E(''); S(''); setGroupKey(''); setDeleting(r); }}><Trash2 size={20}/></button>}
                </div>
              </div>)}
              {!groupMembers.length && <p>No samples available.</p>}
            </div>
            <div className="ds-confirm-footer"><button type="button" disabled={busy} onClick={()=>setGroupKey('')}>Close</button></div>
          </div>
        </div>
      )}

      {/* Sample workspace */}

      {selected && (
        <div
          className={`po-overlay ds-executive-overlay ${historyOpen ? 'ds-history-open' : ''}`}
          onClick={() => {
            if (!busy) S('');
          }}
        >
          <div
            className={`po-record-modal po-stage-drawer ds-executive ds-single-screen ds-workbench ${s?.status === 'ready_for_delivery' ? 'ds-delivery-workspace' : ''} ${s?.status === 'filed' ? 'ds-filed-workspace' : ''} ${s?.status === 'customer_review' ? 'ds-review-workspace' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label="Sample workspace"
            onClick={e => e.stopPropagation()}
          >
            <header>
              <h3>Sample workspace</h3>
              <div style={{display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto', flexShrink: 0}}>
              <JobInstructions key={"sample:"+selected} scope="sample" jobId={String(selected)} admin={admin} eager disabled={busy}/>
              {(() => { const r = rows.find(x=>x.id===selected); return <>{admin&&r&&<button type="button" title="Edit sample plan" aria-label="Edit sample" disabled={busy} onClick={() => { E(''); S(''); setGroupKey(''); setEditing(r); setQueued([]);setAnchor('');setPhysicalName('');setPageRef('');setDraftMeta([]); F({product_id:r.product_id,sample_method:r.sample_method,requested_quantity:String(r.requested_quantity),assigned_employee_id:r.assigned_employee_id,quality_employee_id:r.quality_employee_id || '',target_date:String(r.target_date || '').slice(0,10)}); setSpec(readSpec(r)); P(true); }}><Pencil size={20}/></button>}</>; })()}

              <button
                aria-label="Close workspace"
                disabled={busy}
                onClick={() => S('')}
              >
                <X size={19} />
              </button>
              </div>
            </header>

            <div className="ds-detail">

              {error && (
                <p role="alert" className="po-error">
                  {error}
                </p>
              )}

              {s && detail ? (
                <>
                  <div className="ds-workspace-heading">
                    <div className="ds-product-icon"><Package size={23}/></div>
                    <div className="ds-product-title">
                      <h3>{rows.find(r => r.id === s.id)?.product || s.product || 'Sample'}</h3>
                      <small>Sample S{s.sample_revision} · Artwork A{s.artwork_revision}</small>
                    </div>
                    <span className={`ds-stage-label ${s.status === 'filed' ? 'is-filed' : ''}`}>{label(displayStage(s.status))}</span>
                  </div>
                  <div className="po-sample-progress" aria-label="Sample workflow">
                    {([{label:'Preparation',keys:['planning','preparation','quality_check']},{label:'Delivery',keys:['ready_for_delivery']},{label:'Customer approval',keys:['customer_review']},{label:'Master filing',keys:['approved','filed']}]).map((step,index,steps)=>{
                      const current=steps.findIndex(x=>x.keys.includes(s.status));
                      const done=s.status==='filed'||(current>=0&&index<current);
                      return <div key={step.label} data-state={done?'done':index===current?'current':'pending'}><b>{done?'✓':index+1}</b><span>{step.label}</span></div>;
                    })}
                  </div>
                  <div className="ds-workspace-metrics">
                    <div className="ds-workbench-stat"><small>Responsible designer</small><strong>{employees.find(e=>String(e.id)===String(s.assigned_employee_id)) ? employees.filter(e=>String(e.id)===String(s.assigned_employee_id)).map(e=>[e.first_name,e.last_name].filter(Boolean).join(' '))[0] : 'Assigned designer'}</strong></div>
                    <div className="ds-workbench-stat"><Printer size={17}/><small>Printing method</small><strong>{s.sample_method || 'Not recorded'}</strong></div>
                    <div className="ds-workbench-stat"><Layers size={17}/><small>Requested</small><strong>{s.requested_quantity} pcs</strong></div>
                    <div className="ds-workbench-stat"><PackageCheck size={17}/><small>Prepared</small><strong>{s.prepared_quantity} pcs</strong></div>
                    <div className="ds-workbench-stat"><CalendarDays size={17}/><small>Target date</small><strong>{s.target_date ? new Date(s.target_date.slice(0,10)+'T00:00:00').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}) : 'Not set'}</strong></div>
                  </div>
                  <div className="ds-command-grid" data-preparation={['planning','preparation','ready_for_delivery'].includes(s.status) && mine(s.assigned_employee_id)}>
                  <div className="ds-single-action">
                  {['planning', 'preparation','quality_check'].includes(s.status) &&
                    mine(s.assigned_employee_id) && (
                      <section className="ds-command-prep">
                        <h4>Preparation</h4>
                        
                        <div className="ds-workbench-upload">{upload(
  'sample_photo',
  'Sample photo (optional)'
)}</div>

                        {field(
                          'prepared_quantity',
                          'Prepared quantity',
                          'number'
                        )}

                        {field(
                          'note',
                          'Preparation note (optional)'
                        )}
                      </section>
                    )}

                  {/* Delivery */}

                  {mine(s.assigned_employee_id) &&
                    s.status === 'ready_for_delivery' && (
                      <section className="ds-command-prep ds-command-delivery">
                        <h4>Client delivery</h4>
                        {(!processRequirementsAvailable||processRequirements.length>0)&&processChecklist()}
                        <div className="ds-workbench-upload">{upload(
                          'delivery_evidence',
                          'Delivery evidence (optional)'
                        )}</div>

                        {field(
                          'delivered_to',
                          'Delivered to'
                        )}

                        {field(
                          'delivery_date',
                          'Delivery date',
                          'date'
                        )}

                        {field(
                          'delivered_quantity',
                          'Delivered quantity',
                          'number'
                        )}

                        {field('note', 'Delivery note (optional)')}

                        
                      </section>
                    )}

                  <div className="ds-single-action-extra">
                  {/* Customer approval */}

                  {mine(s.assigned_employee_id) &&
                    s.status === 'customer_review' && (
                      <section className="ds-review-decision">
                        <h4>Customer decision</h4>
                        <p className="ds-review-hint">Select the response received from the customer.</p>
                        <div className="ds-review-options" role="group" aria-label="Customer decision">
                          {([{id:'approve',title:'Approved',hint:'Proceed to master filing'},{id:'correct',title:'Sample correction',hint:'Revise the sample'},{id:'artwork_correct',title:'Artwork correction',hint:'Revise the artwork'}] as const).map(option => (
                            <label key={option.id} className="ds-review-option" data-selected={customerDecision === option.id} data-decision={option.id}>
                              <input type="radio" name="ds-customer-decision" checked={customerDecision === option.id} onChange={() => setCustomerDecision(option.id)} disabled={busy}/>
                              <span><strong>{option.title}</strong><small>{option.hint}</small></span>
                            </label>
                          ))}
                        </div>
                        {field('note', customerDecision === 'approve' ? 'Approval note (optional)' : customerDecision ? 'Correction instructions' : 'Customer decision / correction note')}
                        <div className="ds-review-evidence">{upload('approval_evidence','Customer approval evidence (optional)')}</div>
                      </section>
                    )}

                  {/* Master filing */}

                  {String(s.assigned_employee_id) === String(user.employeeId || '') && s.status === 'approved' && (
                    <>
                     
<div
  className="ds-retain-group"
  role="group"
  aria-label="Physical sample retained?"
>
  <strong>
    Physical sample retained? <span>*</span>
  </strong>

  <div className="ds-retain-options">
    <label className={`ds-retain-option ${retained === true ? 'selected' : ''}`}>
      <input
        type="radio"
        name="sample-retained"
        checked={retained === true}
        onChange={() => T(true)}
      />
      <span>Yes</span>
    </label>

    <label className={`ds-retain-option ${retained === false ? 'selected' : ''}`}>
      <input
        type="radio"
        name="sample-retained"
        checked={retained === false}
        onChange={() => T(false)}
      />
      <span>No</span>
    </label>
  </div>
</div>


                      {field('note', 'Filing note (optional)')}
                      {filingSiblings.length>0 && <section style={{border:'1px solid #dbe2ea',borderRadius:8,padding:12,marginTop:10}}><strong>File together (optional)</strong><p>Choose retention for each additional approved product. Leave unselected to file this product alone.</p>{filingSiblings.map(r=><label key={r.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,marginTop:8}}><span>{r.product} · S{r.sample_revision}</span><select disabled={busy} value={typeof batchRetention[r.id]==='boolean'?String(batchRetention[r.id]):''} onChange={e=>{const v=e.target.value;setBatchRetention(old=>{const next={...old};if(v==='')delete next[r.id];else next[r.id]=v==='true';return next;});}}><option value="">Not selected</option><option value="true">Retained: Yes</option><option value="false">Retained: No</option></select></label>)}</section>}

                      
                    </>
                  )}

                  {s.status === 'filed' && (
                    <div className="ds-workspace-ready">
                      <CircleCheck size={22}/>
                      <div><strong>Ready for PO</strong><small>Location: {s.physical_location || 'Not recorded'} · Master reference: {s.master_sample_reference || 'Not recorded'}</small></div>
                    </div>
                  )}
                  </div>
                  </div>
                    {(() => {
                      const saved = readSpec(s);
                      const size = saved.size === 'Custom size' ? saved.custom : saved.size;
                      const finishes = (s.finishing_details || '').split('; ').filter(x => x.trim() && x !== 'None');
                      return <>
                        <section className="ds-command-specification">
                          <h4>Material specification</h4>
                          <div className="ds-single-material">
                            
                            <div className="ds-single-values">
                              {saved.category && <small>{saved.category}</small>}
                              <strong>{saved.material || s.material_details || 'Not recorded'}</strong>
                              {saved.gsm && <b>{saved.gsm} GSM</b>}
                              {size && <span>{size}</span>}
                            </div>
                          </div>
                          {saved.category && <details className="ds-command-raw"><summary>Full material specification</summary><p>{s.material_details}</p></details>}
                        <div className="ds-single-finishes">
                          <h4>Finishing requirements</h4>
                          {finishes.length ? finishes.map((part,index) => {
                            const [name,...rest] = part.split(' — ');
                            const type = rest.join(' — ');
                            return <div className="ds-command-finish ds-command-finish-static" key={index}>
                              <span className="ds-command-swatch" data-finish={name}><Layers size={18}/></span>
                              <div className="ds-command-finish-text"><strong>{name}</strong>{type && <small>{type}</small>}</div>
                            </div>;
                          }) : <p>{s.finishing_details || 'Not recorded'}</p>}
                          </div>
                          {detail.process_confirmation && !['planning','preparation','quality_check','ready_for_delivery'].includes(s.status) && (
                            <div className="ds-process-confirmation">
                              <CircleCheck size={16}/>
                              <span><strong>Process confirmation recorded</strong><small>{detail.process_confirmation.actor} · {new Date(detail.process_confirmation.created_at).toLocaleString('en-IN')}</small></span>
                            </div>
                          )}
                          <button type="button" className="ds-history-trigger" aria-expanded={historyOpen} aria-controls="ds-history-panel" onClick={() => setHistoryOpen(v => !v)}><History size={18}/><span>Activity history <small>{historyEvents.length} events</small></span><ChevronRight size={17}/></button>
                        </section>
                      </>;
                    })()}
                  </div>
                  {(<>
                  <div className="ds-document-heading">
                    <div><FolderOpen size={18}/><h4>Documents</h4></div>
                    <small>{detail.files.length} files</small>
                  </div>
                  <div className="ds-document-list">
                    {detail.files.map(f => (
                      <div className="ds-document-row" key={f.id}>
                        <div className="ds-document-icon">
                          {f.file_type === 'approval_evidence' ? <FileCheck size={20}/> : /\.(png|jpg|jpeg|webp)$/i.test(f.original_name) ? <Image size={20}/> : <FileText size={20}/>}
                        </div>
                        <div className="ds-document-info"><strong title={f.original_name}>{f.original_name}</strong><small>{label(f.file_type)}</small></div>
                        <button type="button" className="ds-download-button" disabled={busy} onClick={() => void download(f)} aria-label={`Download ${f.original_name}`} title="Download file"><Download size={18}/></button>
                      </div>
                    ))}
                    {!detail.files.length && <div className="ds-document-empty"><FolderOpen size={25}/><small>No documents uploaded</small></div>}
                  </div>
                  </>)}

                </>
              ) : (
                !error && <p>Loading sample details…</p>
              )}
            </div>
            {s && detail && ((['planning','preparation','quality_check'].includes(s.status) && mine(s.assigned_employee_id)) || (['ready_for_delivery','customer_review'].includes(s.status) && mine(s.assigned_employee_id)) || (s.status === 'approved' && String(s.assigned_employee_id) === String(user.employeeId || ''))) && (
              <footer className="ds-executive-footer">
                <div><small>NEXT ACTION</small><strong>{label(displayStage(s.status))}</strong></div>
                <div className="ds-executive-actions">
                  {['planning','preparation','quality_check'].includes(s.status) && button('submit','Complete preparation')}
                  {s.status === 'ready_for_delivery' && button('deliver','Record client delivery')}
                  {s.status === 'customer_review' && (customerDecision ? button(customerDecision, customerDecision === 'approve' ? 'Approve sample' : customerDecision === 'correct' ? 'Request sample correction' : 'Request artwork correction') : <button type="button" className="po-primary" disabled>Select customer decision</button>)}
                  {s.status === 'approved' && (batchItems.length ? <button type="button" className="po-primary" disabled={busy||retained===null} onClick={fileTogether}>File {batchItems.length+1} products together</button> : button('file','File master sample'))}
                </div>
              </footer>
            )}
          </div>
          {historyOpen && detail && (
            <aside id="ds-history-panel" className="ds-history-panel" aria-label="Activity history" onClick={e => e.stopPropagation()}>
              <header><div><h3>Activity history</h3><small>{historyEvents.length} events · Sample timeline</small></div><button type="button" aria-label="Close activity history" onClick={() => setHistoryOpen(false)}><X size={19}/></button></header>
                    <div className="ds-activity-content">
                      {historyEvents.map(e => (
                        <div className="ds-event" key={e.id}>
                          <b>{label(e.action)} · <span style={{display:'inline-block',whiteSpace:'nowrap'}}>S{e.sample_revision ?? detail.sample.sample_revision}<ActivityDecisionBadge scope="sample" action={e.action}/></span></b>
                          {e.note && <p>{e.note.replace(/\s*\[\[sample-process-v1:[a-f0-9]{64}\]\]/g,'')}</p>}
                          <small>{e.actor} · {new Date(e.created_at).toLocaleString('en-IN')}</small>
                        </div>
                      ))}
                      {!historyEvents.length && <small>No activity recorded.</small>}
                    </div>
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
