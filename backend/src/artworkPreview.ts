import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, stat, rename, open, mkdtemp, rm, copyFile, readdir } from 'node:fs/promises';
const run = promisify(execFile);
const formats: Record<string,string> = {'.psd':'PSD','.png':'PNG','.jpg':'JPEG','.jpeg':'JPEG','.webp':'WEBP','.tif':'TIFF','.tiff':'TIFF','.bmp':'BMP','.gif':'GIF'};
const pending = new Map<string,Promise<string>>();
const options = {timeout:120000,windowsHide:true,maxBuffer:1024*1024};
const limits = ['-limit','memory','512MiB','-limit','map','1GiB','-limit','disk','4GiB','-limit','thread','2','-limit','time','90'];
const exists = async (file:string) => stat(file).then(s=>s.isFile()&&s.size>0).catch(()=>false);
async function validatePng(file:string) {
 const h=await open(file,'r');
 try { const b=Buffer.alloc(8); await h.read(b,0,8,0); if(!b.equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Invalid PNG output'); }
 finally { await h.close(); }
}
export async function artworkPreview(storage:string, stored:string, original:string):Promise<string> {
 if(!/^[a-f0-9-]{36}$/.test(stored))throw Error('Invalid file reference');
 const ext=path.extname(original).toLowerCase();
 const vector=ext==='.cdr'||ext==='.ai';
 const format=formats[ext];
 if(!format&&!vector)throw Error('Automatic preview unavailable for this format. Download the original.');
 const source=path.resolve(storage,stored);
 const info=await stat(source);
 if(!info.isFile()||!info.size||info.size>100*1024*1024)throw Error('Invalid source file');
 const folder=path.resolve(storage,'previews');await mkdir(folder,{recursive:true});
 const target=path.join(folder,stored+'-smart-v3.png');
 if(await exists(target))return target;
 const existing=pending.get(target);if(existing)return existing;
 if(pending.size>=1)throw Error('Preview engine busy. Try again shortly.');
 const task=(async()=>{
  const work=await mkdtemp(path.join(folder,'hd-'));
  try {
   const temp=path.join(work,'output.png');
   let input=format+':'+source+'[0]';
   if(vector){
    const local=path.join(work,'artwork'+ext);
    const raster=path.join(work,'render.png');
    await copyFile(source,local);
    const inkscape=process.env.INKSCAPE_PATH || (process.platform==='win32'?'C:\\Program Files\\Inkscape\\bin\\inkscape.com':'inkscape');
    try {
     // Use batch mode and isolated working directory.
     const result=await run(inkscape,['--batch-process','--export-type=png','--export-area-drawing','--export-width=1920','--export-filename=render.png',local],{...options,cwd:work});
     console.info('[Vector preview]',{extension:ext,stdout:result.stdout.slice(0,4000),stderr:result.stderr.slice(0,4000),outputs:await readdir(work)});
     if(!await exists(raster))throw Error('Inkscape did not generate render.png');
     await validatePng(raster);
    } catch(e:any){console.error('[Vector preview failed]',{extension:ext,code:e?.code,message:e?.message,stdout:String(e?.stdout||'').slice(0,4000),stderr:String(e?.stderr||'').slice(0,4000)});throw Error('High-resolution vector import failed. See backend terminal for conversion details. Use the original artwork for verification.');}
    input='PNG:'+raster+'[0]';
   }
   try {
    await run(process.env.MAGICK_PATH||'magick',[...limits,...(ext==='.psd'?['-define','psd:alpha-unblend=off','-define','psd:read-layers=false']:[]),input,'-auto-orient','-colorspace','sRGB','-background','white','-alpha','remove','-alpha','off','-resize','1920x1920>','-strip','PNG:'+temp],options);
   }catch(e:any){console.error('[HD preview]',String(e?.stderr||e?.message||'').slice(0,4000));throw Error(e?.code==='ENOENT'?'ImageMagick is not available on the backend PATH.':'Preview conversion failed. Large artwork may exceed rendering limits. Download the original or upload a PDF preview.');}
   await validatePng(temp);
   await rename(temp,target);return target;
  }finally{await rm(work,{recursive:true,force:true}).catch(()=>{});}
 })();
 pending.set(target,task);try{return await task;}finally{pending.delete(target);}
}
