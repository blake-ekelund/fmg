"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCheck, ExternalLink, LockKeyhole, Send, StickyNote } from "lucide-react";
import { onSupportPing } from "@/lib/supportRealtime";
import { ticketName, timeOf, type Ticket } from "@/lib/chat";
import { chatFetch,useTeamChat } from "./TeamChatProvider";
import { useDraft } from "./useDraft";
import { useMentions } from "./Mentions";
import { Avatar } from "./ui";
import { useChatTools } from "./useChatTools";
import { Attachments,useAttachments } from "./Attachments";
import { ProductMessage } from "./ChatProducts";
import SageRecap from "./SageRecap";
import MessageActions from "./MessageActions";
import type { ChatFile,Reaction } from "@/lib/chatFiles";
import { Back, Body, errorText, field, primary, secondary } from "./ui";

type Entry = {
  pinned?:boolean;saved?:boolean;team_mentions?:string[];
  author_id?:string; team_files?:ChatFile[]; reactions?:Reaction[]; team_edited_at?:string;
  id: string; created_at: string; author_name?: string; content: string;
  role: "note" | "agent" | "assistant" | "system" | "user";
  attachments?: { url: string | null; name?: string }[];
};
type Thread = { conversation: {status: string;assigned_to:string|null;reply_version:number}; messages: Entry[] };

