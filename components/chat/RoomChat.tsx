"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, Hash, LockKeyhole, Send, Sparkles, X } from "lucide-react";
import { statusDetail } from "@/lib/chat";
import { command } from "@/lib/chatActions";
import { ProductMessage } from "./ChatProducts";
import { useChatTools } from "./useChatTools";
import { useTyping } from "./useTyping";
import { Attachments, useAttachments } from "./Attachments";
import MessageActions from "./MessageActions";
import { boardRequest, directPeer, mergeMessages, nameOf, roomTitle, timeOf, type ChatMessage, type Inbox, type Room } from "@/lib/chat";
import { chatFetch, useTeamChat } from "./TeamChatProvider";
import { Avatar, Back, Body, errorText, field, primary, secondary } from "./ui";

type Page = { messages: ChatMessage[]; older: boolean };
type Preview = { id: string; body: string };
type Props = { room: Room; inbox: Inbox; back: () => void; draft: string; changeDraft: (value: string) => void };

export default function RoomChat({ room, inbox, back, draft, changeDraft }: Props) {
  const { refresh } = useTeamChat();
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [older, setOlder] = useState(false);
  const [paging, setPaging] = useState(false);
  const [replyId, setReply] = useState<number | null>(null);
  const reply = replyId && items.find(m=>m.id===replyId) || null;
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const [below, setBelow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const feed = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const prepend = useRef<number | null>(null);
  const requestId = useRef<string | null>(null);
  const reading = useRef(0);
  const isBoard = room.kind === "board";
  const asking = isBoard && boardRequest(draft);
  const peer = inbox.people.find(p => p.id === directPeer(room, inbox.me));
  const title = roomTitle(room, inbox);
  const author = (m: ChatMessage) => m.sage ? "Sage" : nameOf(inbox, m.author);
  const latest = items.at(-1)?.id;
  const url = "/api/chat?room=" + room.id;
  const {typing,indicate}=useTyping(room,inbox);
  const tools=useChatTools(draft,edit,busy);
  const files=useAttachments({room:room.id},busy,()=>{requestId.current=null;},!asking);
  const applied=useRef<string>("");
  const revision=String(room.revision || 0)+"-"+attempt;
  const reload=()=>{setAttempt(a=>a+1);void refresh();};

  useEffect(() => {
    let live = true;
    const retry = () => setAttempt(a => a + 1);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const replace=revision!==applied.current;
    async function load() {
      const count=replace ? Math.max(60,items.length) : 60;
      const data=await chatFetch<Page>(url+"&size="+Math.min(500,count));
      while (live && data.older && data.messages.length<count) {
        const next=await chatFetch<Page>(url+"&before="+data.messages[0].id+"&size="+Math.min(500,count-data.messages.length));
        data.messages.unshift(...next.messages);data.older=next.older;
      }
      return data;
    }
    void load().then(data => {
      if (!live) return;
      // If we missed an entire window while offline, start from the latest
      // page so Earlier messages can still reach every intervening post.
      const gap = data.older && latest !== undefined && data.messages[0]?.id > latest;
      applied.current=revision;
      setItems(old => mergeMessages(gap || replace ? [] : old, data.messages));
      if (!loaded || gap || replace) setOlder(data.older);
      setLoaded(true); setFailed(false);
    }).catch(() => {
      if (!live) return;
      setFailed(true); timer = setTimeout(retry, 8000);
    });
    return () => { live = false; clearTimeout(timer); };
    // Refresh the whole loaded window only on revisions or manual retries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, room.last, revision]);

  const mark = useCallback(() => {
    if (!document.hasFocus() || document.hidden || !follow.current || !room.unread ||
        !latest || latest !== room.last || reading.current === latest) return;
    reading.current = latest;
    void refresh(room.id, latest).finally(() => { reading.current = 0; });
  }, [room, latest, refresh]);
  useEffect(() => {
    const el = feed.current;
    if (!el) return;
    if (prepend.current !== null) {
      el.scrollTop += el.scrollHeight - prepend.current; prepend.current = null;
    } else if (follow.current) el.scrollTop = el.scrollHeight;
    else if (latest) setBelow(true);
  }, [items, latest]);
  useEffect(() => {
    const tick = window.requestAnimationFrame(mark);
    window.addEventListener("focus", mark);
    return () => { window.cancelAnimationFrame(tick); window.removeEventListener("focus", mark); };
  }, [mark]);

  async function earlier() {
    setPaging(true); setError("");
    try {
      const data = await chatFetch<Page>(url + "&before=" + items[0].id);
      prepend.current = feed.current?.scrollHeight ?? null;
      setItems(old => mergeMessages(old, data.messages)); setOlder(data.older);
    } catch (e) { setError(errorText(e)); }
    finally { setPaging(false); }
  }
  function edit(value: string) {
    changeDraft(value); setPreview(null); requestId.current = null; setError("");
  }
  function target(message: ChatMessage | null) {
    setReply(message?.id ?? null); setPreview(null); requestId.current = null;
    composer.current?.focus();
  }
  async function send() {
    if (busy || (!draft.trim() && !files.has) || !loaded) return;
    indicate(false);
    if (tools.label) { tools.run(); return; }
    if (asking && files.has) {setError("Remove attachments before asking Sage.");return;}
    setBusy(true); setError("");
    const common = { room: room.id, replyTo: reply?.id ?? null };
    try {
      if (asking && !preview) {
        const result = await chatFetch<Preview>("/api/chat", {
          action: "preview", ...common, body: draft.trim().replace(/^@sage[\s,:]*/i, ""),
        });
        setPreview(result);
        return;
      }
      requestId.current ??= crypto.randomUUID();
      const uploaded=await files.upload(requestId.current);
      const { message } = await chatFetch<{ message: ChatMessage }>("/api/chat", preview
        ? { ...common, action: "postSage", requestId: preview.id }
        : { ...common, action: "send", requestId: requestId.current, body: draft, files:uploaded });
      follow.current = true; setBelow(false);
      setItems(old => mergeMessages(old, [message]));
      edit(""); files.clear(); setReply(null); void refresh();
      requestAnimationFrame(() => composer.current?.focus());
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  return <>
    <header className="flex items-center gap-2 border-b border-line px-3 py-3">
      <Back onClick={back} />
      {isBoard ? <Hash size={19} className="shrink-0 text-brand-600" /> : <LockKeyhole size={16} className="shrink-0 text-ink-muted" />}
      <div className="min-w-0">
        <h2 className="truncate font-semibold text-brand-900">{title}</h2>
        <p className="line-clamp-2 break-words text-xs text-ink-muted" title={room.description || undefined}>
          {isBoard ? "All FMG staff" + (room.description ? " · " + room.description : "")
            : room.kind === "group" ? "Private · " + room.members.map(id => nameOf(inbox,id)).join(", ")
            : "Private · " + statusDetail(peer)}
        </p>
      </div>
    </header>
    <div className="relative min-h-0 flex-1" {...files.drag}>
      <div ref={feed} role="log" aria-label="Messages" className="h-full space-y-5 overflow-y-auto p-4 [overflow-anchor:none] md:p-6"
        onScroll={e => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70;
          if (follow.current) { setBelow(false); mark(); }
        }}>
        {older && <button className={secondary} disabled={paging} onClick={earlier}>{paging ? "Loading…" : "Earlier messages"}</button>}
        {!loaded && !failed && <p className="text-sm text-ink-muted">Loading messages…</p>}
        {failed && <button className={secondary} onClick={() => setAttempt(a => a+1)}>Messages unavailable · Retry</button>}
        {loaded && !items.length && <div className="mx-auto max-w-sm py-10 text-center">
          <p className="font-semibold text-brand-800">{isBoard ? "Start a discussion" : "Start the conversation"}</p>
          <p className="mt-1 text-sm leading-6 text-ink-muted">{isBoard ? "Everyone on the team can read and reply here." : "Only the people in this conversation can read these messages."}</p>
        </div>}
        {items.map(m => {
          const parent = m.reply_to && items.find(entry => entry.id === m.reply_to);
          return <div key={m.id} className="flex items-start gap-3">
            <Avatar name={author(m)} sage={m.sage} />
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex flex-wrap items-center gap-x-2">
                <strong className="text-sm font-semibold text-brand-900">{author(m)}</strong>
                {m.sage && <span className="text-xs text-ink-muted">Requested by {nameOf(inbox,m.author)}</span>}
                <span className="text-xs text-ink-muted">{timeOf(m.created_at)}{m.edited_at && " · edited"}</span>
              </div>
              {m.reply_to && <p className="mb-1 truncate border-l-2 border-brand-200 pl-2 text-xs text-ink-muted">
                {parent ? author(parent) + " · " + parent.body : "Reply to an earlier message"}</p>}
              <ProductMessage text={m.body} />
              <Attachments files={m.files} message={m.id} scope={{room:room.id}}/>
              <MessageActions scope={{room:room.id}} id={m.id} author={m.author} text={m.body} reactions={m.reactions}
                sage={m.sage} task={()=>tools.startTask(m.body)} reply={()=>{if(!busy)target(m);}} reload={reload}/>
            </div>
          </div>;
        })}
      </div>
      {below && <button className={primary + " absolute bottom-2 left-1/2 -translate-x-1/2"} onClick={() => {
        if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
        follow.current=true; setBelow(false); mark();
      }}><ArrowDown size={15} /> Latest</button>}
    </div>
    {tools.dialog}
    <div className="max-h-[58dvh] shrink-0 space-y-2 overflow-y-auto border-t border-line p-3" {...files.drag}>
      {typing && <p role="status" className="text-xs font-medium text-brand-600">{typing}</p>}
      {files.tray}
      {reply && <div className="flex items-center gap-2 text-sm text-ink-muted">
        <span className="min-w-0 flex-1 truncate">Replying to {author(reply)} · {reply.body}</span>
        <button disabled={busy} onClick={() => target(null)} className="p-2" aria-label="Cancel reply"><X size={16}/></button>
      </div>}
      {error && <p className="text-sm text-critical" role="alert">{error}</p>}
      {preview ? <div className="space-y-3">
        <div className="max-h-[30dvh] space-y-2 overflow-y-auto rounded-xl bg-brand-50 p-4">
          <h3 className="text-sm font-semibold text-brand-800">Sage preview · Only you can see this</h3><Body text={preview.body} />
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy} onClick={send}><Sparkles size={16}/> Post as Sage</button>
          <button className={secondary} disabled={busy} onClick={() => { setPreview(null); setError(""); }}>Revise request</button>
          <button className={secondary} disabled={busy} onClick={() => edit("")}>Discard</button>
        </div>
      </div> : <>
        {asking && <p className="text-xs leading-5 text-brand-700">Private request · Sage uses the latest 15 board posts, any selected reply and approved Brain guidance. Review before posting.</p>}
        {!asking && <ProductMessage text={draft} preview/>}
        <textarea ref={composer} rows={2} className={field + " max-h-40 resize-y"} value={draft} disabled={busy}
          maxLength={5000} aria-label={asking ? "Request for Sage" : "Message"}
          placeholder={isBoard ? "Post to the team or start with @Sage" : "Write a private message"}
          onPaste={e=>{if (!asking && e.clipboardData.files.length){e.preventDefault();files.add(e.clipboardData.files);}}}
          onBlur={()=>indicate(false)}
          onChange={e => {edit(e.target.value);indicate(!!e.target.value.trim() && !command(e.target.value));}} onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia("(pointer: coarse)").matches) {
              e.preventDefault(); void send();
            }
          }} />
        <div className="flex flex-wrap items-center gap-1.5">
          {!asking && !tools.label && <>{files.button}{tools.tools}</>}
          {isBoard && !asking && !tools.label && !files.has && <button className={secondary} disabled={busy} onClick={() => {
            edit("@Sage " + draft); composer.current?.focus();
          }}><Sparkles size={16}/> Ask Sage</button>}
          <button className={primary+" ml-auto"} disabled={!loaded || busy || (!draft.trim() && !files.has) || (asking && !draft.replace(/^\s*@sage[\s,:]*/i,"").trim())} onClick={send}>
            <Send size={15}/> {busy ? (asking ? "Drafting…" : "Sending…") : tools.label || (asking ? "Preview reply" : isBoard ? "Post" : "Send")}
          </button>
        </div>
      </>}
    </div>
  </>;
}
