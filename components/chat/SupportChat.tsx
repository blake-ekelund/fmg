"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCheck, ExternalLink, LockKeyhole, Send, StickyNote } from "lucide-react";
import { onSupportPing } from "@/lib/supportRealtime";
import { ticketName, timeOf, type Ticket } from "@/lib/chat";
import { chatFetch,useTeamChat } from "./TeamChatProvider";
import { useMentions } from "./Mentions";
import { Avatar } from "./ui";
import { useChatTools } from "./useChatTools";
import { Attachments,useAttachments } from "./Attachments";
import { ProductMessage } from "./ChatProducts";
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
type Thread = { conversation: {status: string}; messages: Entry[] };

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
  const [drafts, setDrafts] = useState({ note: "", reply: "" });
  const [confirm, setConfirm] = useState<"reply" | "close" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const version = useRef(0);
  const draft = drafts[mode];
  const note = mode === "note";
  const requestId=useRef<string | null>(null);
  function editNote(value:string) {
    requestId.current=null;
    setDrafts(old=>({...old,note:value}));
  }
  const tools=useChatTools(drafts.note,editNote,busy,ticket.id);
  const mentions=useMentions(composer,drafts.note,editNote,busy);
  const files=useAttachments({ticket:ticket.id},busy,()=>{requestId.current=null;},note && !confirm && !closed);

  const load = useCallback(async () => {
    if (document.hidden) return;
    const n = ++version.current;
    try {
      const data = await chatFetch<Thread>(url + "?teamView=1"+(focus?"&focus="+focus:""));
      if (n !== version.current) return;
      if (data.conversation.status === "closed") { setClosed(true); void reload(); return; }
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

  async function submit(action: "note" | "reply" | "close") {
    if (busy || closed || (action !== "note" && action !== confirm)) return;
    if (action==="note" && tools.label) {tools.run();return;}
    setBusy(true); setError("");
    try {
      if (action==="note") requestId.current??=crypto.randomUUID();
      const attachmentData=action==="note" ? {requestId:requestId.current,files:await files.upload(requestId.current!)} : {};
      await chatFetch(url, action === "close" ? { teamView: true, action: "status", status: "closed" }
        : { teamView: true, action, text: drafts[action].trim(),...attachmentData });
      if (action==="note") {files.clear();mentions.cancel();requestId.current=null;}
      setConfirm(null);
      if (action === "close") { setClosed(true); await reload(); back(); return; }
      setDrafts(d => ({ ...d, [action]: "" })); setMode("note"); follow.current = true;
      await Promise.all([load(), reload()]);
    } catch (e) { setError(errorText(e)); void reload(); }
    finally { setBusy(false); }
  }

  return <>
    <header className="chat-heading glass-table-head flex flex-wrap items-center gap-2">
      <Back onClick={back} />
      <div className="min-w-0 flex-[1_1_13rem]">
        <h2 className="truncate font-semibold">{ticketName(ticket)}</h2>
        <p className="text-xs text-ink-muted">{ticket.store === "ni" ? "Natural Inspirations" : "Sassy + Co"} · {supportStatus(ticket)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
      <Link href={"/customer-service?open=" + ticket.id} className={secondary} title="Open the full customer service ticket">
        Full ticket <ExternalLink size={14} />
      </Link>
      <button disabled={busy || !loaded || closed} className={secondary} onClick={() => setConfirm("close")}>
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
      {closed ? <p>Ticket closed.</p> : confirm ? <div className="space-y-2">
        <p className="text-sm font-semibold">{confirm === "close" ? "Close this ticket for the whole team?" : "Send this reply to the customer and take the conversation?"}</p>
        {confirm === "reply" && <div className="max-h-28 overflow-y-auto"><Body text={drafts.reply} /></div>}
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy} onClick={() => submit(confirm)}>{confirm === "close" ? "Confirm close" : "Send to customer"}</button>
          <button className={secondary} disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
        </div>
      </div> : <>
        <div className="flex flex-wrap gap-1">
          <button disabled={busy} aria-pressed={note} className={note ? primary : secondary} onClick={() => setMode("note")}><StickyNote size={15} /> Team note</button>
          <button disabled={busy} aria-pressed={!note} className={!note ? primary : secondary} onClick={() => setMode("reply")}>Customer reply</button>
        </div>
        {note && <>{files.tray}<ProductMessage text={draft} preview/>{mentions.menu}</>}
        <textarea ref={composer} className={field + (note ? " chat-note" : "")} rows={2} maxLength={4000} value={draft} disabled={busy || !loaded}
          aria-label={note ? "Private team note" : "Reply to customer"} placeholder={note ? "Only FMG staff will see this note" : "Write a customer-facing reply"}
          onPaste={e=>{if (note && e.clipboardData.files.length){e.preventDefault();files.add(e.clipboardData.files);}}}
          onChange={e => note ? mentions.change(e.target) : setDrafts({ ...drafts, reply: e.target.value })} />
        <div className="flex flex-wrap items-center gap-1.5">
          {note ? !tools.label && <>{files.button}{mentions.button}{tools.tools}</> :
            <span className="text-xs text-ink-muted">Customer-facing · Review before sending</span>}
          <button className={primary+" ml-auto"} disabled={busy || (!draft.trim() && !(note && files.has)) || !loaded || failed}
            onClick={() => note ? submit("note") : setConfirm("reply")}><Send size={14} />{note ? tools.label || "Add team note" : "Review reply"}</button>
        </div>
      </>}
    </div>
  </>;
}
