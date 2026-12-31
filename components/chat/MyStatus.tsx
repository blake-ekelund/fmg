"use client";

import { useState } from "react";
import { Ellipsis } from "lucide-react";
import { statusDetail,statusOf,statuses,type Person } from "@/lib/chat";
import { centralToday } from "@/lib/chatActions";
import { addDays } from "@/lib/recurringTasks";
import { chatFetch,useTeamChat } from "./TeamChatProvider";
import Dialog from "./Dialog";
import { Avatar,field,primary,secondary,errorText } from "./ui";

function Form({me,close}:{me:Person;close:()=>void}) {
  const {refresh}=useTeamChat();
  const [availability,set]=useState(me.availability || "online");
  const [returnOn,setReturn]=useState(me.returnOn || "");
  const [note,setNote]=useState(me.note || "");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function save() {
    setBusy(true);
    try {
      await chatFetch("/api/chat/actions",{action:"status",availability,note,returnOn});
      await refresh();close();
    } catch(e) {setError(errorText(e));setBusy(false);}
  }
  return <Dialog title="Set your status" close={close} busy={busy}>
    <fieldset className="space-y-4 text-sm" disabled={busy}>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(statuses) as (keyof typeof statuses)[]).map(s=><button key={s} aria-pressed={s===availability}
          className={s===availability ? primary : secondary} onClick={()=>{set(s);if(s==="online"){setNote("");setReturn("");}}}>
          {statuses[s]}</button>)}
      </div>
      <label className="block">Status note (optional)
        <input className={field+" mt-1"} maxLength={80} value={note} placeholder="In a meeting until 2" onChange={e=>setNote(e.target.value)}/>
      </label>
      <label className="block">Return date (optional)
        <input type="date" className={field+" mt-1"} min={addDays(centralToday(),1)} value={returnOn} onChange={e=>setReturn(e.target.value)}/>
      </label>
      <p className="text-xs leading-5 text-ink-muted">Online follows your connection. Other statuses stay visible until you change them or your return date begins in Central time.</p>
      {error && <p role="alert" className="text-critical">{error}</p>}
      <button disabled={!!returnOn && returnOn<=centralToday()} className={primary} onClick={save}>{busy?"Saving…":"Save status"}</button>
    </fieldset>
  </Dialog>;
}

export default function MyStatus({me,openChat,active,busy}:{me?:Person;openChat:()=>void;active:boolean;busy:boolean}) {
  const [open,setOpen]=useState(false);
  if (!me) return null;
  return <>
    <div className={"flex items-center rounded-xl "+(active?"chat-selected":"")}>
    <button className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1 text-left hover:bg-brand-50" onClick={openChat}
      aria-label="Open my personal chat" disabled={busy} title="Private notes and files">
      <Avatar name={me.name} photo={me.avatar} status={statusOf(me)}/>
      <span className="min-w-0 flex-1"><strong className="block text-sm text-brand-900">{me.name} · You</strong>
        <span className="block break-words text-xs leading-5 text-ink-muted">{statusDetail(me)}</span></span>
    </button>
    <button aria-label="Set your status" onClick={()=>setOpen(true)} title="Set your status"
      className="grid size-10 shrink-0 place-items-center rounded-xl text-brand-700 hover:bg-brand-50"><Ellipsis size={19}/></button>
    </div>
    {open && <Form me={me} close={()=>setOpen(false)}/>}
  </>;
}
