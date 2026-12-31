"use client";

import { useEffect, useState } from "react";
import ConversationRail from "@/components/chat/ConversationRail";
import { ArrowLeft, Hash, MessagesSquare, Sparkles, Users, X } from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import { useUser } from "@/components/UserContext";
import { chatFetch, useTeamChat } from "@/components/chat/TeamChatProvider";
import RoomChat from "@/components/chat/RoomChat";
import { ChatCatalog } from "@/components/chat/ChatProducts";
import HelpAssistant from "@/components/HelpAssistant";
import Discover, { type SearchState } from "@/components/chat/Discover";
import {destination,type Destination} from "@/lib/chatDiscovery";
import SupportChat, { useTickets } from "@/components/chat/SupportChat";
import { Avatar, Back, errorText, field, primary, secondary } from "@/components/chat/ui";
import { directPeer, statusOf, type Inbox } from "@/lib/chat";
import { useFragrance } from "@/components/dashboard/DashboardHero";
import FragranceArt from "@/components/dashboard/FragranceArt";
import "./chat.css";

type Selection = Destination | {type:"sage"} | { type: "new"; kind: "board" | "group" } | null;
const row = "chat-row flex w-full min-h-10 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-sm text-ink-secondary";

function NewRoom({ kind, inbox, open, back }: {
  kind: "group" | "board"; inbox: Inbox; open: (id: string) => void; back: () => void;
}) {
  const board = kind === "board";
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  async function create() {
    setBusy(true); setError("");
    try {
      const result = await chatFetch<{ id: string }>("/api/chat", { action: "create", kind, title, description, members, requestId });
      open(result.id);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  return <div className="min-h-0 flex-1 overflow-y-auto">
    <div className="chat-heading glass-table-head flex items-center gap-2"><Back onClick={back}/><h2>{board ? "Create a message board" : "New private group"}</h2></div>
    <div className="mx-auto max-w-lg space-y-5 px-5 py-6">
      <p className="rounded-xl bg-brand-50 p-4 text-sm leading-6 text-brand-800">
        {board ? "Everyone on the FMG team can read and post here. You can ask Sage to contribute."
          : "Only you and the people you select can read this group. Choose at least two teammates. As owner, you can rename this group, change members or transfer ownership later."}
      </p>
      <label className="block text-sm font-medium">{board ? "Board name" : "Group name"}
        <input maxLength={72} className={field + " mt-2"} value={title} onChange={e => setTitle(e.target.value)} />
      </label>
      {board ? <label className="block text-sm font-medium">Description (optional)
        <textarea rows={3} maxLength={240} className={field + " mt-2"} value={description} onChange={e => setDescription(e.target.value)} />
      </label> : <fieldset>
        <legend className="mb-2 text-sm font-medium">Members · You and {members.length} selected</legend>
        {inbox.people.filter(p => p.id !== inbox.me).map(p => <label key={p.id} className={row}>
          <input type="checkbox" className="size-4" checked={members.includes(p.id)}
            onChange={e => setMembers(e.target.checked ? [...members, p.id] : members.filter(id => id !== p.id))} />
          <Avatar name={p.name} photo={p.avatar} status={statusOf(p)} /> {p.name}
        </label>)}
      </fieldset>}
      {error && <div role="alert" className="text-sm text-critical">{error}</div>}
      <button disabled={busy || !title.trim() || (!board && members.length < 2)} className={primary} onClick={create}>
        {busy ? "Creating…" : board ? "Create board" : "Create group"}
      </button>
    </div>
  </div>;
}

function Workspace({ inbox }: {inbox: Inbox}) {
  const { hue } = useFragrance();
  const { refresh, offline } = useTeamChat();
  const { tickets, failed, reload } = useTickets();
  const [selected, select] = useState<Selection>(()=>{
    if(typeof window==="undefined")return null;
    const params=new URLSearchParams(window.location.search);
    return destination(params) || (params.get("dm")==="sage"?{type:"sage"}:null);
  });
  const sage=selected?.type==="sage";
  const [sageOpened,setSageOpened]=useState(sage);
  const [finder,setFinder]=useState<SearchState|null>(null);
  const [returnTo,setReturnTo]=useState<SearchState|null>(null);
  function navigate(next:Selection){
    setReturnTo(null);
    select(next);
  }
  const openSage=()=>{setSageOpened(true);navigate({type:"sage"});};
  const focus=selected?.type==="room"?selected.focus:undefined;
  const ticketFocus=selected?.type==="ticket"?selected.focus:undefined;
  useEffect(()=>{
    function shortcut(e:KeyboardEvent) {
      if(e.defaultPrevented || e.key!=="/" || e.metaKey || e.ctrlKey || e.altKey ||
        document.querySelector("dialog[open]") || !(e.target instanceof HTMLElement) ||
        e.target.closest("input,textarea,select,[contenteditable=true],[role=textbox]"))return;
      e.preventDefault();
      setFinder({view:"search",q:"",scope:"",author:""});
    }
    window.addEventListener("keydown",shortcut);
    return ()=>window.removeEventListener("keydown",shortcut);
  },[]);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const room = selected?.type === "room" ? inbox.rooms.find(r => r.id === selected.id) : undefined;
  const ticket = selected?.type === "ticket" ? tickets?.find(t => t.id === selected.id) : undefined;
  const open = (id:string) => { navigate({type:"room",id}); void refresh(); };
  const back = () => navigate(null);
  async function direct(person: string) {
    const self=person===inbox.me;
    const previous = inbox.rooms.find(r => r.kind === "direct" && directPeer(r,inbox.me)===person);
    if (previous) { navigate({type: "room", id: previous.id}); return; }
    setError(""); setStarting(true);
    try {
      const result = await chatFetch<{ id: string }>("/api/chat", {
        action: "create", kind:self?"personal":"direct", members:self?[]:[person], requestId: crypto.randomUUID(),
      });
      open(result.id);
    } catch (e) { setError(errorText(e)); }
    finally { setStarting(false); }
  }
  return <div className="fmg-chat app-full-height flex h-[calc(100dvh-4rem)] min-h-0 flex-col gap-2 p-2 md:h-[calc(100dvh-4.5rem)] md:px-8 md:py-5">
    <PageMeta title="Chat" description="Team conversations and open customer support tickets." />
    {offline && <button role="status" onClick={() => void refresh()} className="rounded-xl bg-warning-soft p-2 text-sm text-warning">
      Connection interrupted. Online status may be out of date. Retry
    </button>}
    <div className="flex min-h-0 flex-1 gap-4">
      <ConversationRail inbox={inbox} tickets={tickets} failed={failed} reload={reload}
        active={room?.id??ticket?.id} sage={sage} hidden={!!selected} starting={starting} error={error}
        direct={direct} openSage={openSage} create={kind=>navigate({type:"new",kind})} go={navigate}
        find={(view,q)=>setFinder({view,q,scope:"",author:""})}/>
      {finder && <Discover inbox={inbox} tickets={tickets||[]} initial={finder} close={()=>setFinder(null)}
        go={(value,state)=>{setReturnTo(state);setFinder(null);select(value);}}/>}
      <section className={clsx("glass-card chat-panel relative isolate min-w-0 flex-1 flex-col overflow-hidden md:flex",selected ? "flex" : "hidden")}>
        <div aria-hidden="true" className={clsx("chat-art", !selected && "chat-art-welcome")}>
          <FragranceArt hue={hue} />
        </div>
        {returnTo && <div className="flex min-h-10 shrink-0 items-center justify-between gap-2 border-b border-line px-3 text-sm text-brand-800">
          <button type="button" className="flex min-h-10 min-w-0 items-center gap-1.5 font-medium" onClick={()=>setFinder(returnTo)}>
            <ArrowLeft className="shrink-0" size={15}/><span className="truncate">Back to results{returnTo.q?" · "+returnTo.q:""}</span></button>
          <button type="button" aria-label="Dismiss search shortcut" className="grid size-9 shrink-0 place-items-center" onClick={()=>setReturnTo(null)}><X size={15}/></button>
        </div>}
        {sageOpened && <div className={sage?"flex min-h-0 flex-1 flex-col":"hidden"}>
          <HelpAssistant direct={{inbox,back,active:sage}}/>
        </div>}
        {sage ? null : selected?.type === "new" ? <NewRoom key={selected.kind} kind={selected.kind} inbox={inbox} open={open} back={back} />
          : ticket ? <SupportChat key={ticket.id+":"+(ticketFocus||"")} ticket={ticket} focus={ticketFocus} reload={reload} back={back} />
          : room ? <div className="chat-workspace flex min-h-0 flex-1" data-thread={!!focus}>
            <div className="chat-main min-h-0 min-w-0 flex-1 flex-col">
              <RoomChat key={room.id} room={room} inbox={inbox} back={back} paused={!!focus}
                openThread={n=>select({type:"room",id:room.id,focus:n})}/>
            </div>
            {focus && <section aria-label="Message thread" className="chat-thread flex min-h-0 min-w-0 flex-col">
              <RoomChat key={room.id+":"+focus} room={room} inbox={inbox} back={back} thread={focus}
                openThread={n=>select({type:"room",id:room.id,focus:n})}/>
            </section>}
          </div>
          : selected ? <div className="flex items-center gap-3 p-4"><Back onClick={back}/>
            {selected.type === "ticket" ? "Ticket closed or no longer open." : "This conversation is loading or you no longer have access."}
          </div>
          : <div className="m-auto max-h-full w-full max-w-xl overflow-y-auto p-6 text-center">
            <div className="chat-emblem mx-auto mb-4 grid size-16 place-items-center rounded-2xl text-brand-700">
              <MessagesSquare size={29} strokeWidth={1.6} />
            </div>
            <h2 className="chat-title text-brand-950">FMG team chat</h2>
            <p className="mx-auto mb-6 mt-3 max-w-sm text-base leading-6 text-ink-muted">Choose a teammate for a private chat, join a board or open a support ticket.</p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button className={primary} onClick={openSage}><Sparkles size={16}/> Chat with Sage</button>
              <button className={secondary} onClick={() => navigate({type:"new",kind:"group"})}><Users size={16}/> New group</button>
              <button className={secondary} onClick={() => navigate({type:"new",kind:"board"})}><Hash size={16}/> New board</button>
            </div>
          </div>}
      </section>
    </div>
  </div>;
}

export default function ChatPage() {
  const { inbox, offline, refresh } = useTeamChat();
  const { viewingAs } = useUser();
  if (viewingAs) return <p className="p-6">Switch back to your own dashboard to open private conversations.</p>;
  if (!inbox) return <div className="p-6 text-sm text-ink-muted" role="status">
    {offline ? <button className={secondary} onClick={() => void refresh()}>Chat is unavailable · Retry</button> : "Opening team chat…"}
  </div>;
  return <ChatCatalog key={inbox.me}><Workspace inbox={inbox} /></ChatCatalog>;
}