export function useTickets() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [failed, setFailed] = useState(false);
  const version = useRef(0);
  const reload = useCallback(async () => {
    if (document.hidden) return;
    const n = ++version.current;
    try {
      const next = await chatFetch<{ tickets: Ticket[] }>("/api/chat?tickets=1");
      if (n === version.current) { setTickets(next.tickets); setFailed(false); }
    } catch { if (n === version.current) setFailed(true); }
  }, []);

  useEffect(() => {
    const tick = () => { void reload(); };
    tick();
    const off = onSupportPing(tick);
    const timer = setInterval(tick, 15000);
    document.addEventListener("visibilitychange", tick);
    return () => { off(); clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [reload]);
  return { tickets, failed, reload };
}

export function supportStatus(ticket: Ticket) {
  return ticket.status === "needs_human" ? "Waiting" : ticket.status === "human" ? "In progress" : "With AI";
}

// Existing ticket and notes are the shared chat. Never copy customer content
// into boards or team rooms. Internal and customer text live in separate fields.
export default function SupportChat({ ticket, back, reload,focus }: {
  ticket: Ticket; back: () => void; reload: () => Promise<void>;focus?:string;
}) {
  const {inbox}=useTeamChat();
  const composer=useRef<HTMLTextAreaElement>(null);
  const located=useRef(false);
  const url = "/api/support/conversations/" + ticket.id;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [closed, setClosed] = useState(false);
  const [mode, setMode] = useState<"note" | "reply">("note");
  const [info,setInfo]=useState<Thread["conversation"]>();
  const [confirm, setConfirm] = useState<"reply" | "close" | "claim" | null>(null);
  const [reviewed,setReviewed]=useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const version = useRef(0);
  const note = mode === "note";
  const notes=useDraft(inbox?.me??null,"ticket:"+ticket.id+":note");
  const replies=useDraft(inbox?.me??null,"ticket:"+ticket.id+":reply");
  const draft=note?notes.text:replies.text;
  const owner=info?.assigned_to;
  const other=!!owner && owner!==inbox?.me;
  const ownerName=inbox?.people.find(p=>p.id===owner)?.name??"Another teammate";
  const changed=!!replies.id && info && replies.version!==info.reply_version;
  const editNote=(value:string)=>notes.edit(value);
  const tools=useChatTools(notes.text,editNote,busy,ticket.id);
  const mentions=useMentions(composer,notes.text,editNote,busy);
  const files=useAttachments({ticket:ticket.id},busy,notes.attach,note && !confirm && !closed,notes.files());
  function review(action:"reply"|"close"|"claim"){
    setError("");setReviewed(info?.reply_version);setConfirm(action);
  }

  const load = useCallback(async () => {
    if (document.hidden) return;
    const n = ++version.current;
    try {
      const data = await chatFetch<Thread>(url + "?teamView=1"+(focus?"&focus="+focus:""));
      if (n !== version.current) return;
      if (data.conversation.status === "closed") { setClosed(true); void reload(); return; }
      setInfo(data.conversation);
      setEntries(data.messages); setLoaded(true); setFailed(false);
    } catch { if (n === version.current) setFailed(true); }
  }, [url, reload,focus]);
  useEffect(() => {
    const tick = () => { void load(); };
    tick();
    const off = onSupportPing(ping => { if (!ping.conversationId || ping.conversationId === ticket.id) tick(); });
    const timer = setInterval(tick, 10000);
    document.addEventListener("visibilitychange", tick);
    return () => { off(); clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [load, ticket.id]);
  useEffect(() => {
    if(focus && !located.current && entries.length){
      located.current=true;follow.current=false;
      feed.current?.querySelector('[data-message="'+focus+'"]')?.scrollIntoView({block:"center"});
    }else if (follow.current && feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [entries,focus]);

  async function submit(action: "note" | "reply" | "close" | "claim") {
    if (busy || closed || !info || (action !== "note" && action !== confirm)) return;
    if(action!=="note" && reviewed!==info.reply_version){
      setConfirm(null);setError("The ticket changed. Review it again before continuing.");return;
    }
    if (action==="note" && tools.label) {tools.run();return;}
    setBusy(true); setError("");
    try {
      const data=action==="note"?
        {action,text:notes.text.trim(),requestId:notes.id,files:await files.upload(notes.id)}:
        action==="reply"?{action,text:replies.text.trim(),requestId:replies.id}:
        action==="claim"?{action,...(owner?{takeFrom:owner}:{})}:{action:"status",status:"closed"};
      await chatFetch(url,{...data,teamView:true,version:info.reply_version});
      if(action==="note"){files.clear();mentions.cancel();notes.clear(notes.id);}
      if(action==="reply")replies.clear(replies.id);
      setConfirm(null);
      if(action==="close"){setClosed(true);await reload();back();return;}
      if(action!=="claim")setMode("note");
      follow.current=true;
      await Promise.all([load(),reload()]);
    } catch(e) {
      setConfirm(null);setError(errorText(e));await Promise.all([load(),reload()]);
    } finally { setBusy(false); }
  }

  return <>
    <header className="chat-heading glass-table-head flex flex-wrap items-center gap-2">
      <Back onClick={back} />
      <div className="min-w-0 flex-[1_1_13rem]">
        <h2 className="truncate font-semibold">{ticketName(ticket)}</h2>
        <p className="text-xs text-ink-muted">{ticket.store === "ni" ? "Natural Inspirations" : "Sassy + Co"} · {supportStatus(ticket)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
      {inbox && <SageRecap viewer={inbox.me} source={{kind:"ticket",id:ticket.id}} label="Support ticket"
        disabled={!loaded || closed || busy || failed}/>}
      <Link href={"/customer-service?open=" + ticket.id} className={secondary} title="Open the full customer service ticket">
        Full ticket <ExternalLink size={14} />
      </Link>
      {info && info.status!=="closed" && (other || !owner) && <button disabled={busy || failed} className={secondary}
        onClick={()=>review("claim")}>{other?"Take over from "+ownerName:"Claim ticket"}</button>}
      <button disabled={busy || !loaded || closed || other || failed} className={secondary} onClick={() => review("close")}>
        <CheckCheck size={16} /> Close ticket
      </button>
      </div>
    </header>
    <div ref={feed} {...files.drag} onScroll={e => { const el=e.currentTarget; follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<70; }}
      className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" role="log" aria-label="Ticket messages">
      {!loaded && !failed && <p>Loading ticket…</p>}
      {focus && loaded && !entries.some(m=>m.id===focus) && <p>That message is no longer available.</p>}
      {entries.map(m => <div key={m.id} data-message={m.id} className={(m.role === "note" ? "rounded-xl bg-accent-50 p-3" : "px-3 py-1")+(m.id===focus?" rounded-xl ring-2 ring-brand-400":"")}>
        <div className="@container/message grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1">
        <div className="flex min-h-8 flex-wrap items-center gap-x-2 text-sm font-semibold text-brand-800 [overflow-wrap:anywhere]">
          {(m.role==="note" || m.role==="agent") && m.author_id && <Avatar name={m.author_name||"Team"} photo={inbox?.people.find(p=>p.id===m.author_id)?.avatar}/>}
          {m.role === "note" && <><LockKeyhole size={14}/> Team only · </>}
          {inbox && m.team_mentions?.includes(inbox.me) && <span className="text-xs">Mentioned you</span>}
          {m.role === "user" ? ticket.name || "Customer" : m.role === "assistant" ? "Store assistant" :
            m.role === "system" ? "Ticket update" : m.author_name || "Team member"}
          <span className="text-xs font-normal text-ink-muted">{timeOf(m.created_at)}{m.team_edited_at && " · edited"}</span>
        </div>
        <div className="col-span-full min-w-0">
        {m.role==="note" ? <><ProductMessage text={m.content || ""}/>
          <Attachments files={m.team_files} message={m.id} scope={{ticket:ticket.id}}/></> : <Body text={m.content || ""} />}
        {m.attachments?.map((a,i) => a.url?.startsWith("https://") && <a key={i} href={a.url} target="_blank" rel="noreferrer"
          className="block break-words text-sm text-brand-600 underline">{a.name || "View photo"}</a>)}
        </div>
        <MessageActions id={m.id} scope={{ticket:ticket.id}} text={m.content || ""} author={m.role==="note"?m.author_id:undefined}
          saved={m.saved} pinned={m.pinned} reactions={m.reactions} task={()=>tools.startTask("Follow up on support ticket")} reload={()=>void load()}/>
        </div>
      </div>)}
    </div>
    {tools.dialog}
    <div className="chat-compose glass-table-foot max-h-[53dvh] shrink-0 space-y-2 overflow-y-auto p-3" {...files.drag}>
      {failed && <button className={secondary} onClick={() => void load()}>Ticket unavailable · Retry</button>}
      {error && <p className="text-sm text-critical" role="alert">{error}</p>}
      {note && notes.missingFiles && <p role="alert" className="text-sm">Please reattach your files after reloading, or <button className="underline" onClick={()=>notes.attach([])}>continue without files</button>.</p>}
      {other && <p className="text-sm">{ownerName} is handling this ticket. You can still leave a team note.</p>}
      {closed ? <p>Ticket closed.</p> : confirm ? <div className="space-y-2">
        <p className="text-sm font-semibold">{confirm==="claim" ? (other?"Take responsibility for this ticket from "+ownerName+"?":"Assign this ticket to yourself and pause AI replies?") : confirm === "close" ? "Close this ticket for the whole team?" : "Send this reply to the customer and take the conversation?"}</p>
        {confirm === "reply" && <div className="max-h-28 overflow-y-auto"><Body text={replies.text} /></div>}
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy} onClick={() => submit(confirm)}>{confirm==="claim"?"Confirm assignment":confirm === "close" ? "Confirm close" : "Send to customer"}</button>
          <button className={secondary} disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
        </div>
      </div> : <>
        <div className="flex flex-wrap gap-1">
          <button disabled={busy} aria-pressed={note} className={note ? primary : secondary} onClick={() => setMode("note")}><StickyNote size={15} /> Team note{notes.text || notes.attached?" · Draft":""}</button>
          <button disabled={busy} aria-pressed={!note} className={!note ? primary : secondary} onClick={() => setMode("reply")}>Customer reply{replies.text?" · Draft":""}</button>
        </div>
        {!note && changed && <p role="alert" className="text-sm text-amber-800">This ticket changed while you were writing. Your reply is saved here. {!other && <button type="button" className="underline" onClick={()=>replies.review(info.reply_version)}>I’ve reviewed the latest conversation</button>}</p>}
        {note && <>{files.tray}<ProductMessage text={draft} preview/>{mentions.menu}</>}
        <textarea ref={composer} className={field + (note ? " chat-note" : "")} rows={2} maxLength={4000} value={draft} disabled={busy || !loaded}
          aria-label={note ? "Private team note" : "Reply to customer"} placeholder={note ? "Only FMG staff will see this note" : "Write a customer-facing reply"}
          onPaste={e=>{if (note && e.clipboardData.files.length){e.preventDefault();files.add(e.clipboardData.files);}}}
          onChange={e => note ? mentions.change(e.target) : replies.edit(e.target.value,info?.reply_version)} />
        <div className="flex flex-wrap items-center gap-1.5">
          {note ? !tools.label && <>{files.button}{mentions.button}{tools.tools}</> :
            <span className="text-xs text-ink-muted">Customer-facing · Review before sending</span>}
          <button className={primary+" ml-auto"} disabled={busy || (note?notes.missingFiles:other || !!changed) || (!draft.trim() && !(note && files.has)) || !loaded || failed}
            onClick={() => note ? submit("note") : review("reply")}><Send size={14} />{note ? tools.label || "Add team note" : "Review reply"}</button>
        </div>
      </>}
    </div>
  </>;
}
