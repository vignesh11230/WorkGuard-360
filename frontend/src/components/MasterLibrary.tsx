import { useReadIndex, fields } from "../utils/readUnread";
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

const displayStatus = (value: string) => value === 'filed_pending_conversion' ? 'ready_for_po' : value;

export default function MasterLibrary() {
  const [rows, setRows] = useState<Master[]>([]);
  const reads=useReadIndex("library",rows,r=>r.library_key,r=>fields(r,["library_key","master_status","product","customer","artwork_revision","sample_revision","print_method","production_linked","material_details","finishing_details","filed_at","updated_at","wg_read_version","read_changed_at"]));
  const [sort,setSort]=useState('recent');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState('');
  const [combinedGroup,setCombinedGroup]=useState('');
  const [combinedKeys,setCombinedKeys]=useState<string[]>([]);
  const [combinedMethod,setCombinedMethod]=useState('');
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
        displayStatus(row.master_status) === filter;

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

  // Group only records sharing the same actual artwork identity and revision.
  const groupKey = (row: Master) => row.sample_required && row.product_id != null && row.request_id != null && row.artwork_revision != null
    ? JSON.stringify([row.request_id, row.product_id, row.artwork_revision]) : `single:${row.library_key}`;
  const allGroups = new Map<string, Master[]>();
  for (const row of rows) {
    const key = groupKey(row);
    allGroups.set(key, [...(allGroups.get(key) || []), row]);
  }
  const visibleGroups = new Map<string, Master[]>();
  for (const row of visible) {
    const key = groupKey(row);
    visibleGroups.set(key, [...(visibleGroups.get(key) || []), row]);
  }

  const item =
    rows.find(row => row.library_key === selected);

  const eligibleForCombined = (row: Master) => row.sample_required && !row.production_linked && ['ready_for_po','filed_pending_conversion'].includes(row.master_status) && ['OP','DP','WL'].includes(row.print_method) && row.library_key === 'sample:'+String(row.master_id) && /^[1-9][0-9]{0,18}$/.test(String(row.master_id));
  const combinedRows = (allGroups.get(combinedGroup) || []).filter(eligibleForCombined);
  const methodChoices = Array.from(new Set(combinedRows.map(row=>row.print_method)));
  const chosenRows = combinedRows.filter(row=>row.print_method===combinedMethod && combinedKeys.includes(row.library_key));
  function openCombined(key:string, candidates:Master[]) {
    const method = candidates[0]?.print_method || '';
    setSelected('');setCombinedGroup(key);setCombinedMethod(method);setCombinedKeys(candidates.filter(row=>row.print_method===method).slice(0,50).map(row=>row.library_key));
  }
  function convertCombined(){
    if(loading || error || chosenRows.length<1 || chosenRows.length>50 || new Set(chosenRows.map(row=>String(row.master_id))).size!==chosenRows.length)return;
    if(chosenRows.length===1){window.location.assign('/production/orders?library_key='+encodeURIComponent(chosenRows[0].library_key));return;}
    window.location.assign('/production/orders?master_ids='+encodeURIComponent(chosenRows.map(row=>String(row.master_id)).join(',')));
  }

  const metrics = [
    {
      key: 'all',
      label: 'Total product records',
      value: rows.length,
      Icon: Layers
    },
    {
      key: 'ready_for_po',
      label: 'Ready for PO',
      value: rows.filter(
        row => displayStatus(row.master_status) === 'ready_for_po'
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

      <div className="po-record-toolbar"><strong>Master files · {visibleGroups.size} / Product records · {visible.length}</strong><select aria-label="Master status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All statuses</option><option value="ready_for_po">Ready for PO</option><option value="archived">Archived</option></select><select aria-label="Sort masters" value={sort} onChange={e=>setSort(e.target.value)}><option value="recent">Newest first</option><option value="oldest">Oldest first</option><option value="customer">Customer A–Z</option></select></div>
      <div className="po-record-table"><table><thead><tr>{['Order No.','Product Name','Customer Name','Artwork','Sample','Method','File Count','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{Array.from(visibleGroups.entries()).map(([key, members]) => {
        const total = allGroups.get(key) || members;
        const candidates = total.filter(eligibleForCombined);
        const row = members.find(eligibleForCombined) || members[0];
        const grouped = total.length > 1 && candidates.length > 0 && members.some(eligibleForCombined);
        const openRow = () => {
          if (grouped) { if (!loading && !error) openCombined(key, candidates); }
          else {reads.markRead(row);setSelected(row.library_key);}
        };
        const displayRows = grouped ? [row, ...members.filter(r=>!eligibleForCombined(r))] : members;
        return displayRows.map(record => { const isCombined = grouped && record === row; return <tr key={record.library_key} {...(isCombined?reads.groupAttrs(candidates):reads.attrs(record))} tabIndex={0} className={selected===record.library_key?'chosen':''} onClick={()=>isCombined?openRow():(reads.markRead(record),setSelected(record.library_key))} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();isCombined?openRow():(reads.markRead(record),setSelected(record.library_key));}}}><td><small>{record.sample_required?'SAMPLE-':'ORDER-'}{String(record.master_id).padStart(4,'0')}</small></td><td><strong>{isCombined?candidates.map(r=>r.product).join(' / '):record.product}</strong></td><td>{record.customer}</td><td>A{record.artwork_revision}</td><td>{isCombined?Array.from(new Set(candidates.map(r=>'S'+r.sample_revision))).join(' / '):record.sample_required?'S'+record.sample_revision:'Not required'}</td><td>{isCombined?Array.from(new Set(candidates.map(r=>r.print_method))).join(' / '):record.print_method}</td><td>{isCombined ? candidates.length : 1}</td><td><span className="po-record-status" data-stage={displayStatus(record.master_status)}>{pretty(displayStatus(record.master_status))}</span></td></tr>; });
      })}</tbody></table>{!visible.length&&<p className="po-record-empty">{loading?'Loading order records…':'No order records found.'}</p>}</div>
      {combinedGroup&&!item&&<div className="po-overlay ml-executive-overlay" onClick={()=>setCombinedGroup('')}><div className="po-record-modal po-stage-drawer ml-executive" role="dialog" aria-modal="true" aria-label="Combined NLP conversion" onClick={e=>e.stopPropagation()}>
        <header><h3>Combined NLP conversion</h3><button type="button" aria-label="Close combined conversion" onClick={()=>setCombinedGroup('')}><X size={19}/></button></header>
        <div className="ml-detail" style={{overflowY:'auto',minHeight:0,padding:16}}>
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:16,padding:'16px 20px',background:'#eff6ff',border:'1px solid #bfdbfe',borderRadius:12,color:'#0f172a'}}>
            <div style={{display:'flex',alignItems:'center',gap:12}}><span style={{display:'grid',placeItems:'center',width:44,height:44,borderRadius:10,background:'#dbeafe',color:'#1d4ed8'}}><LibraryBig size={23}/></span><div><small style={{color:'#475569',fontWeight:600}}>Customer</small><div style={{fontSize:22,fontWeight:750,lineHeight:1.3}}>{combinedRows[0]?.customer || 'Common Master File'}</div></div></div>
            <div><small style={{color:'#475569',fontWeight:600}}>Request number</small><div style={{fontSize:16,fontWeight:700}}>{combinedRows[0]?.request_number}</div></div>
            <div><small style={{color:'#475569',fontWeight:600}}>Approved artwork</small><div style={{fontSize:18,fontWeight:700,color:'#1d4ed8'}}>A{combinedRows[0]?.artwork_revision}</div></div>
            <label style={{display:'grid',gap:5,fontWeight:600,color:'#334155'}}>Printing method <select style={{padding:'8px 12px',border:'1px solid #bfdbfe',borderRadius:8,background:'#fff',color:'#0f172a'}} value={combinedMethod} onChange={e=>{const method=e.target.value;setCombinedMethod(method);setCombinedKeys(combinedRows.filter(row=>row.print_method===method).slice(0,50).map(row=>row.library_key));}}>{methodChoices.map(method=><option key={method} value={method}>{methods[method]||method}</option>)}</select></label>
          </div>
          <div style={{fontSize:13,fontWeight:700,color:'#334155',marginTop:18,marginBottom:8}}>Products for conversion</div>
          <div style={{display:'grid',gap:8}}>{combinedRows.filter(row=>row.print_method===combinedMethod).map(row=>{const checked=combinedKeys.includes(row.library_key);return <div key={row.library_key} {...reads.attrs(row)} style={{display:'flex',alignItems:'center',gap:12,padding:12,border:checked?'1px solid #60a5fa':'1px solid #cbd5e1',background:checked?'#eff6ff':'#fff',borderRadius:10,transition:'background 160ms ease, border-color 160ms ease',color:'#0f172a'}}><label style={{display:'flex',alignItems:'center',gap:12,flex:1,cursor:'pointer',minWidth:0}}><input type="checkbox" style={{accentColor:'#2563eb',width:17,height:17}} aria-label={"Select "+row.product} checked={checked} disabled={!checked&&chosenRows.length>=50} onChange={e=>{const value=e.target.checked;setCombinedKeys(old=>value?Array.from(new Set([...old,row.library_key])):old.filter(key=>key!==row.library_key));}}/><span style={{display:'grid',placeItems:'center',width:36,height:36,borderRadius:8,background:checked?'#dbeafe':'#f1f5f9',color:'#1d4ed8'}}><FileCheck2 size={19}/></span><span style={{flex:1}}><strong style={{fontSize:15}}>{row.product}</strong><small style={{display:'block',color:'#475569',marginTop:3}}>A{row.artwork_revision} / S{row.sample_revision}</small></span></label><span style={{background:'#dcfce7',color:'#166534',borderRadius:6,padding:'5px 8px',fontSize:12,fontWeight:600}}>{pretty(displayStatus(row.master_status))}</span><button type="button" style={{color:'#1e40af',background:'#fff',border:'1px solid #bfdbfe',borderRadius:8,padding:'8px 12px'}} onClick={()=>{reads.markRead(row);setSelected(row.library_key);}}>View Workspace</button></div>;})}</div>
          {chosenRows.length<1&&<p>Select at least one eligible product.</p>}
        </div>
        <div className="ml-convert-action ml-executive-footer" style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:12}}><button type="button" className="ml-convert-button" disabled={loading||Boolean(error)||chosenRows.length<1||chosenRows.length>50} onClick={convertCombined} style={{color:'#fff'}}><span style={{color:'#fff'}}>Proceed to NLP Conversion</span></button><button type="button" onClick={()=>setCombinedGroup('')}>Cancel</button></div>
      </div></div>}
      {item&&<div className="po-overlay ml-executive-overlay" onClick={()=>setSelected('')}><div className="po-record-modal po-stage-drawer ml-executive" role="dialog" aria-modal="true" aria-label="Order workspace" onClick={e=>e.stopPropagation()}><header><h3>{combinedGroup?'Product workspace':'Order workspace'}</h3><button aria-label="Close workspace" onClick={()=>setSelected('')}><X size={19}/></button></header><div className="ml-detail">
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
                    ['ready_for_po', 'filed_pending_conversion'].includes(item.master_status)
                      ? 'ml-status ml-ready'
                      : 'ml-status'
                  }
                >
                  {pretty(displayStatus(item.master_status))}
                </span>
              </div>

              {['ready_for_po', 'filed_pending_conversion'].includes(item.master_status) && (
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
                    <Field label="Filed date" value={item.filed_at ? new Date(item.filed_at).toLocaleString('en-IN') : ''} />
                  </div>
                </section>
              </div>

            </>
          ) : null}
        </div>
              {combinedGroup ? <div className="ml-convert-action ml-executive-footer"><button type="button" className="ml-convert-button" style={{color:'#fff'}} onClick={()=>setSelected('')}><span style={{color:'#fff'}}>Back to product selection</span></button></div> : ['ready_for_po', 'filed_pending_conversion'].includes(item.master_status) && (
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
