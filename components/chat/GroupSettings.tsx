"use client";

import { useState } from "react";
import { Users } from "lucide-react";
import { nameOf, type Inbox, type Room } from "@/lib/chat";
import { chatFetch, useTeamChat } from "./TeamChatProvider";
import { Avatar, errorText, field, primary, secondary } from "./ui";
import Dialog from "./Dialog";

export default function GroupSettings({room,inbox,back}:{room:Room;inbox:Inbox;back:()=>void}){
  const [open,setOpen]=useState(false);
  return <>
    <button className={secondary} aria-label="Group members and settings" title="Group members and settings" onClick={()=>setOpen(true)}>
      <Users size={16}/>{room.members.length}
    </button>
    {open && <Edit room={room} inbox={inbox} close={()=>setOpen(false)} back={back}/>}
  </>;
}
function Edit({room,inbox,close,back}:{room:Room;inbox:Inbox;close:()=>void;back:()=>void}){
  const {refresh}=useTeamChat();
  const [base]=useState(room);
  const [name,setName]=useState(base.title);
  const [members,setMembers]=useState(base.members);
  const [owner,setOwner]=useState(base.creator);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const manager=base.creator===inbox.me;
  const added=members.filter(id=>!base.members.includes(id));
  const removed=base.members.filter(id=>!members.includes(id));
  const stale=room.groupVersion!==base.groupVersion;
  const names=(ids:string[])=>ids.map(id=>nameOf(inbox,id)).join(", ");
  const roster=[...new Set([...base.members,...(manager?inbox.people.map(p=>p.id):[])])];
  const changed=!!added.length || !!removed.length || name.trim()!==base.title || owner!==base.creator;
  async function save(leave:boolean) {
    if(stale || busy)return;
    const warnings=[
      leave?"Leave this group? You’ll lose access to its history.":"",
      added.length?names(added)+" will see the entire conversation, including earlier messages and files.":"",
      removed.length?names(removed)+" will lose access to this group.":"",
      owner!==base.creator && owner?nameOf(inbox,owner)+" will become the owner. You’ll stay as a member.":"",
    ].filter(Boolean);
    if(warnings.length && !window.confirm(warnings.join("\n\n")+"\n\nContinue?"))return;
    setBusy(true);setError("");
    try {
      await chatFetch("/api/chat",{action:"group",room:room.id,version:base.groupVersion,title:name,members,owner,leave});
      if(leave)back();
      await refresh();close();
    }catch(e){setError(errorText(e));void refresh();}
    finally{setBusy(false);}
  }
  return <Dialog title={manager?"Manage group":"Group members"} close={close} busy={busy}>
    <fieldset className="space-y-4 text-sm" disabled={busy || stale}>
      {manager?<label className="block">Group name<input className={field+" mt-1"} value={name} maxLength={72}
        onChange={e=>setName(e.target.value)}/></label>:<h3 className="font-semibold">{base.title}</h3>}
      <p className="text-xs text-ink-muted">{manager?"New members can read earlier messages and files. Removed members lose access.":"Only members can see this conversation."}</p>
      <div className="max-h-[40dvh] space-y-1 overflow-y-auto">
        {roster.map(id=>{
          const person=inbox.people.find(p=>p.id===id);
          return <label key={id} className="flex min-h-11 items-center gap-2 rounded-xl px-2 hover:bg-brand-50">
            {manager && <input type="checkbox" checked={members.includes(id)} disabled={id===inbox.me || id===owner}
              onChange={e=>setMembers(e.target.checked?[...members,id]:members.filter(m=>m!==id))}/>}
            <Avatar name={nameOf(inbox,id)} photo={person?.avatar}/>{nameOf(inbox,id)}{id===inbox.me?" (you)":""}
            {owner===id && <span className="ml-auto text-xs">Owner</span>}
          </label>;
        })}
      </div>
      {manager && <label className="block">Group owner
        <select className={field+" mt-1"} value={owner} onChange={e=>setOwner(e.target.value)}>
          {inbox.people.filter(p=>members.includes(p.id) && base.members.includes(p.id)).map(p=>
            <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <span className="text-xs text-ink-muted">To leave, transfer ownership to another current member first.</span>
      </label>}
      <div className="flex justify-end gap-2">
        <button className={secondary} onClick={close}>Cancel</button>
        {manager?<button className={primary} disabled={!changed || !name.trim()} onClick={()=>save(false)}>Save changes</button>
          :<button className={secondary+" chat-danger"} onClick={()=>save(true)}>Leave group</button>}
      </div>
    </fieldset>
    {(error || stale) && <p role="alert" className="mt-3 text-sm text-critical">{stale?"The group changed. Reopen settings to review the latest members.":error}</p>}
  </Dialog>;
}
