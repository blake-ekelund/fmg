"use client";

import {useEffect, useState, type ReactNode} from "react";
import Link from "next/link";
import clsx from "clsx";
import {AtSign, ChevronDown, ChevronRight, Hash, Headphones, LockKeyhole, MessagesSquare, Plus, Search, Star, Users, type LucideIcon} from "lucide-react";
import {nameOf,personalRoom,statusOf,statusDetail,type Inbox,type Ticket} from "@/lib/chat";
import {favoriteKey,filterRail,railItems,readFavorites,type ChatFilter,type RailItem} from "@/lib/chatRail";
import type {Destination,View} from "@/lib/chatDiscovery";
import {supportStatus} from "./SupportChat";
import {Avatar,secondary} from "./ui";
import MyStatus from "./MyStatus";

type Props={
  inbox:Inbox; tickets:Ticket[]|null; failed:boolean; reload:()=>Promise<void>;
  active?:string; sage:boolean; hidden:boolean; starting:boolean; error:string;
  go:(v:Destination)=>void; direct:(id:string)=>void; openSage:()=>void;
  create:(kind:"board"|"group")=>void; find:(view:View,q:string)=>void;
};
const row="chat-row flex w-full min-h-10 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-sm text-ink-secondary";
const heading="chat-label flex items-center gap-1.5 font-semibold text-brand-800";

function Section({title,Icon,count,attention,children,tools,forceOpen}:{
  title:string;Icon:LucideIcon;count:number;attention:number;children:ReactNode;tools?:ReactNode;forceOpen:boolean;
}){
  const [folded,setFolded]=useState(false);
  const open=forceOpen || !folded;
  const Chevron=open?ChevronDown:ChevronRight;
  return <section aria-label={title}>
    <div className="flex items-center justify-between gap-1">
      <button type="button" className={heading+" chat-row min-h-10 min-w-0 flex-1 rounded-lg px-1.5"}
        aria-expanded={open} aria-label={title} disabled={forceOpen} onClick={()=>setFolded(!folded)}>
        <Chevron size={14}/><Icon size={15}/><span className="truncate">{title}</span>
        <span className="text-xs font-medium tracking-normal text-ink-muted">{count}</span>
        {!open && attention>0 && <span aria-label="Needs attention" className="ml-auto size-2 shrink-0 rounded-full bg-brand-600"/>}
      </button>
      {tools}
    </div>
    {open && children}
  </section>;
}

