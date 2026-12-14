import { Download, Image, X, Maximize, Minimize } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import PreOrderUpload from './PreOrderUpload';
import { authHeaders } from '../utils/auth';
import './ArtworkStudio.css';

type Doc = {
  id: string;
  revision: number;
  file_type: string;
  original_name: string;
  file_size: number;
  uploaded_by: string;
  created_at?: string;
};

type Studio = {
  files: Doc[];
};

type Item = {
  id: string;
  revision: number;
  stage: string;
  designer_id: string;
  responsible_employee_id?: string;
  reviewer_id: string;
};

type Props = {
  decisionHost?: HTMLDivElement | null;
  onSampleRequired?: () => void;
  view?: 'documents' | 'verification' | 'activity';
  item: Item;
  user: {
    role: string;
    employeeId?: string | null;
  };
};

const labels: Record<string, string> = {
  customer_reference: 'Customer reference',
  artwork_source: 'Source artwork',
  artwork_preview: 'Artwork preview',
  approval_evidence: 'Customer approval evidence (optional)',
};

const acceptedFiles: Record<string, string> = {
  customer_reference: '',
  artwork_source: '',
  artwork_preview: '',
  approval_evidence: '',
};

export default function ArtworkStudio({
  item,
  user,
  view = 'documents',
  onSampleRequired,
  decisionHost,
}: Props) {
  const root = `/api/pre-order/${encodeURIComponent(item.id)}`;

  const designer =
    user.role !== 'admin' && item.stage === 'artwork' &&
    String(user.employeeId || '') === String(item.designer_id);

  const types = [
    ...(designer
      ? ['artwork_source']
      : []),

    ...(user.role === 'admin' && item.stage === 'artwork'
      ? ['customer_reference']
      : []),

    ...(user.role !== 'admin' && item.stage === 'customer_review' &&
      String(user.employeeId || '') === String(item.designer_id)
      ? ['approval_evidence']
      : []),
  ];

  const [decision, setDecision] = useState<boolean | null>(null);
  const [filedId,setFiledId]=useState<string | null>(null);
  const [decisionReady, setDecisionReady] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  useEffect(() => {
    setFiledId(null); setDecisionReady(false); setDecision(null); setDecisionError('');
    if(item.stage !== 'artwork_approved') return;
    const controller = new AbortController();
    fetch(root+'/sample-decision',{headers:authHeaders(),signal:controller.signal})
      .then(async r=>{if(!r.ok) throw Error('Unable to load sample decision');return r.json();})
      .then(d=>{if(!controller.signal.aborted){setDecision(d.required);setFiledId(d.filed_id?String(d.filed_id):null);setDecisionReady(true);}})
      .catch(e=>{if(!controller.signal.aborted)setDecisionError(String(e));});
    return ()=>controller.abort();
  },[root,item.stage,item.revision]);
  async function saveDecision(required:boolean){
    setDecisionBusy(true);setDecisionError('');
    try{
      const r=await fetch(root+'/sample-decision',{method:'POST',headers:{...authHeaders(),'Content-Type':'application/json'},body:JSON.stringify({required,revision:item.revision})});
      const d=await r.json();if(!r.ok)throw Error(d.message||'Unable to save decision');setDecision(d.required);if(required)onSampleRequired?.();
    }catch(e){setDecisionError(String(e));}finally{setDecisionBusy(false);}
  }
  async function fileApprovedArtwork(){
    setDecisionBusy(true);setDecisionError('');
    try {const r=await fetch(root+'/file-approved-artwork',{method:'POST',headers:{...authHeaders(),'Content-Type':'application/json'},body:JSON.stringify({revision:item.revision})});const d=await r.json();if(!r.ok)throw Error(d.message||'Filing failed');setFiledId(String(d.id));}catch(e){setDecisionError(String(e));}finally{setDecisionBusy(false);}
  }
  const [data, setData] = useState<Studio | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState(false);
  const [target, setTarget] = useState<Doc | null>(null);

  const [preview, setPreview] = useState<Doc | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [zoom, setZoom] = useState(100);
  const [expanded, setExpanded] = useState(false);
  const ext = preview?.original_name.split('.').pop()?.toLowerCase() || '';
  const mime: Record<string,string> = {png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',bmp:'image/bmp',svg:'image/svg+xml',pdf:'application/pdf'};
  useEffect(() => {
    setPreview(null);
  }, [root, item.revision, item.stage]);
  useEffect(() => {
    setPreviewUrl(''); setPreviewError(''); setZoom(100); setExpanded(false);
    if (!preview) return;
    const controller = new AbortController();
    let url = '';
    const close = (e: KeyboardEvent) => { if(e.key === 'Escape') { e.stopPropagation(); setPreview(null); } };
    window.addEventListener('keydown', close, true);
    void (async () => {
      try {
        const direct = ext === 'pdf' || ['png','jpg','jpeg','webp','gif','bmp'].includes(ext);
        const response = await fetch(root + '/files/' + encodeURIComponent(preview.id) + (direct ? '' : '/preview'), {headers:authHeaders(),signal:controller.signal});
        if (!response.ok) { const result = await response.json().catch(() => null); throw new Error(result?.message || 'Preview failed (' + response.status + ')'); }
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(new Blob([blob], {type:direct ? mime[ext] : 'image/png'}));
        setPreviewUrl(url);
      } catch(e) { if (!controller.signal.aborted) setPreviewError(String(e)); }
    })();
    return () => { controller.abort(); if(url) URL.revokeObjectURL(url); window.removeEventListener('keydown',close,true); };
  }, [preview, root, ext]);

  async function load() {
    const response = await fetch(root + '/studio', {
      headers: authHeaders(),
    });

    if (!response.ok) {
      const result = await response.json().catch(() => null);

      throw new Error(
        result?.message ||
        `Request failed (${response.status})`
      );
    }

    const result: Studio = await response.json();

    setData(result);
  }

  useEffect(() => {
    setBusy(true);
    setData(null);
    setError('');
    setMessage('');
    setTarget(null);
    setHistory(false);

    load()
      .catch((e) => setError(String(e)))
      .finally(() => setBusy(false));
  }, [root, item.revision, item.stage]);

  async function download(file: Doc) {
    setError('');

    try {
      const response = await fetch(
        root + '/files/' + encodeURIComponent(file.id),
        {
          headers: authHeaders(),
        }
      );

      if (!response.ok) {
        throw new Error(
          `Download failed (${response.status})`
        );
      }

      const url = URL.createObjectURL(
        await response.blob()
      );

      const link = document.createElement('a');

      link.href = url;
      link.download = file.original_name;

      document.body.appendChild(link);
      link.click();
      link.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(String(e));
    }
  }

  async function deleteFile() {
    if (!target || busy) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const response = await fetch(
        root + '/files/' + encodeURIComponent(target.id),
        {
          method: 'DELETE',
          headers: authHeaders(),
        }
      );

      if (!response.ok) {
        const result = await response.json().catch(() => null);

        throw new Error(
          result?.message || 'Delete failed'
        );
      }

      const deletedId = target.id;

      setTarget(null);

      setData((previous) =>
        previous
          ? {
              ...previous,
              files: previous.files.filter(
                (file) => file.id !== deletedId
              ),
            }
          : previous
      );

      setMessage('Document deleted successfully');

      try {
        await load();
      } catch {
        setError(
          'Document deleted, but refreshing the list failed.'
        );
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  const visibleFiles = (data?.files || []).filter(
    (file) =>
      file.file_type === 'customer_reference' || (item.stage !== 'reference_only' && (history || Number(file.revision) === Number(item.revision)))
  );

  const canDecide = user.role === 'admin' || String(user.employeeId || '') === String(item.responsible_employee_id || item.designer_id);
  const needsDecision = decisionReady && decision === null && !filedId;
  const needsFiling = decisionReady && decision === false && !filedId;
  const decisionContent = item.stage === 'artwork_approved' && canDecide && (needsDecision || needsFiling || !!decisionError) ? (
    <section className="po-executive-decision">
      <div className="po-executive-decision-copy">
        <small>NEXT ACTION</small>
        <h4>{needsFiling ? 'File approved artwork' : needsDecision ? 'Is a digital sample required?' : 'Unable to load next action'}</h4>
        <p>{needsFiling ? 'No digital sample required' : needsDecision ? 'Choose the next workflow stage' : 'Refresh the request to try again'}</p>
        {decisionError && <p role="alert" className="po-error">{decisionError}</p>}
      </div>
      {needsDecision && <div className="po-executive-choices">
        <button type="button" disabled={decisionBusy} onClick={() => void saveDecision(false)}>No — Not required</button>
        <button type="button" disabled={decisionBusy} className="po-primary" onClick={() => void saveDecision(true)}>Yes — Required</button>
      </div>}
      {needsFiling && <button type="button" className="po-primary" disabled={decisionBusy} onClick={() => void fileApprovedArtwork()}>File approved artwork</button>}
    </section>
  ) : null;
  const decisionPanel = decisionHost && decisionContent ? createPortal(decisionContent, decisionHost) : decisionContent;
  if (view !== 'documents') return decisionHost ? decisionPanel : null;

  return (
    <section className="as-studio po-compact-studio po-artwork-v2">

      {error && (
        <p role="alert" className="po-error">
          {error}
        </p>
      )}

      {message && (
        <small role="status">
          {message}
        </small>
      )}

      {decisionPanel}
      {types.length > 0 && (
        <div className="as-upload">
          {types.map((type) => (
            <PreOrderUpload
              key={type}
              title={labels[type]}
              accept={acceptedFiles[type]}
              limit={100}
              url={root + '/files'}
              fields={{
                file_type: type,
                revision: String(item.revision),
              }}
              disabled={busy || !data}
              onDone={load}
            />
          ))}
        </div>
      )}

      <div className="as-head">
        <b>Documents ({visibleFiles.length})</b>

        {(history || (data?.files || []).some(file => file.file_type !== 'customer_reference' && Number(file.revision) !== Number(item.revision))) && item.stage !== 'reference_only' && <button
          type="button"
          onClick={() => setHistory((value) => !value)}
        >
          {history ? 'Current revision' : 'All revisions'}
        </button>}
      </div>

      {busy && !data && (
        <small>Loading documents...</small>
      )}

      {visibleFiles.map(file => (
        <section key={file.id} className="po-doc-group">
        <div
          className="as-file"
          key={file.id}
        >
          <span className="po-executive-file-icon" aria-hidden="true">{file.original_name.split('.').pop()?.slice(0,5).toUpperCase() || 'FILE'}</span><div style={{ flex: 1, minWidth: 0 }}>
            <small style={{textTransform: 'uppercase', letterSpacing: '0.35px'}}>{labels[file.file_type] || file.file_type}</small>
            <b style={{ overflowWrap: 'anywhere' }}>
              {file.original_name}
            </b>

            <small>
              {'A'}
              {file.revision}
              {' · '}
              {(Number(file.file_size) / 1024).toFixed(1)}
              {' KB · '}
              {file.uploaded_by}{file.created_at ? ' · '+new Date(file.created_at).toLocaleString('en-IN') : ''}
            </small>
          </div>

          <div
            className="po-file-actions"
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'flex-end',
              flexWrap: 'nowrap',
              flexShrink: 0,
              gap: '6px',
            }}
          >
            <button type="button" title="Preview" aria-label="Preview file"
              onClick={() => setPreview(file)} style={{width:34,height:34,minHeight:34,padding:0,margin:0}}>
              <Image size={17}/>
            </button>
            <button
              type="button"
              title="Download"
              aria-label="Download file"
              onClick={() => void download(file)}
              style={{
                width: 34,
                height: 34,
                minHeight: 34,
                padding: 0,
                margin: 0,
              }}
            >
              <Download size={17} />
            </button>

            {file.revision === item.revision &&
              file.file_type !== 'customer_reference' && (types.includes(file.file_type) || (designer && file.file_type === 'artwork_preview')) && (
                <button
                  type="button"
                  className="po-trash"
                  title="Delete"
                  aria-label="Delete file"
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    setMessage('');
                    setTarget(file);
                  }}
                  style={{
                    width: 34,
                    height: 34,
                    minHeight: 34,
                    padding: 0,
                    margin: 0,
                  }}
                >
                  <svg
                    width="19"
                    height="19"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  >
                    <g className="po-trash-lid">
                      <path d="M3 6h18M9 6V3h6v3" />
                    </g>

                    <path d="M5 6l1 15h12l1-15M10 10v7M14 10v7" />
                  </svg>
                </button>
              )}
          </div>
        </div>
        </section>
      ))}

      {data && visibleFiles.length === 0 && (
        <small>No documents uploaded.</small>
      )}

      {preview && createPortal(
        <div className="as-preview-overlay" onClick={() => setPreview(null)}>
          <div className="as-preview-modal" style={{width: expanded ? '100vw' : 'min(1440px, 96vw)', height: expanded ? '100dvh' : '92dvh', maxHeight: expanded ? '100dvh' : '92dvh', borderRadius: expanded ? 0 : 16}} role="dialog" aria-modal="true" aria-label="Document preview" onClick={e => e.stopPropagation()}>
            <header className="as-preview-header" style={{flexShrink:0}}>
              <div><strong>{preview.original_name}</strong><small>{labels[preview.file_type]} · A{preview.revision}</small></div>
              <button type="button" title="Download" onClick={() => void download(preview)}><Download size={18}/></button>
              <button type="button" title={expanded ? "Restore window" : "Expand preview"} aria-label={expanded ? "Restore window" : "Expand preview"} onClick={() => setExpanded(v => !v)}>{expanded ? <Minimize size={18}/> : <Maximize size={18}/>}</button>
              <button type="button" title="Close preview" autoFocus onClick={() => setPreview(null)}><X size={20}/></button>
            </header>
            {ext !== 'pdf' && previewUrl && !previewError && <div className="as-preview-tools"><button onClick={() => setZoom(z => Math.max(25,z-25))}>−</button><button onClick={() => setZoom(100)}>{zoom === 100 ? "Fit to screen" : zoom + "%"}</button><button onClick={() => setZoom(z => Math.min(400,z+25))}>+</button></div>}
            <div className="as-preview-body" style={{flex:"1 1 0",minHeight:0,minWidth:0,overflow:"auto",boxSizing:"border-box"}}>
              {previewError ? <p role="alert">{previewError}</p> : !previewUrl ? <p>Loading preview…</p> : ext === 'pdf' ? <iframe title="PDF preview" src={previewUrl} sandbox="allow-scripts"/> : <img alt={preview.original_name} src={previewUrl} style={zoom === 100 ? {display:'block',margin:'auto',width:'auto',height:'auto',maxWidth:'100%',maxHeight:'100%',objectFit:'contain'} : {display:'block',margin:'0 auto',width:zoom+'%',maxWidth:'none',maxHeight:'none',height:'auto',objectFit:'contain'}} onError={() => setPreviewError('Unable to display this image. Download the original file.')}/>}
            </div>
          </div>
        </div>, document.body)}
      {target && (
        <div className="po-overlay">
          <div
            className="po-form po-delete-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-document-title"
            style={{
              width: 'min(420px, 100%)',
              maxWidth: 420,
            }}
          >
            <h3 id="delete-document-title">
              Delete document?
            </h3>

            <p style={{ overflowWrap: 'anywhere' }}>
              {target.original_name}
            </p>

            <small>
              Are you sure you want to delete this document?
            </small>

            {error && (
              <p role="alert" className="po-error">
                {error}
              </p>
            )}

            <div className="po-dialog-footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setTarget(null)}
              >
                Cancel
              </button>

              <button
                type="button"
                className="po-primary"
                disabled={busy}
                onClick={() => void deleteFile()}
              >
                {busy ? 'Deleting...' : 'Delete file'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}



