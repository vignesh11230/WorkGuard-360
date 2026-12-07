import { useEffect, useState } from 'react';
import { Layers, PenTool, ShieldCheck, Users, CheckCircle2, Plus, Search, RefreshCw, X, Clock, ClipboardList } from 'lucide-react';
import { authHeaders } from '../utils/auth';
import './PreOrderManagement.css';
import ArtworkStudio from './ArtworkStudio';
import DigitalSampleStudio from './DigitalSampleStudio';
import MasterLibrary from './MasterLibrary';

const root = '/api/pre-order';

const stages: Record<string, string> = {
  artwork: 'Artwork',
  internal_review: 'Internal review',
  customer_review: 'Customer approval',
  artwork_approved: 'Artwork approved'
};

type Employee = {
  id: string;
  first_name: string;
  last_name?: string;
};

type Product = {
  product: string;
  method: string;
  designer_id: string;
  reviewer_id: string;
};

type Entry = Product & {
  id: string;
  customer: string;
  reference: string;
  instructions: string;
  request_number: string;
  stage: string;
  revision: number;
  events: {
    id: string;
    action: string;
    note: string;
    actor: string;
    revision: number;
    created_at: string;
  }[];
};

const blank = (): Product => ({
  product: '',
  method: 'OP',
  designer_id: '',
  reviewer_id: ''
});

async function api(path = '', body?: unknown) {

  const r = await fetch(root + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: authHeaders({
      'Content-Type': 'application/json'
    }),
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body) })
  });

  if (!(r.headers.get('content-type') || '').includes('application/json')) {
    throw new Error(`Pre-Order API returned HTTP ${r.status} instead of JSON.`);
  }
  const data = await r.json();

  if (!r.ok) {
    throw new Error(data.message || 'Request failed');
  }

  return data;
}

