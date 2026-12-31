"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export default function Dialog({title,children,close,busy=false,wide=false}:{title:string;children:ReactNode;close:()=>void;busy?:boolean;wide?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const el=ref.current;
    el?.showModal();
    return ()=>el?.close();
  },[]);
  return <dialog ref={ref} aria-label={title} className={"m-auto max-h-[90dvh] overflow-y-auto rounded-2xl border border-line bg-surface p-5 text-ink shadow-xl backdrop:bg-black/35 "+(wide?"w-[min(94vw,56rem)]":"w-[min(94vw,32rem)]")}
    onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <div className="mb-3 flex items-center justify-between gap-3">
      <h3 className="min-w-0 break-words text-lg font-semibold text-brand-900">{title}</h3>
      <button className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-muted hover:bg-brand-50"
        aria-label="Close dialog" disabled={busy} onClick={close}><X size={18}/></button>
    </div>
    {children}
  </dialog>;
}
