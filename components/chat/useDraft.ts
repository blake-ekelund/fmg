"use client";

import { useSyncExternalStore } from "react";

type Draft={text:string;id:string;version?:number;replyTo?:number;attached?:boolean};
const prefix="fmg-composer-v1:";
const listeners=new Set<()=>void>();
const memory=new Map<string,string>();
const uploads=new Map<string,File[]>();
const notify=()=>listeners.forEach(listener=>listener());
function subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};}

export function clearDrafts(){
  memory.clear();
  uploads.clear();
  try{
    for(const key of Object.keys(sessionStorage))if(key.startsWith(prefix))sessionStorage.removeItem(key);
  }catch{ /* restricted storage */ }
  notify();
}

export function draftStore(actor:string | null,scope:string){
  const key=actor && scope ? prefix+actor+":"+scope : "";
  function snapshot(){
    if(!key)return "";
    if(memory.has(key))return memory.get(key)!;
    try{return sessionStorage.getItem(key)??"";}catch{return "";}
  }
  function read(raw=snapshot()):Draft{
    if(raw)try{
      const d=JSON.parse(raw);
      if(typeof d?.text==="string" && typeof d.id==="string")return d;
    }catch{ /* discard malformed stored data */ }
    return {text:"",id:""};
  }
  function write(next:Draft|null){
    if(!key)return;
    const raw=next ? JSON.stringify(next) : "";
    if(raw)memory.set(key,raw);else memory.delete(key);
    try{
      if(raw)sessionStorage.setItem(key,raw);else sessionStorage.removeItem(key);
    }catch{ /* in-memory fallback */ }
    notify();
  }
  function update(patch:Partial<Draft>,version?:number){
    const current=read();
    const d={...current,...patch,id:crypto.randomUUID(),version:current.version??version};
    write(d.text || d.replyTo || d.attached?d:null);
  }
  return {
    snapshot,read,
    edit:(text:string,version?:number)=>update({text},version),
    target:(replyTo?:number,version?:number)=>update({replyTo},version),
    files:()=>uploads.get(key)??[],
    attach:(files:File[],version?:number)=>{
      if(files.length)uploads.set(key,files);else uploads.delete(key);
      update({attached:files.length>0},version);
    },
    review:(version:number)=>{
      const d=read();
      if(d.id)write({...d,version});
    },
    clear:(id:string)=>{
      if(id!==read().id)return;
      uploads.delete(key);
      write(null);
    },
  };
}

export function useDraft(actor:string|null,scope:string){
  const store=draftStore(actor,scope);
  const raw=useSyncExternalStore(subscribe,store.snapshot,()=>"");
  const value=store.read(raw);
  return {...store,...value,missingFiles:!!value.attached && !store.files().length};
}
