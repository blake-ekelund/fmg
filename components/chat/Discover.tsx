"use client";

import {useEffect,useRef,useState} from "react";
import {AtSign,Bookmark,FileText,FolderOpen,MessagesSquare,Pin,Search} from "lucide-react";
import {roomTitle,ticketName,timeOf,type Inbox,type Ticket} from "@/lib/chat";
import {views,type Hit,type View,type Destination} from "@/lib/chatDiscovery";
import {chatFetch} from "./TeamChatProvider";
import {Attachments} from "./Attachments";
import {Avatar,field,secondary} from "./ui";
import Dialog from "./Dialog";

const icons={search:Search,mentions:AtSign,threads:MessagesSquare,pins:Pin,saved:Bookmark,files:FolderOpen};
const options=Object.keys(views) as View[];
type Props={inbox:Inbox;tickets:Ticket[];go:(value:Destination)=>void};
type Page={hits:Hit[];more:boolean};
function Results({inbox,tickets,go,view,scope,author,q}:Props & {view:View;scope:string;author:string;q:string}){
  const [page,setPage]=useState<Page|null>(null);
  const [error,setError]=useState(false);
  const [loading,setLoading]=useState(false);
  const [retry,setRetry]=useState(0);
  const url="/api/chat/find";
  useEffect(()=>{
    let live=true;
    const timer=setTimeout(()=>{
      void chatFetch<Page>(url,{view,scope,author,q}).then(data=>{
        if(live)setPage(data);
      }).catch(()=>{if(live)setError(true);});
    },q?220:0);
    return ()=>{live=false;clearTimeout(timer);};
  },[view,scope,author,q,retry]);
  async function more(){
    const last=page?.hits.at(-1);
    if(!last || loading || !page)return;
    setLoading(true);
    try{
      const next=await chatFetch<Page>(url,{view,scope,author,q,before:last.created_at,key:last.key});
      setPage({hits:[...page.hits,...next.hits],more:next.more});
    }catch{setError(true);}finally{setLoading(false);}
  }
  if(error)return <button className={secondary} onClick={()=>{setError(false);setRetry(n=>n+1);}}>Retry search</button>;
  if(!page)return <p role="status" className="p-4 text-sm text-ink-muted">Looking up conversations…</p>;
  if(!page.hits.length)return <p role="status" className="rounded-xl bg-brand-50 p-5 text-sm text-ink-secondary">{
    q || author || scope ? "No matches. Try another phrase or clear a filter." :
    ({saved:"Choose the bookmark or select Save for myself in message options.",pins:"Open a message’s three dots and choose Pin to conversation.",
      mentions:"Messages that mention you will appear here.",threads:"Choose Thread on a message to start a discussion.",
      search:"No messages yet.",files:"Files shared in your chats and open tickets will appear here."})[view]}</p>;
  return <div className="max-h-[46dvh] divide-y divide-line overflow-y-auto">
    {page.hits.map(h=>{
      const room=inbox.rooms.find(r=>r.id===h.room);
      const ticket=tickets.find(t=>t.id===h.ticket);
      const from=room?roomTitle(room,inbox):ticket?"Support · "+ticketName(ticket):h.ticket?"Support":"Team conversation";
      const open=()=>go(h.room?{type:"room",id:h.room,focus:Number(h.key)}:{type:"ticket",id:h.ticket!,focus:h.key});
      const files=h.files.filter(f=>"path" in f);
      return <div key={h.key} className="py-2">
        <button className="flex w-full items-start gap-3 rounded-xl px-2 py-2 text-left hover:bg-brand-50" onClick={open}>
          <Avatar name={h.author} sage={h.author==="Sage"} photo={inbox.people.find(p=>p.id===h.actor)?.avatar}/>
          <span className="min-w-0 flex-1 text-sm">
            <span className="block truncate font-semibold text-brand-800">{from}</span>
            <span className="block text-xs leading-5 text-ink-muted">{h.author} · {timeOf(h.created_at)}{h.pinned?" · Pinned":""}{h.saved?" · Saved":""}</span>
            <span className="line-clamp-3 break-words text-ink">{h.body}</span>
            {h.files.map((f,i)=>(view!=="files" || "customer" in f) && <span key={i} className="flex items-center gap-1 text-xs text-brand-700"><FileText size={13}/>{f.name}</span>)}
          </span>
        </button>
        {view==="files" && <Attachments files={files} message={h.room?Number(h.key):h.key} scope={h.room?{room:h.room}:{ticket:h.ticket!}}/>}
      </div>;
    })}
    {page.more && <button onClick={more} disabled={loading} className={secondary}>{loading?"Loading…":"More results"}</button>}
  </div>;
}

export type SearchState={view:View;scope:string;author:string;q:string};
type DialogProps=Omit<Props,"go"> & {
  initial:SearchState;close:()=>void;go:(target:Destination,search:SearchState)=>void;
};

export default function Discover({inbox,tickets,go,initial,close}:DialogProps){
  const [view,setView]=useState<View>(initial.view);
  const [scope,setScope]=useState(initial.scope);
  const [author,setAuthor]=useState(initial.author);
  const [q,setQuery]=useState(initial.q);
  const searchField=useRef<HTMLInputElement>(null);
  useEffect(()=>{searchField.current?.focus();},[]);
  const count=inbox.rooms.reduce((a,r)=>a+(r.mentions||0),0);
  const tabs=<div className="grid grid-cols-3 gap-1">
    {options.map(v=>{
      const Icon=icons[v];
      return <button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)}
        className={"relative flex min-h-10 items-center justify-center gap-1 rounded-lg text-xs font-medium hover:bg-brand-100 "+
          (v===view?"bg-brand-700 text-white hover:bg-brand-800":"bg-brand-50 text-brand-800")}>
        <Icon size={14}/>{views[v]}
        {v==="mentions" && count>0 && <span title={count+" unread mentions"} className="absolute -right-0.5 -top-1 rounded-full bg-accent-300 px-1.5 text-[10px] text-brand-900">{count}</span>}
      </button>;
    })}
  </div>;
  return <Dialog wide title={view==="search"?"Search Chat":views[view]} close={close}>
      <div className="space-y-3">
        {tabs}
        <input ref={searchField} type="search" className={field} value={q} maxLength={160} onChange={e=>setQuery(e.target.value)}
          aria-label="Search chat history" placeholder="SKU, phrase, name or filename"/>
        <div className="grid grid-cols-2 gap-2">
          <select aria-label="In conversation" className={field+" !text-sm"} value={scope} onChange={e=>setScope(e.target.value)}>
            <option value="">All conversations</option>
            {scope && !inbox.rooms.some(r=>r.id===scope) && !tickets.some(t=>t.id===scope) &&
              <option value={scope}>Unavailable conversation</option>}
            {inbox.rooms.map(r=><option key={r.id} value={r.id}>{roomTitle(r,inbox)}</option>)}
            {tickets.map(t=><option key={t.id} value={t.id}>Support · {ticketName(t)}</option>)}
          </select>
          <select aria-label="Sent by" className={field+" !text-sm"} value={author} onChange={e=>setAuthor(e.target.value)}>
            <option value="">Anyone</option>
            {inbox.people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <p className="text-xs leading-5 text-ink-muted">{view==="saved"?"Only you can see this list. ":view==="pins"?"Visible to people in the original conversation. ":""}
          Select a message to open it in context.</p>
        <Results key={JSON.stringify([view,scope,author,q])} {...{view,scope,q,author,inbox,tickets}} go={v=>go(v,{view,scope,author,q})}/>
      </div>
    </Dialog>;
}
