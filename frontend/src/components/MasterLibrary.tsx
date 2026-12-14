import { useEffect, useMemo, useState } from 'react';
import {
  LibraryBig,
  Search,
  RefreshCw,
  PackageCheck,
  Archive,
  Layers,
  FileCheck2,
  X
} from 'lucide-react';
import { authHeaders } from '../utils/auth';
import './MasterLibrary.css';

type Master = {
  can_delete?: boolean;
  production_linked?: boolean;
  master_id: string;
  library_key: string;
  sample_required: boolean;
  product_id: string;
  request_id: string;
  request_number: string;
  customer: string;
  product: string;
  print_method: string;
  artwork_revision: number;
  sample_revision: number;
  sample_method: string;
  material_details: string;
  finishing_details: string;
  requested_quantity: number;
  prepared_quantity: number;
  master_status: string;
  filed_at: string;
};

const API = '/api/pre-order/master-library/orders';

const methods: Record<string, string> = {
  OP: 'Offset printing',
  DP: 'Digital printing',
  WL: 'Woven labels'
};

const pretty = (value?: string) =>
  (value || 'Not recorded').replace(/_/g, ' ');

export default function MasterLibrary() {
  const [rows, setRows] = useState<Master[]>([]);
  const [sort,setSort]=useState('recent');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [deleting,setDeleting]=useState(false);
  async function removeArchived(row:Master){
    if(deleting || !row.can_delete || !window.confirm(`Remove archived record ${row.product}? Original files and history will be retained.`))return;
    setDeleting(true);setError('');
    try{const r=await fetch(API+'/'+(row.sample_required?'sample':'artwork')+'/'+encodeURIComponent(row.master_id),{method:'DELETE',headers:authHeaders()});const data=await r.json();if(!r.ok)throw Error(data.message||'Removal failed');setSelected('');setRefresh(v=>v+1);}catch(e){window.alert(e instanceof Error?e.message:String(e));}finally{setDeleting(false);}
  }

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError('');

      try {
        const response = await fetch(API, {
          headers: authHeaders(),
          signal: controller.signal
        });

        if (!response.ok) {
          throw new Error(
            `Order Library request failed (${response.status})`
          );
        }

        const data = await response.json();

        if (!Array.isArray(data)) {
          throw new Error('Invalid Order Library response');
        }

        setRows(data);
      } catch (e) {
        if (!controller.signal.aborted) {
          setError(
            e instanceof Error ? e.message : String(e)
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => controller.abort();
  }, [refresh]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();

    return rows.filter(row => {
      const matchesStatus =
        filter === 'all' ||
        row.master_status === filter;

      const matchesSearch = [
        row.customer,
        row.product,
        row.request_number,
        row.master_id
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);

      return matchesStatus && matchesSearch;
    }).sort((a,b)=>sort==='customer'?a.customer.localeCompare(b.customer):sort==='oldest'?Date.parse(a.filed_at)-Date.parse(b.filed_at):Date.parse(b.filed_at)-Date.parse(a.filed_at));
  }, [rows, search, filter, sort]);

  const item =
    rows.find(row => row.library_key === selected);

  const metrics = [
    {
      key: 'all',
      label: 'Total orders',
      value: rows.length,
      Icon: Layers
    },
    {
      key: 'ready_for_po',
      label: 'Ready for PO',
      value: rows.filter(
        row => row.master_status === 'ready_for_po'
      ).length,
      Icon: PackageCheck
    },
    {
      key: 'archived',
      label: 'Archived',
      value: rows.filter(
        row => row.master_status === 'archived'
      ).length,
      Icon: Archive
    }
  ];

  return (
    <section className="ml-root po-library-v2">

      <div className="ml-header">
        <div className="ml-heading">
          <div className="ml-icon">
            <LibraryBig size={23} />
          </div>

          <div>
            <h3>Order Library</h3>
           
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => setRefresh(v => v + 1)}
        >
          <RefreshCw
            size={15}
            className={loading ? 'ml-spin' : ''}
          />
          Refresh
        </button>
      </div>

      {error && (
        <div className="ml-error" role="alert">
          {error}
        </div>
      )}

      <div className="ml-metrics">
        {metrics.map(({ key, label, value, Icon }) => (
          <button
            type="button"
            key={key} data-stage={key} aria-pressed={filter === key}
            className={
              filter === key ? 'ml-selected' : ''
            }
            onClick={() => setFilter(key)}
          >
            <div className="ml-metric-icon">
              <Icon size={21} />
            </div>

            <div>
              <small>{label}</small>
              <strong>
                {loading && !rows.length ? '—' : value}
              </strong>
            </div>
          </button>
        ))}
      </div>

      <div className="ml-search">
        <Search size={18} />

        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search customer, product or request number..."
          aria-label="Search Order Library"
        />

        <small>{visible.length} records</small>
      </div>

      <div className="po-record-toolbar"><strong>Order records · {visible.length}</strong><select aria-label="Master status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All statuses</option><option value="ready_for_po">Ready for PO</option><option value="archived">Archived</option></select><select aria-label="Sort masters" value={sort} onChange={e=>setSort(e.target.value)}><option value="recent">Newest first</option><option value="oldest">Oldest first</option><option value="customer">Customer A–Z</option></select></div>
      <div className="po-record-table"><table><thead><tr>{['Order No.','Product Name','Customer Name','Artwork','Sample','Method','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{visible.map(row=><tr key={row.library_key} tabIndex={0} className={selected===row.library_key?'chosen':''} onClick={()=>setSelected(row.library_key)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(row.library_key);}}}><td><small>{row.sample_required?'SAMPLE-':'ORDER-'}{String(row.master_id).padStart(4,'0')}</small></td><td><strong>{row.product}</strong></td><td>{row.customer}</td><td>A{row.artwork_revision}</td><td>{row.sample_required?'S'+row.sample_revision:'Not required'}</td><td>{row.print_method}</td><td><span className="po-record-status" data-stage={row.master_status}>{pretty(row.master_status)}</span></td></tr>)}</tbody></table>{!visible.length&&<p className="po-record-empty">{loading?'Loading order records…':'No order records found.'}</p>}</div>
      {item&&<div className="po-overlay ml-executive-overlay" onClick={()=>setSelected('')}><div className="po-record-modal po-stage-drawer ml-executive" role="dialog" aria-modal="true" aria-label="Order workspace" onClick={e=>e.stopPropagation()}><header><h3>Order workspace</h3><button aria-label="Close workspace" onClick={()=>setSelected('')}><X size={19}/></button></header><div className="ml-detail">
          {item ? (
            <>
              <div className="ml-detail-heading">
                <div>
                  <small>{item.request_number}</small>
                  <h3>{item.product}</h3>
                  <p>{item.customer}</p>
                </div>

                <span
                  className={
                    item.master_status === 'ready_for_po'
                      ? 'ml-status ml-ready'
                      : 'ml-status'
                  }
                >
                  {pretty(item.master_status)}
                </span>
              </div>

              {item.master_status === 'ready_for_po' && (
                <div className="ml-premium-progress">
                  {['Approved artwork', item.sample_required ? 'Master sample' : 'Sample not required', 'Master filing', 'Order conversion'].map((stage, index) => (
                    <div key={stage} className={'ml-premium-step ' + (index === 3 ? 'current' : 'completed')}>
                      <span className="ml-premium-step-icon">{index === 3 ? '→' : '✓'}</span>
                      <strong>{stage}</strong>
                    </div>
                  ))}
                </div>
              )}

              <div className="ml-revisions">

                <div>
                  <FileCheck2 size={23} />
                  <small>Approved artwork</small>
                  <strong>A{item.artwork_revision}</strong>
                </div>

                <div>
                  <PackageCheck size={23} />
                  <small>Master sample</small>
                  <strong>{item.sample_required?'S'+item.sample_revision:'Not required'}</strong>
                </div>

              </div>

              {item.master_status==='archived' && <div style={{padding:12,border:'1px solid #e2e8f0',borderRadius:8,marginBottom:12}}><p>{item.production_linked?'Protected: linked to production.':'Archived: no longer eligible for NLP conversion.'}</p>{item.can_delete&&<button type="button" disabled={deleting} style={{background:'#be123c',color:'#fff',padding:'8px 14px',borderRadius:8,border:0}} onClick={()=>void removeArchived(item)}>{deleting?'Removing…':'Delete archived record'}</button>}</div>}
              <div className="ml-premium-grid">
                <section className="ml-premium-panel ml-premium-documents">
                  <OrderDocuments item={item} />
                </section>
                <section className="ml-premium-panel ml-premium-material"
                  data-material={/kraft/i.test(item.material_details || '') ? 'kraft' : /pvc|plastic/i.test(item.material_details || '') ? 'plastic' : 'board'}>
                  <h4>Material specification</h4>
                  <div className="ml-material-display">
                    <div className="ml-material-visual" aria-hidden="true">
                      <div className="ml-material-sheet"><span /><span /><span /></div>
                    </div>
                    <div className="ml-material-information">
                      {(item.material_details || 'Not recorded').split('·').map((part, index) => (
                        <div key={index} className={/gsm|micron/i.test(part) ? 'ml-material-weight' : index === 0 ? 'ml-material-category' : 'ml-material-value'}>{part.trim()}</div>
                      ))}
                    </div>
                  </div>
                  <div className="ml-premium-methods">
                    <Field label="Printing method" value={methods[item.print_method] || item.print_method} />
                    <Field label="Sample method" value={item.sample_method} />
                  </div>
                </section>
                <section className="ml-premium-panel ml-premium-finishing">
                  <h4>Finishing requirements</h4>
                  <div className="ml-premium-finish-list">
                    {(item.finishing_details || '').split(';').map(value => value.trim()).filter(Boolean).map((value, index) => {
                      const [name, ...details] = value.split('—');
                      return (
                        <div className="ml-premium-finish-card" key={index}>
                          <div className="ml-premium-finish-icon"><Layers size={19} /></div>
                          <div className="ml-premium-finish-text">
                            <strong>{name.trim()}</strong>
                            {details.length > 0 && <span>{details.join('—').trim()}</span>}
                          </div>
                        </div>
                      );
                    })}
                    {!item.finishing_details?.trim() && <div className="ml-premium-empty">No finishing details recorded</div>}
                  </div>
                  <div className="ml-premium-quantities">
                    <Field label="Requested sample quantity" value={item.requested_quantity} />
                    <Field label="Prepared sample quantity" value={item.prepared_quantity} />
                  </div>
                  <div className="ml-premium-record-info">
                    <Field label="Master ID" value={item.master_id} />
                    <Field label="Filed date" value={item.filed_at ? new Date(item.filed_at).toLocaleString('en-IN') : ''} />
                  </div>
                </section>
              </div>

            </>
          ) : null}
        </div>
              {item.master_status === 'ready_for_po' && (
                <div className="ml-convert-action ml-executive-footer">
                  <button
                    type="button"
                    className="ml-convert-button"
                    onClick={() => window.location.assign('/production/orders?library_key=' + encodeURIComponent(item.library_key))}
                  >
                    Convert to NLP Order
                    <span className="ml-convert-arrow" aria-hidden="true">→</span>
                  </button>
                </div>
              )}
        </div></div>}
    </section>
  );
}

function Field({
  label,
  value
}: {
  label: string;
  value?: string | number | null;
}) {
  return (
    <div className="ml-field">
      <small>{label}</small>
      <strong>
        {value === null ||
        value === undefined ||
        value === ''
          ? 'Not recorded'
          : value}
      </strong>
    </div>
  );
}





function OrderDocuments({item}:{item:Master}){
 const [files,setFiles]=useState<{id:string;file_type:string;original_name:string}[]>([]);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(true);
 const root=API+'/'+(item.sample_required?'sample':'artwork')+'/'+encodeURIComponent(item.master_id)+'/files';
 useEffect(()=>{const c=new AbortController();setFiles([]);setError('');setLoading(true);fetch(root,{headers:authHeaders(),signal:c.signal}).then(r=>{if(!r.ok)throw Error('Unable to load documents');return r.json();}).then(setFiles).catch(e=>{if(!c.signal.aborted)setError(String(e));}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();},[root]);
 async function download(f:{id:string;original_name:string}){try{const r=await fetch(root+'/'+encodeURIComponent(f.id),{headers:authHeaders()});if(!r.ok)throw Error('Download failed');const url=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=url;a.download=f.original_name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(String(e));}}
 return <section className="po-library-docs"><h4>Order documents</h4>{error&&<p role="alert">{error}</p>}{loading&&<small>Loading documents…</small>}{!loading&&!files.length&&<small>No documents available.</small>}{([['Customer reference',['customer_reference']],['Final approved artwork',['artwork_source','artwork_preview']],['Customer approval evidence',['approval_evidence']]] as [string,string[]][]).map(([label,types])=><div key={String(label)} style={{border:'1px solid #e2e8f0',borderRadius:8,padding:10,marginBottom:8}}><strong>{label}</strong>{files.filter(f=>types.includes(f.file_type)).map(f=><div key={f.id} style={{display:'flex',justifyContent:'space-between',gap:8,alignItems:'center'}}><span className="ml-executive-file-icon" aria-hidden="true">{f.original_name.split('.').pop()?.slice(0,5).toUpperCase() || 'FILE'}</span><span className="ml-executive-filename">{f.original_name}</span><button type="button" onClick={()=>void download(f)}>Download</button></div>)}</div>)}</section>;
}
