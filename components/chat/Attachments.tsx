"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { Download, FileText, FileVideo, ImageIcon, Paperclip, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { accept,bucket,fileInfo,fileSize,maxFiles,type ChatFile,type Scope } from "@/lib/chatFiles";
import { chatFetch } from "./TeamChatProvider";
import Dialog from "./Dialog";
import { errorText, primary, secondary } from "./ui";

const actionURL="/api/chat/actions";

export function useAttachments(scope:Scope,busy:boolean,changed:(files:File[])=>void,enabled=true,initial:File[]=[]) {
  const [files,setFiles]=useState<File[]>(initial);
  const [error,setError]=useState("");
  const [progress,setProgress]=useState("");
  const [over,setOver]=useState(false);
  const picker=useRef<HTMLInputElement>(null);
  const cached=useRef(new WeakMap<File,{id:string;file:ChatFile}>());
  function add(list:FileList) {
    if (!enabled || busy) return;
    const batch=Array.from(list);
    if (!batch.length) return;
    if (files.length+batch.length>maxFiles) { setError("Attach up to five files per message.");return; }
    const bad=batch.find(f=>!fileInfo(f.name,f.size));
    if (bad) {setError(bad.name+" can’t be attached. Choose an image, video, audio, PDF, Office, CSV, text or ZIP file up to 50 MB.");return;}
    changed([...files,...batch]);setFiles([...files,...batch]);setError("");
  }
  const drag={
    onDragOver:(e:DragEvent)=>{
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      if (enabled && !busy) setOver(true);
    },
    onDragLeave:()=>setOver(false),
    onDrop:(e:DragEvent)=>{e.preventDefault();setOver(false);add(e.dataTransfer.files);},
  };
  async function upload(id:string) {
    const result:ChatFile[]=[];
    try {
      for (const file of files) {
        const saved=cached.current.get(file);
        if (saved?.id===id) {result.push(saved.file);continue;}
        setProgress("Uploading "+(result.length+1)+" of "+files.length+"…");
        const {name,size}=file;
        const {path,type,token}=await chatFetch<{path:string;token:string;type:string}>(actionURL,{
          ...scope,action:"upload",requestId:id,name,size,
        });
        const {error}=await supabaseBrowser().storage.from(bucket)
          .uploadToSignedUrl(path,token,file.slice(0,size,type),{contentType:type,cacheControl:"0",upsert:false});
        if (error) throw new Error("Could not upload "+name+". Check the connection and try again.");
        const stored={path,type,size,name};
        result.push(stored);cached.current.set(file,{id,file:stored});
      }
      return result;
    } finally {setProgress("");}
  }
  const clear=()=>{setFiles([]);setError("");};
  const button=<>
    <input ref={picker} type="file" className="hidden" multiple accept={accept} aria-label="Select attachments"
      onChange={e=>{if(e.target.files)add(e.target.files);e.target.value="";}}/>
    <button className={secondary} aria-label="Attach files" disabled={busy || files.length>=maxFiles} onClick={()=>picker.current?.click()}
      title="Attach up to five files · 50 MB each"><Paperclip size={17}/></button>
  </>;
  const tray=<>
    {over && <div className="pointer-events-none rounded-lg border border-dashed border-brand-400 bg-brand-50 p-2 text-sm">Drop files to attach</div>}
    {error && <p role="alert" className="break-words text-sm text-critical">{error}</p>}
    {files.length>0 && <div className="max-h-28 space-y-1 overflow-y-auto">
      {files.map((f,i)=><div key={i} className="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-1 text-sm">
        <Paperclip size={14}/><span className="min-w-0 flex-1 truncate">{f.name}</span><span className="text-xs">{fileSize(f.size)}</span>
        <button className="p-2" disabled={busy} onClick={()=>{const rest=files.filter((_,j)=>j!==i);changed(rest);setFiles(rest);setError("");}}
          aria-label={"Remove "+f.name}><X size={15}/></button>
      </div>)}
      <p className="text-xs text-ink-muted" role="status">{progress || "Up to five files · 50 MB each · Uploaded when sent"}</p>
    </div>}
  </>;
  return {button,tray,drag,add,upload,clear,has:!!files.length};
}

type Links={preview:string|null;download:string};
function FileCard({file,message,scope}:{file:ChatFile;message:string|number;scope:Scope}) {
  const [links,setLinks]=useState<Links|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const image=file.type.startsWith("image/");
  const video=file.type.startsWith("video/");
  const Icon=image ? ImageIcon : video ? FileVideo : FileText;
  useEffect(()=>{
    if (!links) return;
    const timer=setTimeout(()=>setLinks(null),295000);
    return ()=>clearTimeout(timer);
  },[links]);
  async function open() {
    setBusy(true);setError("");
    try {
      const result=await chatFetch<Links>(actionURL,{...scope,message,action:"open",path:file.path});
      setLinks(result);
    } catch(e){setError(errorText(e));}
    finally{setBusy(false);}
  }
  return <>
    <button disabled={busy} onClick={open} className="mt-1 flex max-w-full items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left hover:bg-brand-50">
      <Icon size={21} className="shrink-0 text-brand-600"/>
      <span className="min-w-0"><span className="block truncate text-sm font-medium text-brand-900">{file.name}</span>
        <span className="block text-xs text-ink-muted">{busy ? "Opening…" : fileSize(file.size)}</span></span>
    </button>
    {error && <p role="alert" className="text-xs text-critical">{error}</p>}
    {links && <Dialog title={file.name} close={()=>setLinks(null)}>
      {links.preview && (image ?
        // eslint-disable-next-line @next/next/no-img-element -- private five-minute URL must never pass through an image cache
        <img referrerPolicy="no-referrer" className="mx-auto max-h-[55dvh] max-w-full rounded-xl object-contain" src={links.preview} alt={file.name}/> :
        video ? <video className="max-h-[55dvh] w-full rounded-xl" controls src={links.preview}/> :
        <audio className="w-full" controls src={links.preview}/>)}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-ink-muted">{fileSize(file.size)}</span>
        <a className={primary} href={links.download} download={file.name} target="_blank" rel="noreferrer"><Download size={16}/> Download</a>
      </div>
    </Dialog>}
  </>;
}

export function Attachments({files,message,scope}:{files?:ChatFile[];message:string|number;scope:Scope}) {
  return files?.map(f=><FileCard key={f.path} file={f} message={message} scope={scope}/>) ?? null;
}