export default function PreOrderManagement({
  user
}: {
  user: {
    role: string;
    employeeId?: string | null;
  };
}) {

  const admin = user.role === 'admin';
  const [workspace, setWorkspace] = useState<'artwork'|'samples'|'library'>('artwork');

  const [rows, setRows] = useState<Entry[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState('');
  const [show, setShow] = useState(false);
  const [customer, setCustomer] = useState('');
  const [reference, setReference] = useState('');
  const [instructions, setInstructions] = useState('');
  const [products, setProducts] = useState<Product[]>([blank()]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setError('');
      setRows(await api());

      if (admin) {
        setEmployees(await api('/employees'));
      }

    } catch (e) {
      setError(String(e));
    }
  };

  useEffect(() => {
    void load();
  }, [admin]);

  const visible = rows.filter(r =>
    (filter === 'all' || r.stage === filter) &&
    `${r.customer} ${r.product} ${r.request_number}`
      .toLowerCase()
      .includes(query.toLowerCase())
  );

  const item =
    visible.find(r => r.id === selected) || visible[0];

  useEffect(() => { setNote(''); }, [item?.id, item?.revision, item?.stage]);
  useEffect(() => {
    if (!show) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) setShow(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [show, busy]);

  const run = async (fn: () => Promise<void>) => {

    setBusy(true);
    setError('');

    try {
      await fn();
      await load();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const name = (id: string) => {

    const e = employees.find(x => x.id === id);

    return e
      ? `${e.first_name} ${e.last_name || ''}`
      : id === user.employeeId
        ? 'You'
        : 'Assigned employee';
  };

  const actions =
    item?.stage === 'artwork' &&
    String(item.designer_id) === String(user.employeeId || '')
      ? ['submit']
      : item?.stage === 'internal_review' &&
        String(item.reviewer_id) === String(user.employeeId || '')
        ? ['approve', 'correct']
        : item?.stage === 'customer_review' && admin
          ? ['approve', 'correct']
          : [];

  return (
    <div className="preorder">

      <header className="po-header">
        <div>
          <small>PRE-ORDER MANAGEMENT</small>
          <h2>Pre-Order Controller</h2>
          <p>
            Customer requirements, artwork revisions
            and approvals
          </p>
        </div>

        {admin && (
          <button className="po-primary" onClick={() => { setWorkspace('artwork'); setShow(true); }}>
            <Plus size={17} /> New request
          </button>
        )}
      </header>

      {error && (
        <p role="alert" className="po-error">
          {error}
        </p>
      )}

      <div className="ds-switch"><button className={workspace==='artwork'?'chosen':''} onClick={()=>setWorkspace('artwork')}>Artwork requests</button><button className={workspace==='samples'?'chosen':''} onClick={()=>setWorkspace('samples')}>Digital samples</button>{admin && <button className={workspace==='library'?'chosen':''} onClick={()=>setWorkspace('library')}>Master Library</button>}</div>
      {workspace==='library' && admin ? <MasterLibrary/> : workspace==='samples' ? <DigitalSampleStudio user={user} products={rows} employees={employees} onChange={load}/> : <>
      <div className="po-metrics">

        {Object.entries({
          all: 'All products',
          ...stages
        }).map(([key, label]) => (

          <button
            key={key}
            className={filter === key ? 'chosen' : ''}
            onClick={() => setFilter(key)}
          >
            <span className="po-metric-icon">{key === 'all' ? <Layers size={19}/> : key === 'artwork' ? <PenTool size={19}/> : key === 'internal_review' ? <ShieldCheck size={19}/> : key === 'customer_review' ? <Users size={19}/> : <CheckCircle2 size={19}/>}</span>
            <small>{label}</small>

            <strong>
              {rows.filter(r =>
                key === 'all' || r.stage === key
              ).length}
            </strong>
          </button>

        ))}

      </div>

      {show && admin && (

        <div className="po-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setShow(false); }}>
        <form role="dialog" aria-modal="true" aria-labelledby="po-dialog-title"
          className="po-form"
          onSubmit={e => {

            e.preventDefault();

            void run(async () => {

              await api('', {
                customer,
                reference,
                instructions,
                products
              });

              setShow(false);
              setCustomer('');
              setReference('');
              setInstructions('');
              setProducts([blank()]);

            });
          }}
        >

          <div className="po-dialog-head"><div><h3 id="po-dialog-title">New customer request</h3><p>Record requirements and assign independent verification.</p></div><button type="button" aria-label="Close" disabled={busy} onClick={() => setShow(false)}><X size={20}/></button></div>
          {error && <p role="alert" className="po-error">{error}</p>}
          <fieldset disabled={busy} className="po-fields">
          <label>Customer name

          <input
            required
            placeholder="Customer name"
            value={customer}
            onChange={e => setCustomer(e.target.value)}
          />

          </label><label>Reference / sample location
          <input
            placeholder="Reference / sample location"
            value={reference}
            onChange={e => setReference(e.target.value)}
          />

          </label><label>Customer instructions
          <textarea
            placeholder="Customer instructions"
            value={instructions}
            onChange={e => setInstructions(e.target.value)}
          />

          </label><h4>Products & assignments</h4>
          {products.map((p, i) => (

            <div className="po-product" key={i}>
              <span className="po-line-number">{i+1}</span>

              {([
                'product',
                'method',
                'designer_id',
                'reviewer_id'
              ] as const).map(k => {

                const change = (v: string) =>
                  setProducts(old =>
                    old.map((x, j) =>
                      j === i ? { ...x, [k]: v } : x
                    )
                  );

                return k === 'product' ? (

                  <input
                    key={k}
                    required
                    placeholder="Product name"
                    value={p[k]}
                    onChange={e => change(e.target.value)}
                  />

                ) : (

                  <select
                    key={k}
                    required
                    value={p[k]}
                    onChange={e => change(e.target.value)}
                  >

                    {k === 'method' ? (

                      ['OP', 'DP', 'WL'].map(m => (
                        <option key={m}>{m}</option>
                      ))

                    ) : (

                      <>
                        <option value="">
                          {k === 'designer_id'
                            ? 'Designer'
                            : 'Independent reviewer'}
                        </option>

                        {employees.filter(x => String(x.id) !== (k === 'designer_id' ? p.reviewer_id : p.designer_id)).map(x => (
                          <option key={x.id} value={x.id}>
                            {x.first_name} {x.last_name}
                          </option>
                        ))}
                      </>

                    )}

                  </select>
                );
              })}

              {products.length > 1 && (

                <button
                  type="button"
                  onClick={() =>
                    setProducts(old =>
                      old.filter((_, j) => j !== i)
                    )
                  }
                >
                  Remove
                </button>

              )}

            </div>

          ))}

          <button
            type="button"
            onClick={() =>
              setProducts(old => [...old, blank()])
            }
          >
            <Plus size={16}/> Add product
          </button>

          </fieldset>
          <div className="po-dialog-footer"><button type="button" disabled={busy} onClick={() => setShow(false)}>Cancel</button><button className="po-primary" disabled={busy}>{busy ? 'Saving…' : 'Save request'}</button></div>

        </form></div>

      )}

      <div className="po-search"><Search size={18}/>

        <input
          placeholder="Search request, customer or product"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />

        <button
          disabled={busy}
          onClick={() => void load()}
        >
          <RefreshCw size={16}/> Refresh
        </button>

      </div>

      <div className="po-workspace">

        <div className="po-list"><h4>Requests <span>{visible.length}</span></h4>

          {visible.map(r => (

            <button
              key={r.id}
              className={item?.id === r.id ? 'chosen' : ''}
              onClick={() => {
                setSelected(r.id);
                setNote('');
              }}
            >

              <small>
                {r.request_number} · {r.method}
              </small>

              <b>{r.customer}</b>

              <span>{r.product}</span>

              <small>
                {stages[r.stage]} · V{r.revision}
              </small>

            </button>

          ))}

          {!visible.length && (
            <p>No requests found.</p>
          )}

        </div>

        <article>

          {item ? (

            <>

              <div className="po-detail-top"><small>{item.request_number}</small><span className="po-revision">V{item.revision}</span></div>

              <h3>{item.product}</h3>

              <p>
                {item.customer} · {stages[item.stage]}
                {' · Revision '}{item.revision}
              </p>

              <div className="po-flow">

                {Object.entries(stages).map(([k, v], i) => (

                  <span
                    key={k}
                    className={item.stage === k ? 'chosen' : Object.keys(stages).indexOf(item.stage) > i ? 'po-done' : ''}
                  >
                    <i>{Object.keys(stages).indexOf(item.stage) > i ? <CheckCircle2 size={16}/> : i+1}</i>{v}
                  </span>

                ))}

              </div>

              <div className="po-people"><div><small>Assigned designer</small><b>{name(item.designer_id)}</b></div><div><small>Independent reviewer</small><b>{name(item.reviewer_id)}</b></div></div>
              <div className="po-next"><Clock size={19}/><div><small>Current action</small><b>{({artwork:'Prepare artwork and submit for review',internal_review:'Verify artwork independently',customer_review:'Record customer approval or correction',artwork_approved:'Artwork approved — open Digital samples'} as Record<string,string>)[item.stage] || item.stage}</b></div></div>
              <div className="po-info"><div><small>Reference</small><p>{item.reference || 'Not recorded'}</p></div><div><small>Customer instructions</small><p>{item.instructions || 'Not recorded'}</p></div></div>

              <ArtworkStudio key={`${item.id}:${item.revision}:${item.stage}`} item={item} user={user} />

              {actions.length > 0 && (

                <>

                  <textarea
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder="Artwork file reference, approval evidence or correction details (required)"
                  />

                  {actions.map(a => (

                    <button
                      key={a}
                      disabled={busy || !note.trim()}
                      onClick={() =>

                        void run(async () => {

                          await api(`/${item.id}/action`, {
                            action: a,
                            note,
                            revision: item.revision,
                            stage: item.stage
                          });

                          setNote('');

                        })

                      }
                    >

                      {a === 'correct'
                        ? 'Request correction'
                        : a === 'submit'
                          ? 'Submit for review'
                          : 'Approve'}

                    </button>

                  ))}

                </>

              )}

              <h4 className="po-history-title"><Clock size={16}/> Activity history</h4>

              {item.events.map(e => (

                <div className="po-event" key={e.id}>

                  <b>
                    {e.action.replace(/[:_]/g, ' ')} · V{e.revision}
                  </b>

                  <p>{e.note}</p>

                  <small>
                    {e.actor} · {' '}
                    {new Date(e.created_at)
                      .toLocaleString('en-IN')}
                  </small>

                </div>

              ))}

            </>

          ) : (

            <div className="po-empty"><ClipboardList size={34}/><p>Select a request to view details.</p></div>

          )}

        </article>

      </div>

      </>}
    </div>
  );
}
