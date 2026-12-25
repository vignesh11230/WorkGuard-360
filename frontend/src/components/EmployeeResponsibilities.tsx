import { useReadIndex, fields } from "../utils/readUnread";
import { useEffect, useState, useRef } from 'react';
import { authHeaders } from '../utils/auth';
import './SmartChecklist.css';
import './EmployeeResponsibilities.css';
import { Pencil, RotateCcw, Trash2, ClipboardList, Plus, CheckCircle2, Clock3, ListChecks } from 'lucide-react';

type Item = {
  id: string;
  title: string;
  input_type: string;
  completed: boolean;
  quantity: string | null;
};

type Employee = {
  id: string;
  name: string;
  employment_status: string;
};

const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

async function api(path: string, body?: object) {
  const r = await fetch('/api/daily-reports' + path, {
    headers: authHeaders({
      'Content-Type': 'application/json'
    }),
    ...(body
      ? {
          method: 'POST',
          body: JSON.stringify(body)
        }
      : {})
  });

  const d = await r.json();

  if (!r.ok || !d.success) {
    throw Error(d.message || 'Request failed');
  }

  return d;
}

export default function EmployeeResponsibilities({
  admin = false
}: {
  admin?: boolean;
}) {
  const [employees, E] = useState<Employee[]>([]);
  const [employee, S] = useState('');
  const [target, Target] = useState('');
  const [items, I] = useState<Item[]>([]);
  const [drafts, D] = useState<Record<string, string>>({});
  const [date, DateSet] = useState(today);
  const [itemsDate,setItemsDate]=useState(date);
  const reads=useReadIndex("responsibility",itemsDate===date?items:[],x=>x.id+":"+itemsDate,x=>fields(x,["id","title","input_type","completed","quantity","wg_read_version"]));
  const [version, V] = useState(0);
  const [busy, B] = useState(false);
  const [error, X] = useState('');
  const [name, N] = useState('');
  const [kind, K] = useState('checkbox');
  const [edit, Edit] = useState<Item | null>(null);
  const [del, Del] = useState<Item | null>(null);
  const [deleted, Deleted] = useState(false);
  const [loading, setLoading] = useState(true);

  const form = useRef<HTMLDialogElement>(null);
  const trash = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (admin) {
      api('/employees')
        .then(d => {
          const a = d.employees.filter(
            (e: Employee) => e.employment_status === 'active'
          );

          E(a);
          S('');
        })
        .catch(e => X(e.message));
    }
  }, [admin]);

  useEffect(() => {
    const t = window.setInterval(
      () => DateSet(today()),
      15000
    );

    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    let live = true;

    if (admin && !employee) { setLoading(false); return; }
    setLoading(true);

    api(
      '/responsibilities?employeeId=' +
        encodeURIComponent(employee) +
        '&date=' +
        date
    )
      .then(d => {
        if (live) {
          I(d.items);
          setItemsDate(date);

          D(
            Object.fromEntries(
              d.items.map((x: Item) => [
                x.id,
                x.quantity ?? ''
              ])
            )
          );
        }
      })
      .catch(e => {
        if (live) X(e.message);
      }).finally(() => { if (live) setLoading(false); });

    return () => {
      live = false;
    };
  }, [admin, employee, date, version]);

  async function save(path: string, body: object) {
    B(true);
    X('');

    try {
      await api(path, body);
      V(v => v + 1);
      return true;
    } catch (e) {
      X(e instanceof Error ? e.message : 'Save failed');
      return false;
    } finally {
      B(false);
    }
  }

  const update = (
    id: string,
    action: string,
    extra: object = {}
  ) =>
    save('/responsibilities/update', {
      id,
      action,
      date,
      ...extra
    });

  function open(item: Item | null) {
    if(item)reads.markRead(item);
    Target(employee);
    Edit(item);
    N(item?.title || '');
    K(item?.input_type || 'checkbox');
    X('');
    form.current?.showModal();
  }

  const completed = items.filter(x => x.completed).length;
  const percent = items.length ? Math.round(completed / items.length * 100) : 0;
  const visible = items.map((x, index) => ({x, index}));
  return (
    <section className="dr-workspace dri-report">
      <div className="sc-root erc-premium">

        <div className="erc-command">
          <div className="erc-command-top">
            <div><small>DAILY RESPONSIBILITIES</small><h3>Smart Checklist</h3><p>Manage daily jobs and track progress</p></div>
            <div className="erc-ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" className="erc-ring-track"/><circle cx="50" cy="50" r="42" pathLength="100" strokeDasharray={`${percent} 100`} className="erc-ring-value"/></svg><strong>{percent}%</strong></div>
          </div>
          <div className="erc-metrics">
            <div><ListChecks size={18}/><span>Total jobs<strong>{items.length}</strong></span></div>
            <div><CheckCircle2 size={18}/><span>Completed<strong>{completed}</strong></span></div>
            <div><Clock3 size={18}/><span>Pending<strong>{items.length-completed}</strong></span></div>
          </div>
        </div>

        <div className="sc-toolbar">
          {admin && (
            <select
              aria-label="Employee"
              value={employee}
              disabled={busy}
              onChange={e => {
                I([]);
                D({});

                setLoading(true);
                S(e.target.value);
              }}
            >
              <option value="">Select employee</option>

              {employees.map(e => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          )}

          <button
            className="erc-add-btn"
            disabled={busy || (admin && !employee)}
            onClick={() => open(null)}
            title="Add responsibility"
            aria-label="Add responsibility"
          >
            <Plus size={20}/>
          </button>
        </div>

        {error && (
          <p role="alert" className="dr-error">
            {error}
          </p>
        )}

        <div className="sc-list" aria-busy={loading}>
          {!loading && visible.map(({x, index}) => (
            <div
              key={x.id}
              {...reads.passive(x)}
              className={
                'sc-row ' + (x.completed ? 'sc-done' : '')
              }
            >
              <div className="sc-row-main">

                <span className="erc-serial">{String(index + 1).padStart(2, '0')}</span>

                <div className="sc-name">
                  <strong>{x.title}</strong>
                </div>

                {x.input_type === 'checkbox' && (
                  <input
                    className="erc-row-check"
                    type="checkbox"
                    aria-label={'Complete ' + x.title}
                    checked={x.completed}
                    disabled={busy}
                    onChange={() => void update(x.id, x.completed ? 'reset' : 'save')}
                  />
                )}

                {x.input_type === 'quantity' && (
                  <div className="sc-inline-count">
                    <input
                      aria-label={x.title + ' entry'}
                      type="text"
                      maxLength={2000}
                      value={drafts[x.id] ?? ''}
                      onChange={e =>
                        D(old => ({
                          ...old,
                          [x.id]: e.target.value
                        }))
                      }
                    />

                    <button
                      className="erc-save-entry"
                      disabled={
                        busy ||
                        !(drafts[x.id] ?? '').trim()
                      }
                      onClick={() =>
                        void update(x.id, 'save', {
                          quantity: (drafts[x.id] ?? '').trim()
                        })
                      }
                    >
                      Save
                    </button>
                  </div>
                )}

                <div className="erc-action-group">
                  <button type="button" className="erc-action erc-edit" disabled={busy} title="Edit responsibility" aria-label="Edit responsibility" onClick={() => open(x)}>
                    <Pencil size={16} strokeWidth={2} />
                  </button>
                  <button type="button" className="erc-action erc-reset" disabled={busy} title="Reset responsibility" aria-label="Reset responsibility" onClick={() => void update(x.id, 'reset')}>
                    <RotateCcw size={16} strokeWidth={2} />
                  </button>
                  <button type="button" className="erc-action erc-delete" disabled={busy} title="Delete responsibility" aria-label="Delete responsibility" onClick={() => {
                    Del(x);
                    Deleted(false);
                    X('');
                    trash.current?.showModal();
                  }}>
                    <Trash2 size={16} strokeWidth={2} />
                  </button>
                </div>

              </div>
            </div>
          ))}

          {loading ? <p className="sc-empty" role="status">Loading responsibilities…</p> : !visible.length && (
            <div className="erc-empty-state"><div className="erc-empty-icon"><ClipboardList size={32}/></div>
              <h3>No responsibilities assigned</h3>
              <p>Add a responsibility to get started.</p>
              <button type="button" disabled={busy || (admin && !employee)} onClick={()=>open(null)}><Plus size={16}/> Add responsibility</button>
            </div>
          )}
        </div>
      </div>

      {/* CREATE / EDIT RESPONSIBILITY */}

      <dialog
        ref={form}
        className="sc-popup"
        onCancel={e => {
          if (busy) e.preventDefault();
        }}
      >
        <form
          className="sc-config"
          onSubmit={async e => {
            e.preventDefault();

            if (
              await (
                edit
                  ? update(edit.id, 'rename', {
                      title: name,
                      inputType: kind
                    })
                  : save('/responsibilities/create', {
                      employeeId: target,
                      title: name,
                      inputType: kind
                    })
              )
            ) {
              if (!edit && admin) {
                I([]);
                D({});
                S(target);

              }


              form.current?.close();
            }
          }}
        >
          <h3>
            {edit
              ? 'Edit responsibility'
              : 'New responsibility'}
          </h3>

          {admin && !edit && (
            <label>
              Employee

              <select
                value={target}
                onChange={e => Target(e.target.value)}
                required
              >
                {employees.map(e => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <input
            required
            maxLength={200}
            placeholder="Responsibility name"
            value={name}
            onChange={e => N(e.target.value)}
          />

          {/* SIMPLE INPUT TYPE SELECTION */}

          <div
              className="erc-input-types"
              role="group"
              aria-label="Input type"
            >
              <span className="erc-type-heading">
                Input type
              </span>

              <label className="erc-radio-option">
                <input
                  type="radio"
                  name="inputType"
                  value="checkbox"
                  checked={kind === 'checkbox'}
                  onChange={() => K('checkbox')}
                />

                <span>Checklist</span>
              </label>

              <label className="erc-radio-option">
                <input
                  type="radio"
                  name="inputType"
                  value="quantity"
                  checked={kind === 'quantity'}
                  onChange={() => K('quantity')}
                />

                <span>Text / Number entry</span>
              </label>
            </div>

          {error && <p role="alert">{error}</p>}

          <div className="sc-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => form.current?.close()}
            >
              Cancel
            </button>

            <button
              disabled={
                busy ||
                !name.trim() ||
                (!edit && admin && !target)
              }
            >
              {edit
                ? 'Save changes'
                : 'Create responsibility'}
            </button>
          </div>
        </form>
      </dialog>

      {/* DELETE RESPONSIBILITY */}

      <dialog
        ref={trash}
        className="sc-popup sc-delete-popup"
        onCancel={e => {
          if (busy || deleted) e.preventDefault();
        }}
      >
        <div className="sc-delete-body">
          {deleted ? (
            <>
              <svg
                className="sc-trash-motion"
                viewBox="0 0 150 150"
              >
                <g className="sc-trash-paper">
                  <rect
                    x="61"
                    y="20"
                    width="28"
                    height="35"
                    rx="3"
                    fill="#fecaca"
                  />
                </g>

                <g className="sc-trash-bin">
                  <rect
                    x="48"
                    y="76"
                    width="54"
                    height="54"
                    rx="7"
                    fill="#dc2626"
                  />
                </g>

                <g className="sc-trash-lid">
                  <rect
                    x="43"
                    y="68"
                    width="64"
                    height="9"
                    rx="4"
                    fill="#991b1b"
                  />
                </g>
              </svg>

              <h3>Deleted successfully</h3>
            </>
          ) : (
            <>
              <h3>Delete responsibility?</h3>

              <strong>{del?.title}</strong>

              <p>
                Remove from today and future days.
                History retained.
              </p>

              {error && <p role="alert">{error}</p>}

              <div className="sc-delete-actions">
                <button
                  disabled={busy}
                  onClick={() => trash.current?.close()}
                >
                  Cancel
                </button>

                <button
                  className="sc-danger"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      del &&
                      await update(del.id, 'delete')
                    ) {
                      I(old =>
                        old.filter(x => x.id !== del.id)
                      );

                      Deleted(true);

                      window.setTimeout(
                        () => trash.current?.close(),
                        2400
                      );
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>
    </section>
  );
}