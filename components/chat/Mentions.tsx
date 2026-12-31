"use client";

import {useState,type RefObject} from "react";
import {AtSign} from "lucide-react";
import {mentionAt,mentionChoices} from "@/lib/chatDiscovery";
import type {Room} from "@/lib/chat";
import {useTeamChat} from "./TeamChatProvider";
import {Avatar,secondary} from "./ui";

export function useMentions(input:RefObject<HTMLTextAreaElement|null>,draft:string,edit:(s:string)=>void,busy:boolean,room?:Room){
  const {inbox}=useTeamChat();
  const [cursor,setCursor]=useState<number|null>(null);
  const [picker,setPicker]=useState(false);
  const match=cursor===null?null:mentionAt(draft,cursor);
  const choices=mentionChoices(inbox?.people || [],room,match?.word||"");
  function cancel(){setPicker(false);setCursor(null);}
  const button=<button title="Mention a teammate" disabled={busy} aria-label="Mention a teammate" className={secondary}
    onClick={()=>{setCursor(null);setPicker(!picker);}}><AtSign size={16}/></button>;
  const menu=(match || picker) && choices.length>0 && <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto rounded-xl border border-line p-2">
    {choices.map(p=><button key={p.id} className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-brand-50"
      onClick={()=>{
        const head=match ? draft.slice(0,match.start) : draft.trimEnd()+(draft.trim()?" ":"");
        const inserted=head+"@"+p.name+" ";
        const next=inserted+(match?draft.slice(match.end):"");
        if(next.length>(room?5000:4000))return;
        edit(next);cancel();
        requestAnimationFrame(()=>{input.current?.focus();input.current?.setSelectionRange(inserted.length,inserted.length);});
      }}><Avatar name={p.name} photo={p.avatar}/>@{p.name}</button>)}
  </div>;
  return {button,menu,cancel,change:(el:HTMLTextAreaElement)=>{setPicker(false);setCursor(el.selectionStart);edit(el.value);}};
}
