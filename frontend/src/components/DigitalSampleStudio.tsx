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
  ChevronDown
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
  quality_employee_id: string;
  sample_method: string;
  target_date: string;
  material_details: string;
  finishing_details: string;
  physical_location: string;
  master_sample_reference: string;
};

type Detail = {
  sample: Sample;
  checks: Record<string, boolean> | null;
  events: {
    id: string;
    action: string;
    note: string;
    actor: string;
    created_at: string;
  }[];
  files: {
    id: string;
    file_type: string;
    original_name: string;
  }[];
};

const root = '/api/pre-order';
const materials: Record<string, string[]> = {
  Board: ['Artboard', 'Kraftboard', 'Cyber XL'],
  Stickers: ['Normal stickers', 'Passion stickers', 'PVC stickers', 'Synthetic stickers'],
  Washcare: ['Satin', 'Taffeta', 'Cotton tape']
};
const sheetSizes = ['20" × 30"', '22" × 28"', '23" × 36"', '25" × 36"', '30" × 40"', '31.5" × 41.5"', '13" × 19"'];
const finishOptions: Record<string, string[]> = {
  Varnish: ['Matt', 'Gloss'], Lamination: ['Matt', 'Gloss'],
  'UV finish': [], Foil: ['Gold', 'Silver', 'Custom'], Emboss: []
};
const emptySpec = () => ({category: '', material: '', size: '', custom: '', gsm: '', finishes: {} as Record<string, boolean>, types: {} as Record<string, string>, foil: '', notes: ''});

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
 if(!(name in finishOptions)){notes.push(part);continue;}
 x.finishes[name]=true;
 if(name==='Foil'&&type&&!finishOptions.Foil.includes(type)){x.types[name]='Custom';x.foil=type;}else{x.types[name]=type;}
 }
 x.notes=notes.join('; '); return x;
}


const checks = [
  ['artwork_match', 'Matches approved artwork'],
  ['dimensions', 'Dimensions'],
  ['material_gsm', 'Material / GSM'],
  ['print_quality', 'Print quality'],
  ['finishing_quality', 'Finishing quality'],
  ['quantity_verified', 'Quantity verified']
];

