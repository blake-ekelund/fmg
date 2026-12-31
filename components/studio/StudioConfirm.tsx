"use client";

import {useCallback,useId,useLayoutEffect,useRef,useState} from "react";
import {Archive,CheckCheck,Copy,ExternalLink,FolderInput,History,MessageSquareText,RotateCcw,Send,Trash2,TriangleAlert,X} from "lucide-react";
import {formats,type Kind} from "@/lib/studio/design";
import s from "./studio.module.css";

const actions={
  trash:[Trash2,"Move to Trash?","Move to Trash","This removes the design from Team designs for everyone. You can restore it as a draft from Trash."],
  archive:[Archive,"Archive this design?","Archive design","The team can still find it in Archived. Restoring it creates a draft that needs a new review."],
  restore:[RotateCcw,"Restore this design?","Restore as draft","It will return to Team designs as an editable draft with its version history."],
  submit:[Send,"Ready for review?","Request review","Studio will save your edits and lock this version until an owner or admin reviews it. Nothing will be published."],
  approve:[CheckCheck,"Approve this version?","Approve version","This marks the reviewed version as approved. Sending or publishing is a separate step."],
  changes:[MessageSquareText,"Request changes?","Request changes","Your note will be saved with this version. The team can edit the draft and submit it again."],
  reopen:[RotateCcw,"Reopen for editing?","Reopen draft","This design will need a new review. Earlier versions will stay in the history."],
  transfer:[ExternalLink,"Create a draft copy?","Create draft copy","Continue in the destination editor. Nothing will be sent or published."],
  duplicate:[Copy,"Duplicate this design?","Duplicate design","Create an editable copy in Team designs. The original stays unchanged."],
  leave:[TriangleAlert,"Discard unsaved edits?","Discard and leave","Your unsaved changes will be lost. Cancel to keep editing."],
  reload:[History,"Load the latest version?","Load latest","Your unsaved edits will be discarded. Cancel to save them as a separate copy first."],
  brand:[TriangleAlert,"Switch brands?","Switch brand","This resets the current website section. Your unsaved edits will be lost."],
  version:[History,"Use this version?","Use this version","This copy replaces the content on your canvas. Save it to create a new revision."],
  move:[FolderInput,"Move to Image Library?","Move and use","This removes the photo from AI Images and makes it visible to the team and anyone with the file link."],
} as const;
type Request={action:keyof typeof actions;finish:(value:boolean)=>void};
type Item={name:string;kind:Kind;revision?:number;cover?:string;note?:string};

export function useStudioConfirm(item:Item){
  const [request,set]=useState<Request>();
  const pending=useRef<Request|undefined>(undefined);
  const ask=useCallback((action:Request["action"])=>new Promise<boolean>(finish=>{
    if(pending.current)return finish(false);
    pending.current={action,finish};
    set(pending.current);
  }),[]);
  useLayoutEffect(()=>()=>{pending.current?.finish(false);pending.current=undefined},[]);
  const modal=request && <Confirmation item={item} action={request.action} finish={value=>{
    if(pending.current!==request)return;
    pending.current=undefined;
    set(undefined);
    request.finish(value);
  }}/>;
  return {ask,modal};
}

function Confirmation({item,action,finish}:Request & {item:Item}){
  const el=useRef<HTMLDialogElement>(null);
  const uid=useId();
  const [Icon,title,label,body]=actions[action];
  const warning=["trash","leave","brand","reload"].includes(action);
  const destination={website:"Website",blog:"Blog",email:"Email Templates",social:"Social Media",image:"Image Library"}[item.kind];
  useLayoutEffect(()=>{
    const node=el.current!;
    const previous=document.activeElement;
    node.showModal();
    node.querySelector<HTMLButtonElement>("[data-cancel]")?.focus();
    return ()=>{node.close();if(previous instanceof HTMLElement && previous.isConnected)previous.focus({preventScroll:true})};
  },[]);
  return <dialog ref={el} className={s.confirm} data-warning={warning} aria-labelledby={uid} aria-describedby={uid+"-body"}
    onCancel={e=>{e.preventDefault();finish(false)}} onClick={e=>{if(e.target===e.currentTarget)finish(false)}}>
    <div>
      <div className={s.confirmTop}>
        <span><Icon size={23} strokeWidth={1.8}/></span>
        <button type="button" aria-label="Close dialog" className={s.icon} onClick={()=>finish(false)}><X size={18}/></button>
      </div>
      <h2 id={uid}>{title}</h2>
      <div className={s.confirmItem}>
        {item.cover && <img src={item.cover} alt=""/>}
        <div><strong>{item.name.trim()||"Untitled design"}</strong><small>{formats[item.kind]}{item.revision?" · Version "+item.revision:""}</small></div>
      </div>
      <p id={uid+"-body"}>{action==="transfer"?"Open a draft in "+destination+". Nothing will be sent or published.":body}</p>
      {item.note && ["changes","submit","approve"].includes(action) && <blockquote>{item.note}</blockquote>}
      <div className={s.confirmActions}>
        <button type="button" className={s.secondary} data-cancel onClick={()=>finish(false)}>Cancel</button>
        <button type="button" className={s.primary} onClick={()=>finish(true)}>{label}</button>
      </div>
    </div>
  </dialog>;
}
