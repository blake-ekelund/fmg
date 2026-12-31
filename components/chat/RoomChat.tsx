"use client";

import { useDraft } from "./useDraft";
import { useReadReceipts } from "./useReadReceipts";
import SageRecap from "./SageRecap";
import GroupSettings from "./GroupSettings";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, Hash, LockKeyhole, Send, Sparkles, X } from "lucide-react";
import { personalRoom,statusDetail } from "@/lib/chat";
import { useMentions } from "./Mentions";
import { useUser } from "@/components/UserContext";
import { canGenerate } from "@/lib/images/higgsfield";
import { projectCommand,suggestsProject } from "@/lib/chatProject";
import ProductProject from "./ProductProject";
import ProjectLink from "@/components/projects/ProjectLink";
import { useCatalog } from "./ChatProducts";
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
type Props = { room: Room; inbox: Inbox; back: () => void;
  paused?:boolean;thread?:number;openThread:(message?:number)=>void };

export default function RoomChat({ room, inbox, back,paused,thread,openThread }: Props) {
  const { refresh } = useTeamChat();
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [older, setOlder] = useState(false);
  const [paging, setPaging] = useState(false);
  const store=useDraft(inbox.me,"room:"+room.id+":"+(thread??"main"));
  const draft=store.text;
  const replyId=store.replyTo;
  const rosterChanged=room.kind==="group" && !!store.id && store.version!==room.groupVersion;
  const unread=new Set(room.unreadIds);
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
  useReadReceipts(feed,room,items,!paused);
  const isBoard = room.kind === "board";
  const {profile}=useUser();
  const {allowed}=useCatalog();
  const [project,setProject]=useState(false);
  const canProject=isBoard && allowed && canGenerate(profile?.access);
  const explicitProject=projectCommand(draft);
  const instruction=draft.trim().replace(/^(?:@sage[\s,:]*|\/project\s*)/i,"");
  const self=personalRoom(room,inbox.me);
  const located=useRef(false);
  const asking = isBoard && boardRequest(draft);
  const planning=explicitProject || (asking && canProject && suggestsProject(draft));
  const peer = inbox.people.find(p => p.id === directPeer(room, inbox.me));
  const title = roomTitle(room, inbox);
  const author = (m: ChatMessage) => m.sage ? "Sage" : nameOf(inbox, m.author);
  const latest = items.at(-1)?.id;
  const url = "/api/chat?room=" + room.id+(thread?"&thread="+thread:"");
  const mentions=useMentions(composer,draft,edit,busy,room);
  const {typing,indicate}=useTyping(room,inbox);
  const tools=useChatTools(draft,edit,busy);
  const files=useAttachments({room:room.id},busy,batch=>store.attach(batch,room.groupVersion),!asking,store.files());
  const applied=useRef<string>("");
  const revision=String(room.revision || 0)+"-"+attempt;
  const reload=()=>{setAttempt(a=>a+1);void refresh();};

  useEffect(() => {
    let live = true;
    const retry = () => setAttempt(a => a + 1);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const replace=!!thread || revision!==applied.current;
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

  useEffect(() => {
    const el = feed.current;
    if (!el) return;
    if (thread && !located.current && items.length) {
      located.current=true;
      el.querySelector('[data-message="'+thread+'"]')?.scrollIntoView({block:"center"});
      follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<70;
    } else if (prepend.current !== null) {
      el.scrollTop += el.scrollHeight - prepend.current; prepend.current = null;
    } else if (follow.current) el.scrollTop = el.scrollHeight;
    else if (latest) setBelow(true);
  }, [items, latest,thread]);
  // A narrow layout hides the parent while a thread is open. When it
  // reappears, keep following new posts only if it was already at the bottom.
  useEffect(()=>{
    const el=feed.current;
    if(!paused && el && follow.current)el.scrollTop=el.scrollHeight;
  },[paused]);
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
    store.edit(value,room.groupVersion); setPreview(null); setError("");
  }
  function target(message: ChatMessage | null) {
    store.target(message?.id,room.groupVersion); setPreview(null);
    composer.current?.focus();
  }
  async function send() {
    if (busy || rosterChanged || store.missingFiles || (!!replyId && !reply) || (!draft.trim() && !files.has) || !loaded) return;
    indicate(false);mentions.cancel();
    if(planning && !preview){
      if(!canProject){setError("Product projects require a team board and access to Products and AI Images.");return;}
      if(files.has){setError("Remove attachments first. Choose catalog references in the project.");return;}
      setProject(true);return;
    }
    if (tools.label) { tools.run(); return; }
    if (asking && files.has) {setError("Remove attachments before asking Sage.");return;}
    setBusy(true); setError("");
    const common = { room: room.id, replyTo: reply?.id ?? (thread?items[0]?.id:null),thread:!!thread };
    try {
      if (asking && !preview) {
        const result = await chatFetch<Preview>("/api/chat", {
          action: "preview", ...common, body: draft.trim().replace(/^@sage[\s,:]*/i, ""),
        });
        setPreview(result);
        return;
      }
      const uploaded=await files.upload(store.id);
      const { message } = await chatFetch<{ message: ChatMessage }>("/api/chat", preview
        ? { ...common, action: "postSage", requestId: preview.id }
        : { ...common, action: "send", requestId:store.id, body:draft, files:uploaded, groupVersion:room.groupVersion });
      follow.current = true; setBelow(false);
      setItems(old => mergeMessages(old, [message]));
      store.clear(store.id);setPreview(null);files.clear();void refresh();
      requestAnimationFrame(() => composer.current?.focus());
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  const byId=new Map(items.map(item=>[item.id,item]));
  const replyCount=new Map<number,number>();
  for(const m of items)if(m.reply_to)replyCount.set(m.reply_to,(replyCount.get(m.reply_to)??0)+1);

  return <>
    <header className="chat-heading glass-table-head flex items-center gap-2">
      {thread?<button type="button" className={secondary+" shrink-0"} title="Close thread" aria-label="Close thread" onClick={()=>openThread()}><X size={17}/></button>:<Back onClick={back} />}
      {!thread && (peer?<Avatar name={peer.name} photo={peer.avatar}/>:isBoard ? <Hash size={19} className="shrink-0 text-brand-600" /> : <LockKeyhole size={16} className="shrink-0 text-ink-muted" />)}
      <div className="min-w-0 flex-1">
        <h2 className="truncate font-semibold text-brand-900">{thread?"Thread · ":""}{title}</h2>
        <p className="line-clamp-2 break-words text-xs text-ink-muted" title={room.description || undefined}>
          {thread?"Replies stay in this thread":self?"Private · Only you":isBoard ? "All FMG staff" + (room.description ? " · " + room.description : "")
            : room.kind === "group" ? "Private · " + room.members.map(id => nameOf(inbox,id)).join(", ")
            : "Private · " + statusDetail(peer)}
        </p>
      </div>
      <SageRecap viewer={inbox.me} source={{kind:"room",id:room.id,thread}} disabled={!loaded || !items.length}
        label={thread?"Thread · "+title:title}/>
      {!thread && room.kind==="group" && <GroupSettings room={room} inbox={inbox} back={back}/>}
      {!thread && isBoard && <ProjectLink kind="board" target={room.id} compact />}
      {!thread && canProject && <button className={secondary+" shrink-0"} disabled={busy} title="Product project" aria-label="Product project" onClick={()=>setProject(true)}>
        <Sparkles size={15}/><span className="hidden lg:inline">Product brief</span></button>}
    </header>
    {!thread && !!room.unreadIds?.length && <div className="flex items-center justify-between gap-3 bg-brand-50 px-4 py-1 text-xs text-brand-800">
      <span>{room.unread} unread{room.mentions?" · "+room.mentions+" mentions":""}</span>
      <button type="button" className="min-h-8 font-semibold underline" onClick={()=>{
        const id=room.unreadIds![0];
        const bubble=feed.current?.querySelector('[data-message="'+id+'"]');
        if(bubble)bubble.scrollIntoView({block:"center"});else openThread(id);
      }}>Go to first unread</button>
    </div>}
    {canProject && project && <ProductProject inbox={inbox} room={room.id}
      instruction={instruction} context={reply?.body || (thread?items[0]?.body:"") || ""} close={()=>setProject(false)}/>}
    <div className="relative min-h-0 flex-1" {...files.drag}>
      <div ref={feed} role="log" aria-label={thread?"Thread messages":"Messages"} className="h-full space-y-5 overflow-y-auto p-4 [overflow-anchor:none] md:p-6"
        onScroll={e => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70;
          if (follow.current) { setBelow(false); }
        }}>
        {older && <button className={secondary} disabled={paging} onClick={earlier}>{paging ? "Loading…" : "Earlier messages"}</button>}
        {!loaded && !failed && <p className="text-sm text-ink-muted">Loading messages…</p>}
        {failed && <button className={secondary} onClick={() => setAttempt(a => a+1)}>Messages unavailable · Retry</button>}
        {loaded && !items.length && <div className="mx-auto max-w-sm py-10 text-center">
          <p className="font-semibold text-brand-800">{thread?"Message no longer available":self?"Your private chat":isBoard ? "Start a discussion" : "Start the conversation"}</p>
          {!thread && <p className="mt-1 text-sm leading-6 text-ink-muted">{self?"Keep notes, links, and files here. Only you can see them.":isBoard ? "Everyone on the team can read and reply here." : "Only the people in this conversation can read these messages."}</p>}
        </div>}
        {items.map((m,i) => {
          const parent = m.reply_to ? byId.get(m.reply_to) : undefined;
          if (!thread && m.thread_only && m.reply_to) {
            if(!unread.has(m.id) && items[i+1]?.thread_only && items[i+1].reply_to===m.reply_to)return null;
            return <button key={m.id} className="block w-full truncate rounded-lg bg-brand-50 px-3 py-2 text-left text-sm text-brand-800" onClick={()=>openThread(m.id)}>
              {unread.has(m.id) && <strong>Unread · </strong>}{m.mentions?.includes(inbox.me)?"@ You · ":""}{author(m)} replied in a thread · {parent?parent.body:"View discussion"}</button>;
          }
          return <div key={m.id} data-message={m.id} className={"flex items-start gap-3 "+(thread===m.id?"rounded-xl bg-brand-50 p-3":"")}>
            <Avatar name={author(m)} photo={inbox.people.find(p=>p.id===m.author)?.avatar} sage={m.sage} />
            <div className="@container/message grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1">
              <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 [overflow-wrap:anywhere]">
                <strong className="text-sm font-semibold text-brand-900">{author(m)}</strong>
                {unread.has(m.id) && <span className="text-xs font-medium text-brand-700">Unread</span>}
                {m.mentions?.includes(inbox.me) && <span className="rounded bg-accent-100 px-1.5 text-xs text-brand-900" title="Mentioned you">
                  <span className="hidden @sm/message:inline">Mentioned you</span><span className="@sm/message:hidden">@</span></span>}
                {m.sage && <span className="text-xs text-ink-muted">Requested by {nameOf(inbox,m.author)}</span>}
                <span title={timeOf(m.created_at)} className="text-xs text-ink-muted">
                  <span className="hidden @sm/message:inline">{timeOf(m.created_at)}</span>
                  <span className="@sm/message:hidden">{new Date(m.created_at).toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit"})}</span>
                  {m.edited_at && " · edited"}</span>
              </div>
              <div className="col-span-full min-w-0">
              {m.reply_to && <button type="button" className="mb-1 block max-w-full truncate border-l-2 border-brand-300 pl-2 text-left text-xs text-ink-muted hover:text-brand-800 hover:underline"
                title="Go to original message" disabled={!!thread && !parent} onClick={()=>{
                  const target=feed.current?.querySelector('[data-message="'+m.reply_to+'"]');
                  if(target)target.scrollIntoView({block:"center"});
                  else if(!thread && m.reply_to)openThread(m.reply_to);
                }}>
                {parent ? author(parent) + " · " + parent.body : "Reply to an earlier message"}</button>}
              <ProductMessage text={m.body} />
              <Attachments files={m.files} message={m.id} scope={{room:room.id}}/>
              </div>
              <MessageActions scope={{room:room.id}} id={m.id} author={m.author} text={m.body} reactions={m.reactions}
                saved={m.saved} pinned={m.pinned} thread={thread?undefined:()=>openThread(m.id)}
                replies={replyCount.get(m.id)??0}
                sage={m.sage} task={()=>tools.startTask(m.body)} reply={()=>{if(!busy)target(m);}} reload={reload}/>
            </div>
          </div>;
        })}
      </div>
      {below && <button className={primary + " absolute bottom-2 left-1/2 -translate-x-1/2"} onClick={() => {
        if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
        follow.current=true; setBelow(false);
      }}><ArrowDown size={15} /> Latest</button>}
    </div>
    {tools.dialog}
    <div className="chat-compose glass-table-foot max-h-[58dvh] shrink-0 space-y-2 overflow-y-auto p-3" hidden={!!thread && !items.length} {...files.drag}>
      {typing && <p role="status" className="text-xs font-medium text-brand-600">{typing}</p>}
      {files.tray}
      {rosterChanged && <p className="text-sm text-warning" role="alert">This group changed. Check the members before sending. <button className="underline" onClick={()=>store.review(room.groupVersion!)}>I’ve checked the group</button></p>}
      {store.missingFiles && <p className="text-sm" role="alert">Please reattach your files after reloading, or <button className="underline" onClick={()=>store.attach([])}>continue without files</button>.</p>}
      {!!replyId && !reply && loaded && <p className="text-sm" role="alert">The message you were replying to isn’t loaded. <button className="underline" onClick={()=>target(null)}>Remove reply link</button></p>}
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
        {planning ? <p className="text-xs leading-5 text-brand-700">Select a product to start a private project. This command won’t post to Chat.</p>
          : asking && <p className="text-xs leading-5 text-brand-700">Private request · Sage uses the latest 15 board posts, any selected reply and approved Brain guidance. Review before posting.</p>}
        {!asking && <ProductMessage text={draft} preview/>}
        {!asking && !self && mentions.menu}
        <textarea ref={composer} rows={2} className={field + " max-h-40 resize-y"} value={draft} disabled={busy}
          maxLength={5000} aria-label={asking ? "Request for Sage" : thread ? "Thread reply" : "Message"}
          placeholder={thread?"Reply in this thread":self?"Write a note to yourself":isBoard ? "Post to the team or start with @Sage" : "Write a private message"}
          onPaste={e=>{if (!asking && e.clipboardData.files.length){e.preventDefault();files.add(e.clipboardData.files);}}}
          onBlur={()=>indicate(false)}
          onChange={e => {mentions.change(e.target);indicate(!!e.target.value.trim() && !command(e.target.value));}} onKeyDown={e => {
            if(e.key==="Escape")mentions.cancel();
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia("(pointer: coarse)").matches) {
              e.preventDefault(); void send();
            }
          }} />
        <div className="flex flex-wrap items-center gap-1.5">
          {!planning && !asking && !tools.label && <>{files.button}{!self && mentions.button}{tools.tools}</>}
          {isBoard && !planning && !asking && !tools.label && !files.has && <button className={secondary} disabled={busy} onClick={() => {
            edit("@Sage " + draft); composer.current?.focus();
          }}><Sparkles size={16}/> Ask Sage</button>}
          <button className={primary+" ml-auto"} disabled={!loaded || busy || rosterChanged || store.missingFiles || (!!replyId && !reply) || (!draft.trim() && !files.has) || (asking && !draft.replace(/^\s*@sage[\s,:]*/i,"").trim())} onClick={send}>
            <Send size={15}/> {busy ? (asking ? "Drafting…" : "Sending…") : planning ? "Open project" : tools.label || (asking ? "Preview reply" : thread?"Reply in thread":isBoard ? "Post" : "Send")}
          </button>
        </div>
      </>}
    </div>
  </>;
}