const label = (s: string) => s.replace(/_/g, ' ');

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
  onChange
}: {
  user: User;
  products: {
    id: string;
    product: string;
    customer: string;
    stage: string;
  }[];
  employees: Employee[];
  onChange: () => Promise<void>;
}) {
  const [eligibleProducts,setEligibleProducts]=useState<typeof products>([]);
  const admin = user.role === 'admin';

  const [rows, R] = useState<Sample[]>([]);
  const [selected, S] = useState('');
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
  const sizes = spec.category === 'Washcare' ? ['1"', '0.5"', '0.75"'] : sheetSizes;
  const materialSummary = [spec.category, spec.material, spec.size === 'Custom size' ? spec.custom.trim() : spec.size, spec.category === 'Board' && spec.gsm ? `${spec.gsm} GSM` : ''].filter(Boolean).join(' · ');
  const finishingSummary = Object.keys(finishOptions).filter(k => spec.finishes[k]).map(k => [k, spec.types[k] === 'Custom' ? spec.foil.trim() : spec.types[k]].filter(Boolean).join(' — ')).concat(spec.notes.trim() ? [spec.notes.trim()] : []).join('; ');
  const [fields, G] = useState<Record<string, string>>({});
  const [verified, V] = useState<Record<string, boolean>>({});
  const [retained, T] = useState(false);

  useEffect(() => {
    let live = true;

    api<Sample[]>('/samples')
      .then(x => {
        if (live) {
          R(x);
          S(old => x.some(s => s.id === old) ? old : '');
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
    V({});
    T(false);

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
    if (!planning && !selected && !editing && !deleting) return;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [planning, selected, editing, deleting]);

  useEffect(() => {
    function handleEscape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || busy) return;

      if (deleting) { setDeleting(null); } else if (planning) { setEditing(null);
        P(false);
      } else if (selected) {
        S('');
      }
    }

    window.addEventListener('keydown', handleEscape);

    return () => {
      window.removeEventListener('keydown', handleEscape);
    };
  }, [planning, selected, busy, editing, deleting]);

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

  const visible = rows
    .filter(
      r =>
        (filter === 'all' || r.status === filter) &&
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

  const field = (
    k: string,
    title: string,
    type = 'text'
  ) => (
    <label>
      {title}
      <input
        type={type}
        value={fields[k] || ''}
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

    void run(() =>
      api(`/samples/${s.id}/action`, {
        ...fields,
        action,
        status: s.status,
        prepared_quantity: Number(fields.prepared_quantity),
        delivered_quantity: Number(fields.delivered_quantity),
        checks: verified,
        retained
      })
    );
  };

  const button = (a: string, title: string) => (
    <button
      type="button"
      className="po-primary"
      disabled={busy || !fields.note?.trim()}
      onClick={() => act(a)}
    >
      {title}
    </button>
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

  const employee = (
    k: 'assigned_employee_id' | 'quality_employee_id',
    title: string
  ) => (
    <label>
      <span>
        {title} <em>*</em>
      </span>

      <select
        required
        value={plan[k]}
        onChange={e =>
          F({
            ...plan,
            [k]: e.target.value
          })
        }
      >
        <option value="">Select employee</option>

        {employees
          .filter(
            x =>
              String(x.id) !==
              plan[
                k === 'assigned_employee_id'
                  ? 'quality_employee_id'
                  : 'assigned_employee_id'
              ]
          )
          .map(x => (
            <option key={x.id} value={x.id}>
              {x.first_name} {x.last_name}
            </option>
          ))}
      </select>
    </label>
  );

  return (
    <section className="ds-studio">

      {/* Page header */}

      <header>
        <div>
          <h3>Digital Sample Studio</h3>
          <small>
            Planning · Preparation · Quality · Delivery · Approval · Filing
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
                setEditing(null);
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
          className="po-overlay ds-plan-overlay"
          onClick={() => {
            if (!busy) P(false);
          }}
        >
          <div
            className="ds-plan-modal"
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
                onClick={() => P(false)}
              >
                <X size={19} />
              </button>
            </div>

            <form
              className="ds-form ds-plan-form"
              onSubmit={e => {
                e.preventDefault();

                if (busy) return;
                if ((spec.size === 'Custom size' && !spec.custom.trim()) || (spec.finishes.Foil && spec.types.Foil === 'Custom' && !spec.foil.trim())) { E('Enter the custom specification.'); return; }

                void run(async () => {
                  await api(
                    editing ? `/samples/${editing.id}` : `/${plan.product_id}/samples`,
                    {
                      ...plan,
                      material_details: materialSummary,
                      finishing_details: finishingSummary || "None",
                      requested_quantity: Number(
                        plan.requested_quantity
                      ), status: editing?.status || "planning"
                    }, editing ? "PATCH" : "POST"
                  );

                  P(false); setEditing(null);
                });
              }}
            >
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
                  disabled={!!editing}
                  value={plan.product_id}
                  onChange={e =>
                    F({
                      ...plan,
                      product_id: e.target.value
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

              {employee(
                'assigned_employee_id',
                'Preparation employee'
              )}

              {employee(
                'quality_employee_id',
                'Independent quality employee'
              )}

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
                <legend>Material specifications</legend>
                {editing && !readSpec(editing).category && <small>Previous material: {editing.material_details}. Select matching specifications before saving.</small>}
                <div className="ds-spec-grid">
                  <label>Material category <select required value={spec.category} onChange={e => setSpec(old => ({...old, category:e.target.value, material:'', size:'', custom:'', gsm:''}))}><option value="">Select category</option>{Object.keys(materials).map(k => <option key={k}>{k}</option>)}</select></label>
                  <label>Material type <select required disabled={!spec.category} value={spec.material} onChange={e => setSpec(old => ({...old, material:e.target.value}))}><option value="">Select material</option>{(materials[spec.category] || []).map(k => <option key={k}>{k}</option>)}</select></label>
                  <label>{spec.category === 'Washcare' ? 'Tape width' : 'Sheet size'} <select required disabled={!spec.category} value={spec.size} onChange={e => setSpec(old => ({...old,size:e.target.value,custom:''}))}><option value="">Select size</option>{[...sizes,'Custom size'].map(k => <option key={k}>{k}</option>)}</select></label>
                  {spec.size === 'Custom size' && <label>Custom size (include unit)<input required maxLength={80} value={spec.custom} onChange={e => setSpec(old => ({...old,custom:e.target.value}))} placeholder='e.g. 12.5 × 18.5 inches'/></label>}
                  {spec.category === 'Board' && <label>Board GSM<input required type="number" min="1" max="2000" step="1" value={spec.gsm} onChange={e => setSpec(old => ({...old,gsm:e.target.value}))} placeholder="350"/></label>}
                </div>
              </fieldset>
              <fieldset className="ds-spec-panel ds-full">
                <legend>Finishing details</legend>
                <div className="ds-finish-grid">
                  {Object.entries(finishOptions).map(([name,types]) => <div key={name} className={spec.finishes[name] ? 'ds-finish selected' : 'ds-finish'}>
                    <label className="ds-finish-toggle"><input type="checkbox" checked={!!spec.finishes[name]} onChange={e => setSpec(old => ({...old,finishes:{...old.finishes,[name]:e.target.checked},types:{...old.types,[name]:''},...(name==='Foil'?{foil:''}:{})}))}/>{name}</label>
                    {spec.finishes[name] && types.length > 0 && <select aria-label={`${name} type`} required value={spec.types[name] || ''} onChange={e => setSpec(old => ({...old,types:{...old.types,[name]:e.target.value},...(name==='Foil'?{foil:''}:{})}))}><option value="">Select type</option>{types.map(t => <option key={t}>{t}</option>)}</select>}
                    {name==='Foil' && spec.finishes[name] && spec.types[name]==='Custom' && <input aria-label="Custom foil colour" required maxLength={80} value={spec.foil} onChange={e => setSpec(old => ({...old,foil:e.target.value}))} placeholder="Enter foil colour"/>}
                  </div>)}
                </div>
                <label>Additional finishing instructions<textarea rows={2} maxLength={1000} value={spec.notes} onChange={e => setSpec(old => ({...old,notes:e.target.value}))} placeholder="Cutting, folding, scoring, etc."/></label>
              </fieldset>
              <div className="ds-spec-summary ds-full"><strong>Specification summary</strong><span>Material: {materialSummary || 'Not selected'}</span><span>Finishing: {finishingSummary || 'None selected'}</span></div>

              <div className="ds-plan-footer ds-full">
                <small>
                  <em>*</em> Required fields
                </small>

                <div className="ds-plan-actions">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => P(false)}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    className="po-primary"
                    disabled={busy}
                  >
                    {busy
                      ? 'Saving...'
                      : editing ? 'Save changes' : 'Create sample plan'}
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
          ['planning', 'Planning'],
          ['preparation', 'Preparation'],
          ['quality_check', 'Quality check'],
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
                  r => key === 'all' || r.status === key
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
              ...rows.map(r => r.status),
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
                'Product / Customer',
                'Artwork',
                'Sample',
                'Quantity',
                'Stage', 'Actions'
              ].map(h => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>

          <tbody>
            {visible.map(r => (
              <tr
                key={r.id}
                tabIndex={0}
                className={
                  selected === r.id ? 'chosen' : ''
                }
                onClick={() => {
                  if (!busy) {
                    E('');
                    S(r.id);
                  }
                }}
                onKeyDown={e => {
                  if (
                    e.target === e.currentTarget && !busy &&
                    (e.key === 'Enter' || e.key === ' ')
                  ) {
                    e.preventDefault();
                    E('');
                    S(r.id);
                  }
                }}
              >
                <td>
                  <strong>{r.product}</strong>
                  <small>{r.customer}</small>
                </td>

                <td>A{r.artwork_revision}</td>

                <td>S{r.sample_revision}</td>

                <td>
                  {r.prepared_quantity} / {r.requested_quantity}
                </td>

                <td>
                  <span className="po-record-status" data-stage={r.status}>
                    {label(r.status)}
                  </span>
                </td>
                {<td><div className="ds-row-actions" onClick={e => e.stopPropagation()}>
                  {admin&&<button type="button" title="Edit sample plan" aria-label="Edit sample" disabled={busy} onClick={() => { E(''); S(''); setEditing(r); F({product_id:r.product_id,sample_method:r.sample_method,requested_quantity:String(r.requested_quantity),assigned_employee_id:r.assigned_employee_id,quality_employee_id:r.quality_employee_id,target_date:String(r.target_date || '').slice(0,10)}); setSpec(readSpec(r)); P(true); }}><Pencil size={20}/></button>}
                  {(admin || (String(r.assigned_employee_id)===String(user.employeeId||'')&&!['approved','filed'].includes(r.status)))&&<button type="button" title="Remove sample" aria-label="Delete sample" disabled={busy} onClick={() => { E(''); S(''); setDeleting(r); }}><Trash2 size={20}/></button>}
                </div></td>}
              </tr>
            ))}
          </tbody>
        </table>

        {!visible.length && (
          <p className="po-record-empty">
            No samples found.
          </p>
        )}
      </div>

      {/* Sample workspace */}

      {selected && (
        <div
          className="po-overlay"
          onClick={() => {
            if (!busy) S('');
          }}
        >
          <div
            className="po-record-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Sample workspace"
            onClick={e => e.stopPropagation()}
          >
            <header>
              <h3>Sample workspace</h3>

              <button
                aria-label="Close workspace"
                disabled={busy}
                onClick={() => S('')}
              >
                <X size={19} />
              </button>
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
                    <span className={`ds-stage-label ${s.status === 'filed' ? 'is-filed' : ''}`}>{label(s.status)}</span>
                  </div>
                  <div className="ds-workspace-metrics">
                    <div className="ds-workspace-metric"><Printer size={17}/><small>Printing method</small><strong>{s.sample_method || 'Not recorded'}</strong></div>
                    <div className="ds-workspace-metric"><Layers size={17}/><small>Requested</small><strong>{s.requested_quantity} pcs</strong></div>
                    <div className="ds-workspace-metric"><PackageCheck size={17}/><small>Prepared</small><strong>{s.prepared_quantity} pcs</strong></div>
                    <div className="ds-workspace-metric"><CalendarDays size={17}/><small>Target date</small><strong>{s.target_date ? new Date(s.target_date.slice(0,10)+'T00:00:00').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}) : 'Not set'}</strong></div>
                  </div>
                  <div className="ds-workspace-specs">
                    <div><small>Material</small><span>{s.material_details || 'Not recorded'}</span></div>
                    <div><small>Finishing</small><span>{s.finishing_details || 'Not recorded'}</span></div>
                  </div>

                  {/* Planning */}

                  {s.status === 'planning' &&
                    mine(s.assigned_employee_id) && (
                      <>
                        {field('note', 'Start note')}

                        {button(
                          'start',
                          'Start preparation'
                        )}
                      </>
                    )}

                  {/* Preparation */}

                  {s.status === 'preparation' &&
                    mine(s.assigned_employee_id) && (
                      <>
                        {upload(
                          'sample_photo',
                          'Sample photo'
                        )}

                        {field(
                          'prepared_quantity',
                          'Prepared quantity',
                          'number'
                        )}

                        {field(
                          'note',
                          'Preparation note'
                        )}

                        {button(
                          'submit',
                          'Submit to quality'
                        )}
                      </>
                    )}

                  {/* Quality check */}

                  {s.status === 'quality_check' &&
                    mine(s.quality_employee_id) && (
                      <>
                        {upload(
                          'quality_evidence',
                          'Quality evidence (optional)'
                        )}

                        <div className="ds-checks">
                          {checks.map(([k, l]) => (
                            <label key={k}>
                              <input
                                type="checkbox"
                                checked={!!verified[k]}
                                onChange={e =>
                                  V({
                                    ...verified,
                                    [k]: e.target.checked
                                  })
                                }
                              />
                              {l}
                            </label>
                          ))}
                        </div>

                        {field('note', 'Quality note')}

                        {button(
                          'approve',
                          'Approve quality'
                        )}

                        {button(
                          'correct',
                          'Request correction'
                        )}
                      </>
                    )}

                  {/* Delivery */}

                  {admin &&
                    s.status === 'ready_for_delivery' && (
                      <>
                        {upload(
                          'delivery_evidence',
                          'Delivery evidence (optional)'
                        )}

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

                        {field('note', 'Delivery note')}

                        {button(
                          'deliver',
                          'Record delivery'
                        )}
                      </>
                    )}

                  {/* Customer approval */}

                  {admin &&
                    s.status === 'customer_review' && (
                      <>
                        {upload(
                          'approval_evidence',
                          'Customer approval evidence'
                        )}

                        {field(
                          'note',
                          'Customer decision / correction note'
                        )}

                        {button(
                          'approve',
                          'Approve sample'
                        )}

                        {button(
                          'correct',
                          'Sample correction'
                        )}

                        {button(
                          'artwork_correct',
                          'Artwork correction'
                        )}
                      </>
                    )}

                  {/* Master filing */}

                  {admin && s.status === 'approved' && (
                    <>
                      {upload(
                        'master_sample_photo',
                        'Master sample photo'
                      )}

                      {field(
                        'physical_location',
                        'Physical location'
                      )}

                      {field(
                        'master_sample_reference',
                        'Master reference'
                      )}

                      <label className="ds-retain">
                        <input
                          type="checkbox"
                          checked={retained}
                          onChange={e =>
                            T(e.target.checked)
                          }
                        />

                        Physical sample retained
                      </label>

                      {field('note', 'Filing note')}

                      {button(
                        'file',
                        'File master sample'
                      )}
                    </>
                  )}

                  {s.status === 'filed' && (
                    <div className="ds-workspace-ready">
                      <CircleCheck size={22}/>
                      <div><strong>Ready for PO</strong><small>Location: {s.physical_location || 'Not recorded'} · Master reference: {s.master_sample_reference || 'Not recorded'}</small></div>
                    </div>
                  )}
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
                  <details className="ds-workspace-activity">
                    <summary><History size={18}/><strong>Activity history</strong><ChevronDown size={17} className="ds-activity-arrow"/></summary>
                    <div className="ds-activity-content">
                      {detail.events.map(e => (
                        <div className="ds-event" key={e.id}>
                          <b>{label(e.action)}</b>
                          {e.note && <p>{e.note}</p>}
                          <small>{e.actor} · {new Date(e.created_at).toLocaleString('en-IN')}</small>
                        </div>
                      ))}
                      {!detail.events.length && <small>No activity recorded.</small>}
                    </div>
                  </details>
                </>
              ) : (
                !error && <p>Loading sample details…</p>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
