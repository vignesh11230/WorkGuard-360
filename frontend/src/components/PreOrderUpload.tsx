







import {useRef,useState} from 'react';
import {authHeaders} from '../utils/auth';
import {UploadCloud,X} from 'lucide-react';
import './PreOrderUpload.css';
export default function PreOrderUpload({title,accept,limit,url,fields,disabled,onDone}:{title:string;accept:string;limit:number;url:string;fields:Record<string,string>;disabled:boolean;onDone:()=>Promise<void>}){
 const [active,A]=useState(false),[progress,P]=useState(0),[status,S]=useState(''),[drag,D]=useState(false);const xhr=useRef<XMLHttpRequest|null>(null),cancel=useRef(false),failed=useRef<File[]>([]),running=useRef(false);
 async function start(files:File[]){if(disabled||running.current||!files.length)return;running.current=true;A(true);cancel.current=false;failed.current=[];let done=0;try{for(const file of files){if(cancel.current)break;P(0);S(`${done+1}/${files.length} · ${file.name}`);try{if(!file.size||file.size>limit*1024*1024||!accept.split(',').some(x=>file.name.toLowerCase().endsWith(x)))throw Error('Invalid format or size');await new Promise<void>((resolve,reject)=>{const r=new XMLHttpRequest();xhr.current=r;r.open('POST',url);new Headers(authHeaders()).forEach((v,k)=>r.setRequestHeader(k,v));r.upload.onprogress=e=>{if(e.lengthComputable)P(Math.round(e.loaded/e.total*100));};r.onload=()=>r.status>=200&&r.status<300?resolve():reject(Error(`HTTP ${r.status}`));r.onerror=()=>reject(Error('Network error'));r.onabort=()=>reject(Error('Cancelled'));const form=new FormData();Object.entries(fields).forEach(([k,v])=>form.append(k,v));form.append('file',file);r.send(form);});done++;}catch{failed.current.push(file);}}await onDone();S(`${done}/${files.length} uploaded${cancel.current?' · cancelled':failed.current.length?' · some files failed':''}`);}catch(e){S(String(e));}finally{xhr.current=null;running.current=false;A(false);}}
 return <div className="pu-wrap"><label className={'pu-drop '+(drag?'pu-drag':'')} onDragOver={e=>{e.preventDefault();D(true)}} onDragLeave={()=>D(false)} onDrop={e=>{e.preventDefault();D(false);void start(Array.from(e.dataTransfer.files));}}><UploadCloud size={24}/><span className="pu-copy"><b>{title}</b><span>Drag and drop · {limit} MB/file</span></span><span className="pu-browse">Browse files</span><input type="file" multiple accept={accept} disabled={disabled||active} onChange={e=>{const list=Array.from(e.currentTarget.files||[]);e.currentTarget.value='';void start(list);}}/></label>{status&&<small role="status">{status}</small>}{active&&<><progress max={100} value={progress}/><button type="button" onClick={()=>{cancel.current=true;xhr.current?.abort()}}><X size={14}/> Cancel upload</button></>}{!active&&failed.current.length>0&&<button type="button" disabled={disabled} onClick={()=>void start([...failed.current])}>Retry failed files</button>}</div>;
}




