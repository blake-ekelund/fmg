"use client";

import { useState } from "react";
import { Bookmark, Ellipsis, Link2, ListPlus, MessagesSquare, Pencil, Pin, Reply, SmilePlus, Trash2 } from "lucide-react";
import { permalink, type Marked } from "@/lib/chatDiscovery";
import { emojiChoices,type Reaction,type Scope } from "@/lib/chatFiles";
import { nameOf } from "@/lib/chat";
import { chatFetch, useTeamChat } from "./TeamChatProvider";
import { errorText,field,primary,secondary } from "./ui";
import Dialog from "./Dialog";

type Props = Marked & {
  thread?:()=>void; replies?:number;
  scope:Scope; id:string|number; reactions?:Reaction[]; author?:string; text:string;
  sage?:boolean; reply?:()=>void; task?:()=>void; reload:()=>void;
};
const icon="inline-flex min-h-8 min-w-8 items-center justify-center gap-1 rounded-lg px-1.5 text-xs text-ink-muted hover:bg-brand-50 hover:text-brand-800";
const wideIcon=icon.replace("inline-flex","hidden @sm/message:inline-flex");

export default function MessageActions({scope,id,reactions=[],author,text,sage,reply,task,reload,pinned,saved,thread,replies}:Props) {
  const {inbox}=useTeamChat();
  const [panel,setPanel]=useState<"react"|"menu"|"edit"|"delete"|null>(null);
  const [body,setBody]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [copied,setCopied]=useState(false);
  if (!inbox) return null;
  const mine=author===inbox.me;
  const byEmoji=new Map<string,string[]>();
  for (const r of reactions) byEmoji.set(r.emoji,[...(byEmoji.get(r.emoji) || []),r.actor]);
  const names=(actors:string[])=>actors.map(a=>a===inbox.me?"You":nameOf(inbox,a)).join(", ");
  async function save(action:"react"|"edit"|"delete"|"save"|"pin",emoji?:string) {
    if (busy || !inbox) return;
    setBusy(true);setError("");
    try {
      const result=await chatFetch<{warning?:string}>("/api/chat/actions",{
        ...scope,message:id,action,...(emoji ? {emoji,active:!byEmoji.get(emoji)?.includes(inbox.me)} :
          action==="edit" ? {body} : action==="save"?{active:!saved}:action==="pin"?{active:!pinned}:{}),
      });
      if (result.warning) window.alert(result.warning);
      setPanel(null);reload();
    } catch(e) {setError(errorText(e));}
    finally {setBusy(false);}
  }
  const alert=error && <p role="alert" className="text-sm text-critical">{error}</p>;
  return <>
    {(byEmoji.size>0 || pinned) && <div className="col-span-full mt-1 flex flex-wrap items-center gap-1">
      {[...byEmoji].map(([emoji,actors])=>{
        const pressed=actors.includes(inbox.me);
        return <button key={emoji} aria-pressed={pressed} disabled={busy} title={names(actors)}
          aria-label={emoji+" · "+names(actors)} onClick={()=>save("react",emoji)}
          className={"inline-flex min-h-8 items-center gap-1 rounded-full border px-2 text-sm "+(pressed
            ? "border-brand-400 bg-brand-100 text-brand-900":"border-line bg-surface text-ink-muted")}>
          {emoji}<span className="text-xs">{actors.length}</span></button>;
      })}
      {pinned && <span className="inline-flex items-center gap-1 text-xs font-medium text-brand-700"><Pin size={13}/>Pinned</span>}
    </div>}
    <div role="group" aria-label="Message actions" className="col-start-2 row-start-1 flex items-center justify-end">
      <button disabled={busy} className={icon} aria-label="Add reaction" title="Add reaction" onClick={()=>setPanel("react")}><SmilePlus size={16}/></button>
      {reply && <button className={icon} aria-label="Reply" title="Reply" onClick={reply}><Reply size={16}/></button>}
      {thread && <button className={icon} aria-label={replies?replies+" "+(replies===1?"reply":"replies"):"Thread"} title="Thread" onClick={thread}><MessagesSquare size={16}/>{replies||null}</button>}
      {task && <button className={wideIcon} aria-label="Create task from message" title="Create task from message" onClick={task}><ListPlus size={17}/></button>}
      <button aria-label={saved?"Remove from saved":"Save for myself"} title={saved?"Remove from saved":"Save for myself"}
        aria-pressed={!!saved} disabled={busy} className={wideIcon+" aria-pressed:text-brand-700"} onClick={()=>save("save")}><Bookmark size={15} fill={saved?"currentColor":"none"}/></button>
      <button className={icon} aria-label="Message options" title="Message options" onClick={()=>{setCopied(false);setPanel("menu");}}><Ellipsis size={17}/></button>
    </div>
    {!panel && alert}
    {panel && <Dialog busy={busy} title={panel==="react" ? "React to message" : panel==="delete" ? "Delete this message?" :
      panel==="edit" ? "Edit message" : "Message options"} close={()=>{setPanel(null);setError("");}}>
      <div className="space-y-3">
        {panel==="react" ? <>
          {scope.ticket && <p className="text-xs text-ink-muted">Only FMG staff see reactions.</p>}
          <div className="grid grid-cols-6 gap-1">
            {emojiChoices.map(emoji=><button key={emoji} disabled={busy} aria-pressed={!!byEmoji.get(emoji)?.includes(inbox.me)}
              className="min-h-11 rounded-lg text-xl hover:bg-brand-50 aria-pressed:bg-brand-100" onClick={()=>save("react",emoji)}>{emoji}</button>)}
          </div>
          {[...byEmoji].map(([emoji,actors])=><p key={emoji} className="text-sm">{emoji} {names(actors)}</p>)}
        </> : panel==="menu" ? <>
          {task && <button className={secondary+" w-full"} onClick={()=>{setPanel(null);task();}}><ListPlus size={16}/>Create task from message</button>}
          <button className={secondary+" w-full"} disabled={busy} onClick={()=>save("pin")}><Pin size={16}/>{pinned?"Unpin from conversation":"Pin to conversation"}</button>
          <button className={secondary+" w-full"} disabled={busy} onClick={()=>save("save")}><Bookmark size={16}/>{saved?"Remove from saved":"Save for myself"}</button>
          <button className={secondary+" w-full"} onClick={async()=>{
            try {await navigator.clipboard.writeText(location.origin+permalink(scope,id));setCopied(true);}
            catch{setError("Could not copy the link. "+location.origin+permalink(scope,id));}
          }}><Link2 size={16}/>{copied?"Link copied":"Copy message link"}</button>
          <p className="text-xs leading-5 text-ink-muted">Pins are visible to everyone in this conversation. Only you see your saved list. A link never grants access.</p>
          {mine && !sage && <button className={secondary+" w-full"} onClick={()=>{setBody(text);setPanel("edit");}}><Pencil size={16}/> Edit message</button>}
          {mine && <button className={secondary+" w-full text-critical"} onClick={()=>setPanel("delete")}><Trash2 size={16}/> Delete message</button>}
        </> : <>
          {panel==="edit" ? <textarea className={field} aria-label="Edit message" autoFocus rows={4} maxLength={scope.ticket?4000:5000}
            value={body} onChange={e=>setBody(e.target.value)} disabled={busy}/> :
            <p className="text-sm leading-6">This permanently removes your message, its attachments and reactions for everyone. Other people’s replies stay in the conversation.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button disabled={busy} className={secondary} onClick={()=>setPanel(null)}>Cancel</button>
            {panel==="edit" ? <button className={primary} disabled={busy || !body.trim() || body.trim()===text} onClick={()=>save("edit")}>Save changes</button> :
              <button className={primary+" !bg-critical"} disabled={busy} onClick={()=>save("delete")}>Delete for everyone</button>}
          </div>
        </>}
        {alert}
      </div>
    </Dialog>}
  </>;
}