export default function ConversationRail({inbox,tickets,failed,reload,active,sage,hidden,starting,error,
  go,direct,openSage,create,find}:Props) {
  const [search,setSearch]=useState("");
  const [filter,setFilter]=useState<ChatFilter>("all");
  const [showAll,setShowAll]=useState(false);
  const key=favoriteKey(inbox.me);
  const [favorites,setFavorites]=useState(()=>{
    try{return readFavorites(localStorage.getItem(key));}catch{return new Set<string>();}
  });
  const [temporary,setTemporary]=useState(false);
  useEffect(()=>{
    const sync=(e:StorageEvent)=>{if(e.key===key || e.key===null)setFavorites(readFavorites(e.newValue));};
    window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[key]);
  function toggleFavorite(id:string){
    const next=new Set(favorites);
    if(next.has(id))next.delete(id);else next.add(id);
    setFavorites(next);
    try{localStorage.setItem(key,JSON.stringify([...next]));setTemporary(false);}catch{setTemporary(true);}
  }
  const all=railItems(inbox,tickets??[]);
  const results=filterRail(all,filter,search,favorites);
  const browsing=filter==="all" && !search.trim();
  const support=results.filter(item=>item.section==="support");
  const boards=results.filter(item=>item.section==="board");
  const groups=results.filter(item=>item.section==="group");
  const dms=results.filter(item=>item.section==="direct");
  const online=dms.filter(item=>item.person && statusOf(item.person)==="Online").length;
  const unread=all.filter(item=>item.unread>0).length;
  const mentions=all.reduce((n,item)=>n+item.mentions,0);
  const currentSelf=inbox.rooms.some(r=>r.id===active && personalRoom(r,inbox.me));
  const waiting=support.filter(({ticket:t})=>t && (t.agent_unread || t.status==="needs_human")).length;
  const filters:[ChatFilter,string,number?][]=[["all","All"],["unread","Unread",unread],["mentions","Mentions",mentions],["favorites","Favorites"]];
  const open=(item:RailItem)=>{
    if(item.ticket)go({type:"ticket",id:item.ticket.id});
    else if(item.key==="sage")openSage();
    else if(item.room)go({type:"room",id:item.room.id});
    else if(item.person)direct(item.person.id);
  };
  function renderItem(item:RailItem){
    const {ticket,room,person,title}=item;
    const assistant=item.key==="sage";
    const selected=assistant?sage:!!active && (room?.id===active || ticket?.id===active);
    const favorite=favorites.has(item.key);
    const starLabel=(favorite?"Remove ":"Add ")+title+(favorite?" from favorites":" to favorites");
    const status=ticket?[ticket.store==="ni"?"NI":"Sassy",supportStatus(ticket),
      ticket.assigned_to?nameOf(inbox,ticket.assigned_to):null].filter(Boolean).join(" · "):
      person && (person.note || person.returnOn)?statusDetail(person):"";
    return <div key={item.key} className={clsx("chat-entry flex items-center rounded-xl",selected && "chat-selected")}>
      <button type="button" className={clsx(row,"min-w-0 flex-1 !pr-1",item.unread>0 && "font-semibold")}
        aria-current={selected?"true":undefined} aria-label={assistant?"Message Sage":undefined}
        disabled={starting && !!person && !room} onClick={()=>open(item)}>
        {assistant?<Avatar name="Sage" sage/>:person?<Avatar name={person.name} photo={person.avatar} status={statusOf(person)}/>:
          item.section==="board"?<Hash size={16} className="shrink-0"/>:item.section==="group"?<Users size={16} className="shrink-0"/>:null}
        <span className="min-w-0 flex-1">
          <span className="block truncate" title={title}>{title}</span>
          {status && <span className="block truncate text-xs font-normal text-ink-muted" title={status}>{status}</span>}
          {ticket?.name && ticket.subject && <span className="block truncate text-xs text-ink-muted">{ticket.subject}</span>}
        </span>
        {assistant && <LockKeyhole size={13} aria-label="Private"/>}
        {ticket && (ticket.status==="needs_human" || ticket.agent_unread) && <span aria-label="Needs attention" className="size-2 shrink-0 rounded-full bg-warning"/>}
        {item.mentions>0 && <AtSign size={14} className="shrink-0 text-brand-700" aria-label={item.mentions+" unread mentions"}/>}
        {item.unread>0?<span className="rounded-full bg-brand-700 px-2 py-0.5 text-xs font-medium text-white">{item.unread}</span>:
          person && !status && <span className="text-xs text-ink-muted">{statusOf(person)}</span>}
      </button>
      <button type="button" className="chat-star" aria-pressed={favorite} aria-label={starLabel} title={starLabel}
        onClick={()=>toggleFavorite(item.key)}><Star size={15} fill={favorite?"currentColor":"none"}/></button>
    </div>;
  }
  const newButton=(kind:"board"|"group")=><button className="chat-row grid size-10 shrink-0 place-items-center rounded-lg text-brand-700"
    aria-label={"New "+kind} title={"New "+kind} onClick={()=>create(kind)}><Plus size={17}/></button>;
  return <aside aria-label="Conversations"
    className={clsx("glass-card chat-rail min-h-0 w-full shrink-0 flex-col overflow-hidden md:flex md:w-[20rem] xl:w-[22rem]",hidden?"hidden":"flex")}>
    <div className="chat-rail-top shrink-0 space-y-2 p-3">
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-brand-700"/>
        <input type="search" aria-label="Filter conversations" value={search} maxLength={160}
          onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{
            if(e.key==="Enter" && !e.nativeEvent.isComposing){e.preventDefault();find(filter==="mentions"?"mentions":"search",search);}
          }} placeholder="Find a chat or message" className="glass-input w-full pl-9 pr-3 placeholder:text-ink-muted"/>
      </div>
      <div className="chat-filters" role="group" aria-label="Filter chat list">
        {filters.map(([key,label,total])=><button type="button" key={key} aria-pressed={key===filter}
          aria-label={key==="mentions"?"Unread mentions":label} title={key==="mentions"?"Chats that mention you":label}
          onClick={()=>setFilter(key)}>{key==="favorites"?<Star size={15} fill={filter===key?"currentColor":"none"}/>:label}
          {!!total && <span>{total>99?"99+":total}</span>}</button>)}
      </div>
      <button type="button" onClick={()=>find(filter==="mentions"?"mentions":"search",search)}
        className="chat-row flex w-full min-h-8 items-center gap-2 rounded-lg px-2 text-left text-xs font-medium text-brand-700">
        <Search size={14} className="shrink-0"/><span className="truncate">{search.trim()?(filter==="mentions"?"Search mentions for “":"Search messages for “")+search.trim()+"”":
          filter==="mentions"?"View all mentions":"Search messages & tools"}</span>
        <kbd className="ml-auto hidden rounded border border-line px-1.5 text-ink-muted md:block">/</kbd>
      </button>
    </div>
    <div className="chat-list min-h-0 flex-1 space-y-2 overflow-y-auto px-2.5 pb-4 pt-1">
      {error && <p role="alert" className="text-sm text-critical">{error}</p>}
      {temporary && <p role="status" className="text-xs text-ink-muted">Browser storage is unavailable. Stars are temporary.</p>}
      {filter==="favorites" && <p className="px-2 py-1 text-xs text-ink-muted">Your starred chats on this browser.</p>}
      {!browsing && !results.length && <div role="status" className="space-y-2 px-3 py-5 text-center text-sm text-ink-secondary">
        <p>{search.trim()?"No matching conversations.":filter==="unread"?"You’re caught up on team chats.":
          filter==="mentions"?"No unread mentions.":"Star a chat to keep it here."}</p>
        <button className={secondary} onClick={()=>{setFilter("all");setSearch("");}}>Show all chats</button>
      </div>}
      {(browsing || support.length>0) && <Section title="Support" Icon={Headphones} count={support.length}
        attention={waiting} forceOpen={!browsing} tools={<Link href="/customer-service" className="px-2 py-2 text-xs font-medium text-brand-700 hover:underline">Inbox</Link>}>
        {failed?<button onClick={()=>void reload()} className={secondary}>Retry tickets</button>:!support.length &&
          <p className="px-2 py-1 text-xs text-ink-muted">{tickets?"No open tickets":"Checking…"}</p>}
        {(showAll || !browsing?support:support.slice(0,3)).map(renderItem)}
        {browsing && support.length>3 && <button className="chat-row min-h-9 rounded-lg px-2 text-xs font-medium text-brand-700"
          onClick={()=>setShowAll(!showAll)}>{showAll?"Show fewer tickets":"Show all "+support.length+" tickets"+(waiting>3?" · "+waiting+" need attention":"")}</button>}
      </Section>}
      {(browsing || boards.length>0) && <Section title="Message boards" Icon={Hash} count={boards.length} attention={boards.filter(i=>i.unread).length}
        forceOpen={!browsing} tools={newButton("board")}>{boards.map(renderItem)}</Section>}
      {(browsing || groups.length>0) && <Section title="Private groups" Icon={LockKeyhole} count={groups.length} attention={groups.filter(i=>i.unread).length}
        forceOpen={!browsing} tools={newButton("group")}>{groups.map(renderItem)}</Section>}
      {(browsing || dms.length>0) && <Section title="Direct messages" Icon={MessagesSquare} count={dms.length} attention={dms.filter(i=>i.unread).length}
        forceOpen={!browsing} tools={<span className="whitespace-nowrap px-1 text-xs text-ink-muted">{online} online</span>}>{dms.map(renderItem)}</Section>}
      <section className="space-y-1 border-t border-brand-900/10 pt-3">
        <h2 className={heading+" px-2"}>How you appear to the team</h2>
        <MyStatus me={inbox.people.find(p=>p.id===inbox.me)} openChat={()=>direct(inbox.me)} active={currentSelf} busy={starting}/>
      </section>
    </div>
  </aside>;
}
