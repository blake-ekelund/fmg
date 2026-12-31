"use client";
import { useEffect,useRef,type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import s from "./projects.module.css";

export default function Dialog({title,close,children,busy}:{title:string;close:()=>void;children:ReactNode;busy?:boolean}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const el=dialog.current;
    el?.showModal();
    return ()=>el?.close();
  },[]);
  return createPortal(<dialog ref={dialog} aria-label={title} className={s.dialog}
      onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <header className={s.row}><h2>{title}</h2>
      <button type="button" className="glass-btn glass-btn-icon" aria-label="Close" disabled={busy} onClick={close}><X size={17}/></button>
    </header>{children}
  </dialog>,document.body);
}
