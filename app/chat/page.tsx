"use client";

import { useState } from "react";
import Link from "next/link";
import { Hash, Headphones, LockKeyhole, MessagesSquare, Plus, Search, Sparkles, Users } from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import { useUser } from "@/components/UserContext";
import { chatFetch, useTeamChat } from "@/components/chat/TeamChatProvider";
import RoomChat from "@/components/chat/RoomChat";
import { ChatCatalog } from "@/components/chat/ChatProducts";
import MyStatus from "@/components/chat/MyStatus";
import HelpAssistant from "@/components/HelpAssistant";
import { statusDetail,statusOf,personalRoom } from "@/lib/chat";
import Discover from "@/components/chat/Discover";
import {destination,type Destination} from "@/lib/chatDiscovery";
import SupportChat, { supportStatus, useTickets } from "@/components/chat/SupportChat";
import { Avatar, Back, errorText, field, primary, secondary } from "@/components/chat/ui";
import { directPeer, nameOf, roomTitle, ticketName, type Inbox, type Room } from "@/lib/chat";
import { useFragrance } from "@/components/dashboard/DashboardHero";
import FragranceArt from "@/components/dashboard/FragranceArt";
import "./chat.css";

type Selection = Destination | {type:"sage"} | { type: "new"; kind: "board" | "group" } | null;
const subheading = "chat-label flex w-full items-center gap-2 font-semibold text-brand-800";
const row = "chat-row flex w-full min-h-10 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-sm text-ink-secondary";
const highlight = "chat-selected font-medium text-brand-900";
const counter = "ml-auto rounded-full bg-brand-700 px-2 py-0.5 text-xs font-medium text-white";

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
          : "Only you and the people you select can read this group. Choose at least two teammates. Membership is fixed once created."}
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
  const openSage=()=>{setSageOpened(true);select({type:"sage"});setSearch("");};
  const focus=selected?.type==="room"?selected.focus:undefined;
  const ticketFocus=selected?.type==="ticket"?selected.focus:undefined;
  const [search, setSearch] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const room = selected?.type === "room" ? inbox.rooms.find(r => r.id === selected.id) : undefined;
  const ticket = selected?.type === "ticket" ? tickets?.find(t => t.id === selected.id) : undefined;
  const matches = (s: string) => s.toLowerCase().includes(search.toLowerCase().trim());
  const people = inbox.people.filter(p => p.id !== inbox.me);
  const online = people.filter(p => statusOf(p)==="Online").length;
  const rows = inbox.rooms.filter(r => matches(roomTitle(r, inbox) + " " + r.description));
  const activeTickets = tickets?.filter(t => matches([t.name,t.subject,t.store,supportStatus(t)].join(" ")));
  const open = (id: string) => { select({type:"room",id}); setSearch(""); void refresh(); };
  const back = () => select(null);
  async function direct(person: string) {
    const self=person===inbox.me;
    const previous = inbox.rooms.find(r => r.kind === "direct" && directPeer(r,inbox.me)===person);
    if (previous) { select({type: "room", id: previous.id}); return; }
    setError(""); setStarting(true);
    try {
      const result = await chatFetch<{ id: string }>("/api/chat", {
        action: "create", kind:self?"personal":"direct", members:self?[]:[person], requestId: crypto.randomUUID(),
      });
      open(result.id);
    } catch (e) { setError(errorText(e)); }
    finally { setStarting(false); }
  }
  function roomRow(r: Room) {
    return <button key={r.id} className={clsx(row, room?.id === r.id && highlight, r.unread && "font-semibold")}
      onClick={() => select({type:"room",id:r.id})}>
      {r.kind === "board" ? <Hash size={16} className="shrink-0"/> : <Users size={16} className="shrink-0" />}
      <span className="truncate">{r.title}</span>{r.unread > 0 && <span className={counter}>{r.unread}</span>}
    </button>;
  }
  return <div className="fmg-chat app-full-height flex h-[calc(100dvh-4rem)] min-h-0 flex-col gap-2 p-2 md:h-[calc(100dvh-4.5rem)] md:px-8 md:py-5">
    <PageMeta title="Chat" description="Team conversations and open customer support tickets." />
    {offline && <button role="status" onClick={() => void refresh()} className="rounded-xl bg-warning-soft p-2 text-sm text-warning">
      Connection interrupted. Online status may be out of date. Retry
    </button>}
    <div className="flex min-h-0 flex-1 gap-4">
      <aside aria-label="Conversations" className={clsx("glass-card chat-rail w-full shrink-0 space-y-4 overflow-y-auto p-3.5 md:block md:w-[20rem] xl:w-[22rem]", selected && "hidden")}>
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-brand-700" />
          <input type="search" placeholder="Find people, boards or tickets" aria-label="Filter conversations" value={search}
            onChange={e => setSearch(e.target.value)} className="glass-input w-full pl-9 pr-3 placeholder:text-ink-muted" />
        </div>
        <section>
          <div className="flex items-center justify-between gap-2 px-2">
            <h2 className={subheading}><Headphones size={16} /> Support {tickets ? "· " + tickets.length : ""}</h2>
            <Link href="/customer-service" className="py-2 text-xs font-medium text-brand-600 hover:underline">Inbox</Link>
          </div>
          {failed ? <button onClick={() => void reload()} className={secondary}>Retry tickets</button>
            : !activeTickets?.length && <p className="px-2 py-1 text-xs text-ink-muted">{!tickets ? "Checking…" : search ? "No matching tickets" : "No open tickets"}</p>}
          {activeTickets?.map(t => <button key={t.id} onClick={() => select({type:"ticket",id:t.id})}
            className={clsx(row, t.id === ticket?.id && highlight)}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{ticketName(t)}</span>
              <span className="block truncate text-xs text-ink-muted">
                {t.store === "ni" ? "NI" : "Sassy"} · {supportStatus(t)}{t.assigned_to ? " · " + nameOf(inbox,t.assigned_to) : ""}
              </span>
              {t.name && t.subject && <span className="block truncate text-xs text-ink-muted">{t.subject}</span>}
            </span>
            {(t.status === "needs_human" || t.agent_unread) && <span aria-label="Needs attention" className="size-2 shrink-0 rounded-full bg-warning" />}
          </button>)}
        </section>
        <section>
          <h2 className={subheading + " px-2 pb-1"}><Hash size={15} /> Message boards</h2>
          {rows.filter(r => r.kind === "board").map(roomRow)}
          <button className={row + " text-brand-600"} onClick={() => select({type:"new",kind:"board"})}><Plus size={15}/> New board</button>
        </section>
        <section>
          <h2 className={subheading + " px-2"}><LockKeyhole size={14} /> Private groups</h2>
          {rows.filter(r => r.kind === "group").map(roomRow)}
          <button className={row + " text-brand-600"} onClick={() => select({type:"new",kind:"group"})}><Plus size={15}/> New group</button>
        </section>
        <section>
          <h2 className={subheading + " px-2 pb-2"}><MessagesSquare size={15} /> Direct messages <span className="ml-auto text-xs font-normal normal-case tracking-normal text-ink-muted">{online} online</span></h2>
          {matches("Sage") && <button aria-label="Message Sage" onClick={openSage} className={clsx(row,sage && highlight)}>
            <Avatar name="Sage" sage/><span className="flex-1 font-medium">Sage</span>
            <span className="inline-flex items-center gap-1 text-xs text-ink-muted"><LockKeyhole size={12}/>Private</span>
          </button>}
          {error && <p role="alert" className="text-sm text-critical">{error}</p>}
          {people.filter(p => matches(p.name)).sort((a,b) => +b.online - +a.online).map(p => {
            const dm = inbox.rooms.find(r => r.kind === "direct" && directPeer(r, inbox.me) === p.id);
            return <button key={p.id} disabled={starting} className={clsx(row, dm && dm.id === room?.id && highlight)}
              onClick={() => direct(p.id)}>
              <Avatar name={p.name} photo={p.avatar} status={statusOf(p)}/><span className="min-w-0 flex-1" title={statusDetail(p)}>
                <span className="block truncate">{p.name}</span>
                {(p.note || p.returnOn) && <span className="block truncate text-xs text-ink-muted">{statusDetail(p)}</span>}</span>
              {dm?.unread ? <span className={counter}>{dm.unread}</span> : !p.note && !p.returnOn && <span className="text-xs text-ink-muted">{statusOf(p)}</span>}
            </button>;
          })}
          {search && !matches("Sage") && !people.some(p => matches(p.name)) && <p className="px-2 text-xs text-ink-muted">No matching teammates</p>}
        </section>
        <section className="space-y-2 border-t border-brand-900/10 pt-3">
          <h2 className={subheading+" px-2"}>How you appear to the team</h2>
          <MyStatus me={inbox.people.find(p=>p.id===inbox.me)} openChat={()=>direct(inbox.me)} active={!!room && personalRoom(room,inbox.me)} busy={starting}/>
        </section>
        <Discover inbox={inbox} tickets={tickets || []} go={value=>{select(value);setSearch("");}}/>
      </aside>
      <section className={clsx("glass-card chat-panel relative isolate min-w-0 flex-1 flex-col overflow-hidden md:flex",selected ? "flex" : "hidden")}>
        <div aria-hidden="true" className={clsx("chat-art", !selected && "chat-art-welcome")}>
          <FragranceArt hue={hue} />
        </div>
        {sageOpened && <div className={sage?"flex min-h-0 flex-1 flex-col":"hidden"}>
          <HelpAssistant direct={{inbox,back,active:sage}}/>
        </div>}
        {sage ? null : selected?.type === "new" ? <NewRoom key={selected.kind} kind={selected.kind} inbox={inbox} open={open} back={back} />
          : ticket ? <SupportChat key={ticket.id+(ticketFocus||"")} ticket={ticket} focus={ticketFocus} reload={reload} back={back} />
          : room ? <RoomChat key={room.id+(focus||"")} room={room} inbox={inbox} back={back} thread={focus}
            openThread={n=>select({type:"room",id:room.id,focus:n})}
            draft={drafts[room.id+":"+(focus||"")] ?? ""}
            changeDraft={value => setDrafts(old => ({ ...old, [room.id+":"+(focus||"")]:value }))} />
          : selected ? <div className="flex items-center gap-3 p-4"><Back onClick={back}/>
            {selected.type === "ticket" ? "Ticket closed or no longer open." : "This conversation is unavailable or still loading."}
          </div>
          : <div className="m-auto max-h-full w-full max-w-xl overflow-y-auto p-6 text-center">
            <div className="chat-emblem mx-auto mb-4 grid size-16 place-items-center rounded-2xl text-brand-700">
              <MessagesSquare size={29} strokeWidth={1.6} />
            </div>
            <h2 className="chat-title text-brand-950">FMG team chat</h2>
            <p className="mx-auto mb-6 mt-3 max-w-sm text-base leading-6 text-ink-muted">Choose a teammate for a private chat, join a board or open a support ticket.</p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button className={primary} onClick={openSage}><Sparkles size={16}/> Chat with Sage</button>
              <button className={secondary} onClick={() => select({type:"new",kind:"group"})}><Users size={16}/> New group</button>
              <button className={secondary} onClick={() => select({type:"new",kind:"board"})}><Hash size={16}/> New board</button>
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
