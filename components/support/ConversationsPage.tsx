"use client";

import { useDraft } from "@/components/chat/useDraft";
import { useUser } from "@/components/UserContext";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Copy,
  Headphones,
  Loader2,
  Mail,
  MessageSquare,
  Phone,
  Receipt,
  RotateCcw,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  StickyNote,
  Wrench,
  X,
} from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { ListSkeleton } from "@/components/Skeletons";
import { useBrand } from "@/components/BrandContext";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { onSupportPing } from "@/lib/supportRealtime";

/**
 * Customer Service — the storefront chat inbox.
 *
 * Three panes, like a mail client: the queue on the left, the conversation in
 * the middle, the customer on the right. The queue is split by who has the
 * customer right now (waiting for us, in progress, with the AI, resolved), and
 * the conversation stays on screen while you work the queue — nothing opens
 * over the top of anything else.
 *
 * Answering a thread takes it: the AI goes quiet, and what you type shows up
 * in the shopper's chat widget within a few seconds.
 *
 * The tool trace under each AI reply is the point of the whole thing. When a
 * shopper is told something wrong, the trace says whether the model invented
 * it or a catalog field came back empty — those need very different fixes.
 */

type Status = "bot" | "needs_human" | "human" | "closed";

/** /api/support/conversions — is the concierge selling? */
type Conversions =
  | { ready: false }
  | {
      ready: true;
      days: number;
      summary: {
        chats: number;
        chatsWithAdd: number;
        addValue: number;
        orders: number;
        paidOrders: number;
        paidRevenue: number;
      };
      byId: Record<string, { bagAdds: number; orderNumber: number | null; paid: boolean }>;
    };

const pct = (n: number, of: number) => (of ? `${((n / of) * 100).toFixed(1)}%` : "—");
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

type Conversation = {
  reply_version:number;
  id: string;
  store: "sassy" | "ni";
  session_key: string;
  profile_id: string | null;
  email: string | null;
  name: string | null;
  channel: "d2c" | "wholesale";
  status: Status;
  assigned_to: string | null;
  subject: string | null;
  entry_preset: string | null;
  message_count: number;
  last_message_at: string;
  agent_unread: boolean;
  page_url: string | null;
  created_at: string;
  /** From migration 20261114030000; absent before it runs. */
  has_attachments?: boolean;
  refund_requested?: boolean;
  /** Collected by the concierge before handoff (migration 20261114040000). */
  phone?: string | null;
  /** Resolution (migration 20261114050000). */
  resolved_at?: string | null;
  resolved_by?: "ai" | "agent" | "auto" | null;
  resolution?: string | null;
  /** The survey (migration 20261114060000). */
  customer_resolved?: boolean | null;
  csat_rating?: number | null;
  csat_comment?: string | null;
  csat_agent_id?: string | null;
};

type Related = {
  id: string;
  subject: string | null;
  status: Status;
  message_count: number;
  last_message_at: string;
};

type RepRating = { agentId: string; name: string; avg: number; count: number };

/** ★★★★☆ for a 1–5 rating. */
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

/** A photo the shopper sent from the chat widget. `url` is a signed link. */
type Attachment = { path: string; name?: string; url: string | null };

type ToolCall = { tool: string; input: unknown; output: unknown };

type Message = {
  id: string;
  role: "user" | "assistant" | "agent" | "note" | "system";
  content: string;
  author_name: string | null;
  tools: ToolCall[] | null;
  attachments?: Attachment[] | null;
  /** 'resolution_check' = a rep asked the customer if it's resolved. */
  kind?: string | null;
  created_at: string;
  seq: number;
};

async function authHeader(): Promise<Record<string, string>> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** How often the queue and the open thread refresh. */
const POLL_MS = 8000;
/** Resolved conversations per page. */
const PAGE_SIZE = 25;

/** The queues, in the order a chat moves through them. */
const QUEUES: { status: Status; label: string; empty: string; hint: string }[] = [
  {
    status: "needs_human",
    label: "Waiting",
    empty: "Nobody is waiting. Nice.",
    hint: "The AI handed these to a person and nobody has taken them yet.",
  },
  {
    status: "human",
    label: "In progress",
    empty: "Nothing in progress.",
    hint: "Someone on the team is helping these customers.",
  },
  {
    status: "bot",
    label: "AI",
    empty: "No live AI chats.",
    hint: "The AI is answering these. Reply to any of them to take over.",
  },
  {
    status: "closed",
    label: "Resolved",
    empty: "Nothing resolved yet.",
    hint: "Every finished conversation, newest first.",
  },
];

const STATUS_LABEL: Record<Status, string> = {
  bot: "With the AI",
  needs_human: "Waiting for us",
  human: "In progress",
  closed: "Resolved",
};

const STATUS_CHIP: Record<Status, string> = {
  bot: "bg-brand-900/6 text-ink-secondary",
  needs_human: "bg-amber-100 text-amber-800",
  human: "bg-emerald-50 text-emerald-700",
  closed: "bg-sky-50 text-sky-700",
};

const RESOLVED_BY: Record<string, string> = {
  ai: "Resolved by the AI",
  agent: "Resolved by the team",
  auto: "Customer left",
};

function ago(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function clock(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const timeOnly = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

const who = (c: { name: string | null; email: string | null }) =>
  c.name || c.email || "Anonymous shopper";

const storeName = (s: string) => (s === "ni" ? "Natural Inspirations" : "Sassy");

/** Minutes since a moment. */
const minsSince = (iso: string) => Math.round((Date.now() - new Date(iso).getTime()) / 60000);

/** Up to two initials for the round badge beside a name. */
function initials(c: { name: string | null; email: string | null }): string {
  const src = (c.name || c.email || "").trim();
  if (!src) return "?";
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (c.name && parts[1] ? parts[1][0] : "")).toUpperCase() || "?";
}

/** The round badge: initials, tinted by store. */
function Avatar({ c, size = "md" }: { c: { name: string | null; email: string | null; store?: string }; size?: "md" | "lg" }) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full font-semibold ring-1 ring-white ${
        size === "lg" ? "h-12 w-12 text-base" : "h-9 w-9 text-xs"
      } ${c.store === "sassy" ? "bg-pink-100 text-pink-800" : "bg-brand-100 text-brand-800"}`}
    >
      {initials(c)}
    </span>
  );
}

function StoreChip({ store }: { store: string }) {
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
        store === "ni" ? "bg-brand-100 text-brand-800" : "bg-pink-50 text-pink-700"
      }`}
    >
      {store === "ni" ? "NI" : "Sassy"}
    </span>
  );
}

/** Thumbnails of the shopper's photos; click opens the full-size one. */
function PhotoGrid({ items }: { items: Attachment[] }) {
  return (
    <div className="mt-1 flex flex-wrap gap-1.5">
      {items.map((a) =>
        a.url ? (
          <a
            key={a.path}
            href={a.url}
            target="_blank"
            rel="noreferrer"
            title={a.name ? `${a.name} (opens full size)` : "Open full size"}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={a.url}
              alt={a.name || "Customer photo"}
              className="h-28 w-28 rounded-xl border border-white object-cover shadow-sm transition hover:opacity-90"
            />
          </a>
        ) : (
          <span
            key={a.path}
            className="grid h-28 w-28 place-items-center rounded-lg border border-dashed border-gray-200 text-[10px] text-gray-400"
          >
            photo unavailable
          </span>
        ),
      )}
    </div>
  );
}

/** The tool calls behind one AI reply, collapsed until asked for. */
function ToolTrace({ tools }: { tools: ToolCall[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1 text-right">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 text-[11px] text-gray-400 hover:text-gray-600"
        title="What the AI looked up before answering"
      >
        <Wrench size={11} />
        {open ? "Hide" : "Show"} what the AI looked up ({tools.length})
      </button>
      {open ? (
        <div className="mt-1.5 space-y-2 rounded-xl border border-white bg-white/60 p-2.5 text-left">
          {tools.map((t, i) => (
            <div key={i}>
              <div className="text-[11px] font-medium text-gray-600">{t.tool}</div>
              <pre className="mt-0.5 max-h-52 overflow-auto whitespace-pre-wrap break-all text-[10px] leading-relaxed text-gray-500">
                {JSON.stringify(t.input)}
                {"\n→ "}
                {JSON.stringify(t.output, null, 1)}
              </pre>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function ConversationsPage() {
  // Live queues (waiting, in progress, AI).
  const [rows, setRows] = useState<Conversation[]>([]);
  const [agents, setAgents] = useState<Record<string, string>>({});
  const [notReady, setNotReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [conversions, setConversions] = useState<Conversions | null>(null);
  const [ratings, setRatings] = useState<RepRating[]>([]);

  // Resolved: its own server-paged list, because it only grows.
  const [resolved, setResolved] = useState<Conversation[]>([]);
  const [resolvedTotal, setResolvedTotal] = useState<number | null>(null);
  const [resolvedLoading, setResolvedLoading] = useState(false);
  const [page, setPage] = useState(0);
  // Bumped whenever a ticket moves, so the resolved list refetches.
  const [version, setVersion] = useState(0);

  const [queue, setQueue] = useState<Status>("needs_human");
  // Until the user (or a deep link) picks a queue, the first load picks the
  // one that most needs attention.
  const queuePicked = useRef(false);
  // Which store's chats to show follows the brand toggle in the top bar
  // (All / NI / Sassy), the same switch every other page uses.
  const { brand } = useBrand();
  const storeFilter: "all" | "sassy" | "ni" =
    brand === "NI" ? "ni" : brand === "Sassy" ? "sassy" : "all";
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");

  const [openId, setOpenId] = useState<string | null>(null);
  const [thread, setThread] = useState<Message[]>([]);
  const [threadOf, setThreadOf] = useState<Conversation | null>(null);
  const [related, setRelated] = useState<Related[]>([]);
  const [threadMissing, setThreadMissing] = useState(false);

  const {profile}=useUser();
  const [sendError,setSendError]=useState("");
  const activeTicket=useRef<string|null>(null);
  const loadNumber=useRef(0);
  const [sending, setSending] = useState(false);
  const [asking, setAsking] = useState(false);
  const [isNote, setIsNote] = useState(false);
  const drafts=useDraft(profile?.id??null,openId?"ticket:"+openId+(isNote?":note":":reply"):"");
  const draft=drafts.text;
  const setDraft=(text:string)=>drafts.edit(text,threadOf?.reply_version);
  const taken=!!threadOf?.assigned_to && threadOf.assigned_to!==profile?.id;
  const changed=!!drafts.id && !isNote && drafts.version!==threadOf?.reply_version;
  const pendingQuestion=threadOf?.customer_resolved==null && [...thread].reverse()
    .find(m=>m.role!=="note" && m.role!=="system")?.kind==="resolution_check";
  const held=sending || asking || !profile?.id || (!isNote && (changed || taken)) || !!drafts.attached;
  const [copied, setCopied] = useState<string | null>(null);

  // AI help with the reply: three ready-made replies to where the chat is now,
  // and "modify this response" for whatever is in the box. Nothing here sends;
  // a suggestion only fills the composer.
  const [suggestions, setSuggestions] = useState<{ key: string; items: { label: string; text: string }[] } | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [modifyText, setModifyText] = useState("");
  const [modifying, setModifying] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  // The newest request wins: a slow answer for a chat you've left is dropped.
  const suggestSeq = useRef(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  // Follow new messages only while the reader is at the bottom; reading back
  // up the thread gets a "New message" button instead of being pulled down.
  const atBottom = useRef(true);
  const scrolledFor = useRef<string | null>(null);
  const [newBelow, setNewBelow] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  // A new search or store starts the resolved list from its first page.
  useEffect(() => setPage(0), [debounced, storeFilter]);

  async function postTo(id: string, body: Record<string, unknown>) {
    try{
    const res = await fetch(`/api/support/conversations/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeader()) },
      body: JSON.stringify(body),
    });
    if(body.action!=="typing" && !res.ok){
      const result=await res.json().catch(()=>null);
      if(activeTicket.current===id)setSendError(res.status===409 || res.status===400 ? result?.error || "Review this ticket." : "Couldn’t save. Check the conversation before retrying.");
    }
    return res.ok;
    }catch{
      if(activeTicket.current===id && body.action!=="typing")setSendError("Connection lost. Check the latest messages before retrying.");
      return false;
    }
  }

  // "Rep is typing" for the customer's chat. While a REPLY (never a note) is
  // being typed, ping the thread every 3s; the storefront shows its typing
  // dots only while the last ping is a few seconds fresh, so it clears on its
  // own when you stop. Cleared right away when the box empties or you leave.
  const lastTypingPing = useRef(0);
  useEffect(() => {
    if (!openId || isNote) return;
    const id = openId;
    if (!draft.trim()) {
      if (lastTypingPing.current) {
        lastTypingPing.current = 0;
        void postTo(id, { action: "typing", typing: false });
      }
      return;
    }
    const now = Date.now();
    if (now - lastTypingPing.current > 3000) {
      lastTypingPing.current = now;
      void postTo(id, { action: "typing", typing: true });
    }
  }, [draft, openId, isNote]);
  useEffect(() => {
    if (!openId) return;
    const id = openId;
    return () => {
      if (lastTypingPing.current) {
        lastTypingPing.current = 0;
        void postTo(id, { action: "typing", typing: false });
      }
    };
  }, [openId]);

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`/api/support/conversations?status=inbox&store=${storeFilter}`, {
        headers: await authHeader(),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      const list = (json.conversations ?? []) as Conversation[];
      setRows(list);
      setAgents((a) => ({ ...a, ...(json.agents ?? {}) }));
      setRatings(json.ratings ?? []);
      setNotReady(Boolean(json.notReady));
      setError(null);
      if (!queuePicked.current) {
        queuePicked.current = true;
        const first = (["needs_human", "human", "bot"] as Status[]).find((s) =>
          list.some((c) => c.status === s),
        );
        setQueue(first ?? "closed");
      }
    } catch {
      setError("Couldn't load conversations.");
    } finally {
      setLoading(false);
    }
    // Conversions ride along, but never break the inbox if they fail.
    try {
      const res = await fetch(`/api/support/conversions?store=${storeFilter}&days=30`, {
        headers: await authHeader(),
      });
      if (res.ok) setConversions(await res.json());
    } catch {
      // keep the last read
    }
  }, [storeFilter]);

  const loadThread = useCallback(async (id: string) => {
    if(id!==activeTicket.current)return;
    const seq=++loadNumber.current;
    try {
      const res = await fetch(`/api/support/conversations/${id}`, {
        headers: await authHeader(),
      });
      const json = await res.json();
      if(seq!==loadNumber.current || id!==activeTicket.current)return;
      if (res.ok) {
        setThread(json.messages ?? []);
        setThreadOf(json.conversation ?? null);
        setRelated(json.related ?? []);
      } else if (res.status === 404) {
        setThreadMissing(true);
      }
    } catch {
      // keep whatever is on screen; the next poll retries
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Keep both panes live. A support inbox that needs a refresh button is a
  // support inbox where somebody waits.
  useEffect(() => {
    const timer = setInterval(() => {
      void reload();
      if (openId) void loadThread(openId);
    }, POLL_MS);
    // Instant: a new message or a change of status arrives as a ping, so the
    // queue and the open conversation update at once. The timer is the fallback.
    const off = onSupportPing((ping) => {
      void reload();
      if (openId && (!ping.conversationId || ping.conversationId === openId)) void loadThread(openId);
    });
    return () => {
      clearInterval(timer);
      off();
    };
  }, [reload, loadThread, openId]);

  // The resolved list: one page at a time, searched on the server.
  useEffect(() => {
    if (queue !== "closed") return;
    let live = true;
    setResolvedLoading(true);
    void (async () => {
      try {
        const params = new URLSearchParams({
          status: "resolved",
          store: storeFilter,
          limit: String(PAGE_SIZE),
          offset: String(page * PAGE_SIZE),
          ...(debounced ? { q: debounced } : {}),
        });
        const res = await fetch(`/api/support/conversations?${params}`, {
          headers: await authHeader(),
        });
        const json = await res.json().catch(() => ({}));
        if (!live || !res.ok) return;
        setResolved(json.conversations ?? []);
        setResolvedTotal(json.total ?? null);
        setAgents((a) => ({ ...a, ...(json.agents ?? {}) }));
      } finally {
        if (live) setResolvedLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [queue, storeFilter, page, debounced, version]);

  // Deep link from the bell, the dashboard or a toast: ?open=<id>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("open");
    if (id && /^[0-9a-f-]{36}$/i.test(id)) setOpenId(id);
  }, []);

  // A newly opened thread starts from a clean slate, and the address bar
  // follows it so the link can be shared.
  useEffect(() => {
    activeTicket.current=openId;
    setSendError("");
    setThreadOf(null);
    setThread([]);
    setRelated([]);
    setThreadMissing(false);
    setIsNote(false);
    setNewBelow(false);
    scrolledFor.current = null;
    const url = new URL(window.location.href);
    if (openId) url.searchParams.set("open", openId);
    else url.searchParams.delete("open");
    window.history.replaceState(null, "", url);
    if (!openId) return;
    void loadThread(openId);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenId(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, loadThread]);

  // A deep-linked thread shows its own queue behind it.
  useEffect(() => {
    if (threadOf && !queuePicked.current) {
      queuePicked.current = true;
      setQueue(threadOf.status);
    }
  }, [threadOf]);

  // Jump to the newest message when a thread opens or something new arrives —
  // but not on every refresh, which would yank you down while reading back.
  const lastMessageId = thread[thread.length - 1]?.id;
  const toBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    atBottom.current = true;
    setNewBelow(false);
  }, []);
  useEffect(() => {
    const id = threadOf?.id ?? null;
    if (!id || !lastMessageId) return;
    const opened = scrolledFor.current !== id;
    scrolledFor.current = id;
    if (opened || atBottom.current) toBottom();
    else setNewBelow(true);
  }, [lastMessageId, threadOf?.id, toBottom]);
  // The reply box grows and shrinks (suggested replies, a long draft). While
  // the reader is at the bottom, the newest message stays in view through that.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [threadOf?.id]);

  const matches = useCallback(
    (c: Conversation) => {
      const q = debounced.toLowerCase();
      if (!q) return true;
      return [c.subject, c.email, c.name, c.phone, c.page_url]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    },
    [debounced],
  );

  const live = useMemo(() => rows.filter(matches), [rows, matches]);
  const counts = useMemo(() => {
    const out: Record<Status, number> = { bot: 0, needs_human: 0, human: 0, closed: 0 };
    for (const c of live) out[c.status] += 1;
    return out;
  }, [live]);

  const list = useMemo(() => {
    if (queue === "closed") return resolved;
    const mine = live.filter((c) => c.status === queue);
    // Whoever has waited longest goes first; everything else is newest first.
    return queue === "needs_human"
      ? [...mine].sort((a, b) => a.last_message_at.localeCompare(b.last_message_at))
      : mine;
  }, [queue, live, resolved]);

  function pickQueue(s: Status) {
    queuePicked.current = true;
    setQueue(s);
  }

  /* ─── AI reply help ─── */

  // The last thing either side said to the other (notes and system lines aside).
  const lastSpoken = [...thread].reverse().find((m) => m.role !== "note" && m.role !== "system");
  const customerWaiting = lastSpoken?.role === "user";
  // One set of suggestions per customer message.
  const suggestKey = openId && lastSpoken ? `${openId}:${lastSpoken.seq}` : null;

  const fetchSuggestions = useCallback(async (id: string, key: string) => {
    const mine = ++suggestSeq.current;
    setSuggesting(true);
    setSuggestError(null);
    try {
      const res = await fetch(`/api/support/conversations/${id}/suggest`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: "{}",
      });
      const json = await res.json().catch(() => null);
      if (mine !== suggestSeq.current) return;
      if (res.ok && Array.isArray(json?.replies)) setSuggestions({ key, items: json.replies });
      else setSuggestError(json?.error ?? "Couldn't get suggestions.");
    } catch {
      if (mine === suggestSeq.current) setSuggestError("Couldn't get suggestions.");
    } finally {
      if (mine === suggestSeq.current) setSuggesting(false);
    }
  }, []);

  // Have replies ready when a customer is waiting on a person. Chats the AI is
  // still handling only get them on request (the Suggest button).
  const autoSuggest =
    !!suggestKey && customerWaiting && !isNote && (threadOf?.status === "needs_human" || threadOf?.status === "human");
  useEffect(() => {
    if (!autoSuggest || !openId || !suggestKey) return;
    if (suggestions?.key === suggestKey) return;
    void fetchSuggestions(openId, suggestKey);
    // suggestions is read, not a trigger: it changes when this very fetch lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSuggest, openId, suggestKey, fetchSuggestions]);

  const shownSuggestions = suggestions && suggestions.key === suggestKey ? suggestions.items : [];

  function pickSuggestion(text: string) {
    setDraft(text);
    composerRef.current?.focus();
  }

  /** Rewrite what's in the box the way the rep asked. */
  async function modifyDraft(instruction: string) {
    const ask = instruction.trim();
    if (!ask || !draft.trim() || !openId || modifying) return;
    setModifying(true);
    setSuggestError(null);
    try {
      const res = await fetch(`/api/support/conversations/${openId}/suggest`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ draft, instruction: ask }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && typeof json?.reply === "string") {
        if(openId!==activeTicket.current || drafts.read().id!==drafts.id)return;
        setDraft(json.reply);
        setModifyText("");
        composerRef.current?.focus();
      } else setSuggestError(json?.error ?? "Couldn't rewrite that.");
    } catch {
      setSuggestError("Couldn't rewrite that.");
    } finally {
      setModifying(false);
    }
  }

  async function send() {
    const text=draft.trim();
    if(!text || held || !openId || threadOf?.id!==openId)return;
    setSendError("");setSending(true);
    const ok=await postTo(openId,{action:isNote?"note":"reply",text,requestId:drafts.id,version:threadOf.reply_version});
    if(ok){
      drafts.clear(drafts.id);
      if(activeTicket.current===openId)atBottom.current=true;
      if(!isNote)setVersion(v=>v+1);
    }
    await loadThread(openId);void reload();setSending(false);
  }

  async function askResolved() {
    if(!openId || threadOf?.id!==openId || held || isNote || pendingQuestion)return;
    setSendError("");setAsking(true);
    const ok=await postTo(openId,{action:"check_resolved",text:draft.trim()||undefined,
      requestId:drafts.id||crypto.randomUUID(),version:threadOf.reply_version});
    if(ok)drafts.clear(drafts.id);
    await loadThread(openId);void reload();setAsking(false);
  }

  async function move(id:string,status:Status) {
    if(sending || asking || threadOf?.id!==id)return;
    if(taken && (status!=="human" || !window.confirm("Take over this ticket from "+(agents[threadOf.assigned_to!]||"another teammate")+"?")))return;
    setSendError("");setSending(true);
    await postTo(id,{version:threadOf.reply_version,...(status==="human"?
      {action:"claim",...(taken && {takeFrom:threadOf.assigned_to})}:{action:"status",status})});
    await loadThread(id);void reload();setVersion(v=>v+1);setSending(false);
  }

  function copy(text: string) {
    void navigator.clipboard?.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied((c) => (c === text ? null : c)), 1500);
  }

  const conversion =
    conversions?.ready && threadOf ? conversions.byId[threadOf.id] : undefined;
  const pages = resolvedTotal ? Math.ceil(resolvedTotal / PAGE_SIZE) : 0;
  const activeQueue = QUEUES.find((q) => q.status === queue)!;

  if (notReady) {
    return (
      <div className="p-6 md:px-8">
        <PageMeta title="Customer Service" description="Chats from the Sassy and Natural Inspirations stores." />
        <div className="glass-card px-6 py-12 text-center">
          <MessageSquare size={24} className="mx-auto text-gray-300" />
          <h2 className="mt-3 text-sm font-medium text-gray-900">
            Conversation tables aren&apos;t set up yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-gray-400">
            Run{" "}
            <code className="rounded bg-gray-100 px-1 py-0.5 text-[11px]">
              supabase/migrations/20260909010000_support_conversations.sql
            </code>
            . Conversations start landing here as soon as it exists.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-full-height flex h-[calc(100dvh-4rem)] gap-3 p-2 md:h-[calc(100dvh-4.5rem)] md:px-6 md:pb-4 md:pt-3">
      <PageMeta
        title="Customer Service"
        description="Chats from the Sassy and Natural Inspirations stores. Replying takes the chat from the AI."
      />

      {/* ───────────── Queue ───────────── */}
      <aside
        className={`${
          openId ? "hidden md:flex" : "flex"
        } glass-card w-full shrink-0 flex-col overflow-hidden md:w-[22rem]`}
      >
        <div className="space-y-2.5 border-b border-brand-900/8 p-3">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, email, phone…"
                aria-label="Search conversations"
                className="glass-input w-full pl-9 pr-8 placeholder:text-ink-subtle"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded p-0.5 text-ink-subtle hover:text-ink"
                >
                  <X size={13} />
                </button>
              ) : null}
            </div>
          </div>

          <div role="group" aria-label="Queue" className="glass-seg w-full">
            {QUEUES.map((q) => {
              const on = queue === q.status;
              const n = q.status === "closed" ? null : counts[q.status];
              const alert = q.status === "needs_human" && (n ?? 0) > 0;
              return (
                <button
                  key={q.status}
                  type="button"
                  aria-pressed={on}
                  title={q.hint}
                  onClick={() => pickQueue(q.status)}
                  className="glass-btn grow"
                  style={{ padding: "0 0.25rem", fontSize: "0.75rem", gap: "0.3rem" }}
                >
                  {q.label}
                  {n ? (
                    <span
                      className={`rounded-full px-1.5 text-[10px] font-semibold tabular-nums leading-4 ${
                        alert ? "bg-amber-500 text-white" : on ? "bg-white/25 text-white" : "bg-brand-900/8 text-ink-secondary"
                      }`}
                    >
                      {n}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {error ? (
          <div className="flex items-start gap-2 border-b border-red-100 bg-red-50/80 px-3 py-2 text-xs text-red-700">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            {error}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {(queue === "closed" ? resolvedLoading && !resolved.length : loading) ? (
            <ListSkeleton rows={8} label="Loading conversations…" />
          ) : list.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-brand-100/80 text-brand-700">
                <CheckCircle2 size={20} />
              </span>
              <p className="mt-3 text-sm font-medium text-ink">
                {debounced ? `Nothing here matches “${debounced}”.` : activeQueue.empty}
              </p>
              {!debounced ? <p className="mt-1 text-xs text-ink-muted">{activeQueue.hint}</p> : null}
            </div>
          ) : (
            <ul className={`glass-rows ${queue === "closed" && resolvedLoading ? "opacity-50" : ""}`}>
              {list.map((c) => (
                <li key={c.id}>
                  <QueueRow
                    c={c}
                    agent={c.assigned_to ? agents[c.assigned_to] : undefined}
                    conversion={conversions?.ready ? conversions.byId[c.id] : undefined}
                    active={openId === c.id}
                    // Clicking the open conversation again closes it.
                    onOpen={() => setOpenId((cur) => (cur === c.id ? null : c.id))}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>

        {queue === "closed" && resolvedTotal ? (
          <div className="glass-table-foot flex items-center gap-2 px-3 py-2 text-xs text-ink-muted">
            <span className="tabular-nums">
              {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, resolvedTotal)} of{" "}
              {resolvedTotal.toLocaleString()}
            </span>
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={page === 0 || resolvedLoading}
                aria-label="Previous page"
                className="rounded-lg border border-white bg-white/70 p-1 text-ink-secondary shadow-sm transition hover:bg-white disabled:opacity-40"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="px-1 tabular-nums">
                Page {page + 1} of {pages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                disabled={page + 1 >= pages || resolvedLoading}
                aria-label="Next page"
                className="rounded-lg border border-white bg-white/70 p-1 text-ink-secondary shadow-sm transition hover:bg-white disabled:opacity-40"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        ) : null}
      </aside>

      {/* ───────────── Conversation ───────────── */}
      <section className={`${openId ? "flex" : "hidden md:flex"} glass-card relative min-w-0 flex-1 flex-col overflow-hidden`}>
        {!openId ? (
          <Overview conversions={conversions} ratings={ratings} waiting={counts.needs_human} />
        ) : threadMissing ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-ink-muted">
            That conversation no longer exists.
            <button type="button" onClick={() => setOpenId(null)} className="glass-btn">
              Back to the inbox
            </button>
          </div>
        ) : !threadOf || threadOf.id!==openId ? (
          <div className="flex-1 p-4">
            <ListSkeleton rows={6} label="Loading conversation…" />
          </div>
        ) : (
          <>
            <div className="border-b border-brand-900/8 px-4 py-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setOpenId(null)}
                  aria-label="Back to the inbox"
                  className="-ml-1 rounded-lg p-1 text-ink-muted hover:bg-white/70 md:hidden"
                >
                  <ArrowLeft size={18} />
                </button>
                <span className="hidden sm:block">
                  <Avatar c={threadOf} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h2 className="truncate text-base font-semibold text-ink">{who(threadOf)}</h2>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_CHIP[threadOf.status]}`}>
                      {STATUS_LABEL[threadOf.status]}
                      {threadOf.status === "human" && threadOf.assigned_to && agents[threadOf.assigned_to]
                        ? ` · ${agents[threadOf.assigned_to]}`
                        : ""}
                    </span>
                    {threadOf.refund_requested ? (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                        Refund request
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-ink-muted">
                    {storeName(threadOf.store)}
                    {threadOf.channel === "wholesale" ? " · Wholesale" : ""}
                    <span className="xl:hidden">
                      {threadOf.email ? ` · ${threadOf.email}` : ""}
                      {threadOf.phone ? ` · ${threadOf.phone}` : ""}
                    </span>
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                  {taken ? <button className="glass-btn" disabled={sending || asking} onClick={()=>move(threadOf.id,"human")}>Take over</button> : threadOf.status === "human" ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void move(threadOf.id, "bot")}
                        className="glass-btn"
                        title="The AI answers this conversation again"
                      >
                        <Bot size={15} /> <span className="hidden lg:inline">Back to AI</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void askResolved()}
                        disabled={held || isNote || pendingQuestion}
                        className="glass-btn"
                        title={pendingQuestion ? "Waiting for the customer’s response" : "Ask whether the issue is resolved. Any text in the reply box becomes the question."}
                      >
                        <CircleHelp size={15} /> <span className="hidden lg:inline">{asking ? "Asking…" : pendingQuestion ? "Question sent" : "Ask if resolved"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void move(threadOf.id, "closed")}
                        className="glass-btn glass-btn-primary"
                      >
                        <Check size={15} /> Mark resolved
                      </button>
                    </>
                  ) : threadOf.status === "closed" ? (
                    <button
                      type="button"
                      onClick={() => void move(threadOf.id, "human")}
                      className="glass-btn"
                      title="Reopens it and assigns it to you"
                    >
                      <RotateCcw size={15} /> Reopen
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void move(threadOf.id, "closed")}
                        className="glass-btn"
                      >
                        <Check size={15} /> <span className="hidden sm:inline">Mark resolved</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void move(threadOf.id, "human")}
                        className="glass-btn glass-btn-primary"
                        title="Assigns it to you; the AI stops replying"
                      >
                        <Headphones size={15} /> {threadOf.status === "bot" ? "Take over" : "Take it"}
                      </button>
                    </>
                  )}
                </div>
                {/* Close the conversation (phones use the back arrow). */}
                <button
                  type="button"
                  onClick={() => setOpenId(null)}
                  aria-label="Close conversation"
                  title="Close (Esc)"
                  className="hidden shrink-0 rounded-lg p-1.5 text-ink-subtle transition hover:bg-white/70 hover:text-ink md:block"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {sendError && <p role="alert" className="px-4 py-2 text-sm text-critical">{sendError}</p>}
            {changed && !taken && <p role="alert" className="px-4 py-2 text-sm text-warning">This ticket changed. Your reply is still here. <button type="button" className="underline" onClick={()=>drafts.review(threadOf.reply_version)}>I’ve reviewed the latest conversation</button></p>}
            {drafts.attached && <p className="px-4 py-2 text-sm">Finish this note with attachments in Chat.</p>}
            <div
              ref={scrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                if (atBottom.current && newBelow) setNewBelow(false);
              }}
              className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
            >
              <div className="mx-auto max-w-3xl">
                {thread.map((m, i) => {
                  const prev = thread[i - 1];
                  const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
                  // Messages from the same person a few minutes apart read as one turn.
                  const joined =
                    !newDay &&
                    !!prev &&
                    prev.role === m.role &&
                    (m.role === "user" || m.role === "assistant" || m.role === "agent") &&
                    prev.author_name === m.author_name &&
                    prev.kind === m.kind &&
                    new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60_000;
                  return (
                    <div key={m.id} className={i === 0 ? "" : joined ? "mt-1" : "mt-3.5"}>
                      {newDay ? (
                        <p className="mb-3.5 text-center">
                          <span className="inline-block rounded-full border border-white bg-white/65 px-2.5 py-0.5 text-[11px] font-medium text-ink-muted shadow-sm">
                            {dayLabel(m.created_at)}
                          </span>
                        </p>
                      ) : null}
                      <Bubble m={m} joined={joined} />
                    </div>
                  );
                })}

                {threadOf.status === "closed" ? (
                  <p className="mt-4 rounded-xl border border-white bg-sky-50/80 px-3 py-2 text-center text-xs text-sky-900">
                    <span className="font-medium">
                      {(threadOf.resolved_by && RESOLVED_BY[threadOf.resolved_by]) || "Resolved"}
                      {threadOf.resolved_at ? ` · ${clock(threadOf.resolved_at)}` : ""}
                    </span>
                    {threadOf.resolution ? ` · ${threadOf.resolution}` : ""}
                  </p>
                ) : threadOf.customer_resolved === false ? (
                  <p className="mt-4 rounded-xl border border-white bg-rose-50/80 px-3 py-2 text-center text-xs text-rose-800">
                    The customer said they still need help.
                  </p>
                ) : null}
              </div>
            </div>

            {newBelow ? (
              <div className="pointer-events-none relative h-0">
                <button
                  type="button"
                  onClick={() => toBottom(true)}
                  className="glass-btn glass-btn-primary pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2"
                  style={{ height: "2rem", fontSize: "0.75rem" }}
                >
                  <ArrowDown size={13} /> New message
                </button>
              </div>
            ) : null}

            {/* Composer. The right gap below xl keeps Send clear of Ask Sage. */}
            <div className="border-t border-brand-900/8 bg-white/35 px-4 pb-[4.5rem] pt-3 md:pb-3 md:pr-40 xl:pr-4">
              <div className="mx-auto max-w-3xl">
                {/* Ready-made replies. Picking one fills the box; nothing sends until you do. */}
                {!isNote && threadOf.status !== "closed" && !draft.trim() && (
                  <div className="mb-2">
                    {shownSuggestions.length > 0 ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 text-[11px] font-medium text-gray-500">
                          <Sparkles size={11} className="text-amber-500" />
                          Suggested replies
                          <button
                            type="button"
                            onClick={() => openId && suggestKey && void fetchSuggestions(openId, suggestKey)}
                            disabled={suggesting}
                            className="inline-flex items-center gap-1 text-gray-400 hover:text-gray-700 disabled:opacity-50"
                            title="Write three different ones"
                          >
                            {suggesting ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />}
                            New ones
                          </button>
                        </div>
                        <div className="grid gap-1.5 sm:grid-cols-3">
                          {shownSuggestions.map((r, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => pickSuggestion(r.text)}
                              title="Put this in the reply box"
                              className="rounded-xl border border-white bg-white/75 px-3 py-2 text-left shadow-sm ring-1 ring-brand-900/5 transition hover:-translate-y-px hover:bg-white hover:ring-brand-500/35"
                            >
                              <span className="block text-[11px] font-semibold text-brand-800">{r.label}</span>
                              <span className="mt-0.5 line-clamp-3 block text-xs text-gray-600">{r.text}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : suggesting ? (
                      <p className="flex items-center gap-1.5 text-[11px] text-gray-500">
                        <Loader2 size={11} className="animate-spin" /> Writing suggested replies…
                      </p>
                    ) : (
                      suggestKey && (
                        <button
                          type="button"
                          onClick={() => openId && void fetchSuggestions(openId, suggestKey)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white bg-white/75 px-3 py-1 text-[11px] font-medium text-ink-secondary shadow-sm ring-1 ring-brand-900/5 transition hover:bg-white hover:ring-brand-500/35"
                        >
                          <Sparkles size={11} className="text-amber-500" /> Suggest replies
                        </button>
                      )
                    )}
                  </div>
                )}
                {/* One box: what you type on top, who sees it and Send underneath. */}
                <div
                  className={`rounded-2xl border shadow-sm transition focus-within:ring-2 ${
                    isNote
                      ? "border-amber-200 bg-amber-50/90 focus-within:ring-amber-300/60"
                      : "border-white bg-white/85 ring-1 ring-brand-900/5 focus-within:ring-brand-500/35"
                  }`}
                >
                  <textarea
                    ref={composerRef}
                    disabled={sending || asking}
                    maxLength={4000}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void send();
                      }
                    }}
                    rows={2}
                    placeholder={isNote ? "Write a note for the team…" : `Reply to ${threadOf.name?.split(" ")[0] || "the customer"}…`}
                    className="block max-h-48 min-h-[3.25rem] w-full resize-y bg-transparent px-3.5 pt-3 text-sm text-ink placeholder:text-ink-subtle focus:outline-none"
                  />
                  <div className="flex items-center gap-2.5 px-2.5 pb-2.5 pt-1 text-xs">
                    <div className="flex shrink-0 gap-0.5 rounded-lg bg-brand-900/6 p-0.5">
                      <button
                        type="button"
                        onClick={() => setIsNote(false)}
                        aria-pressed={!isNote}
                        className={`rounded-md px-2.5 py-1 font-medium transition ${
                          !isNote ? "bg-white text-ink shadow-sm" : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        Reply
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsNote(true)}
                        aria-pressed={isNote}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                          isNote ? "bg-amber-200 text-amber-900 shadow-sm" : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        <StickyNote size={11} /> Note
                      </button>
                    </div>
                    <span className={`min-w-0 flex-1 truncate ${isNote ? "text-amber-800" : "text-ink-muted"}`}>
                      {isNote
                        ? "Only the team sees notes."
                        : threadOf.status === "human"
                          ? "The customer sees this in their chat."
                          : threadOf.status === "closed"
                            ? "Replying reopens this and assigns it to you."
                            : "Replying takes this from the AI and assigns it to you."}
                    </span>
                    <span className="hidden shrink-0 text-[11px] text-ink-subtle lg:block">Enter to {isNote ? "save" : "send"} · Shift+Enter for a new line</span>
                    <button
                      type="button"
                      onClick={() => void send()}
                      disabled={!draft.trim() || held}
                      className={isNote ? "glass-btn shrink-0" : "glass-btn glass-btn-primary shrink-0"}
                      style={isNote ? { background: "#d97706", color: "#fff", borderColor: "#d97706" } : undefined}
                    >
                      {sending ? <Loader2 size={14} className="animate-spin" /> : isNote ? <StickyNote size={14} /> : <Send size={14} />}
                      {isNote ? "Save" : "Send"}
                    </button>
                  </div>
                </div>
                {/* Modify this response: rewrite whatever is in the box. */}
                {!isNote && draft.trim() && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                      <Sparkles size={11} className="text-amber-500" /> Modify this response
                    </span>
                    {["Shorter", "Warmer", "More formal"].map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={modifying}
                        onClick={() => void modifyDraft(q)}
                        className="rounded-full border border-white bg-white/75 px-2.5 py-0.5 text-[11px] text-ink-secondary shadow-sm ring-1 ring-brand-900/5 transition hover:bg-white hover:ring-brand-500/35 disabled:opacity-50"
                      >
                        {q}
                      </button>
                    ))}
                    <input
                      value={modifyText}
                      onChange={(e) => setModifyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void modifyDraft(modifyText);
                        }
                      }}
                      disabled={modifying}
                      placeholder="or say how, e.g. offer to send a replacement"
                      className="min-w-[180px] flex-1 rounded-full border border-white bg-white/75 px-3 py-0.5 text-[11px] shadow-sm ring-1 ring-brand-900/5 focus:outline-none focus:ring-brand-500/40 disabled:opacity-50"
                    />
                    {modifying && <Loader2 size={12} className="animate-spin text-gray-400" />}
                  </div>
                )}
                {suggestError && !isNote && <p className="mt-1 text-[11px] text-rose-600">{suggestError}</p>}
              </div>
            </div>
          </>
        )}
      </section>

      {/* ───────────── Customer ───────────── */}
      {openId && threadOf ? (
        <aside className="glass-card hidden w-72 shrink-0 flex-col overflow-y-auto pb-24 xl:flex">
          <div className="flex flex-col items-center border-b border-brand-900/6 px-4 pb-4 pt-5 text-center">
            <Avatar c={threadOf} size="lg" />
            <p className="mt-2.5 max-w-full truncate text-sm font-semibold text-ink">{who(threadOf)}</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
              <StoreChip store={threadOf.store} />
              {threadOf.channel === "wholesale" ? "Wholesale" : "Shopper"}
            </p>
          </div>
          <Panel title="Contact">
            {threadOf.email ? (
              <ContactLine
                icon={<Mail size={13} />}
                text={threadOf.email}
                href={`mailto:${threadOf.email}`}
                copied={copied === threadOf.email}
                onCopy={() => copy(threadOf.email!)}
              />
            ) : (
              <p className="mt-1.5 flex items-center gap-2 text-xs text-gray-400">
                <Mail size={13} /> No email yet
              </p>
            )}
            {threadOf.phone ? (
              <ContactLine
                icon={<Phone size={13} />}
                text={threadOf.phone}
                href={`tel:${threadOf.phone}`}
                copied={copied === threadOf.phone}
                onCopy={() => copy(threadOf.phone!)}
              />
            ) : (
              <p className="mt-1.5 flex items-center gap-2 text-xs text-gray-400">
                <Phone size={13} /> No phone yet
              </p>
            )}
          </Panel>

          <Panel title="This chat">
            <dl className="space-y-1.5 text-xs">
              <Fact label="Store">
                {storeName(threadOf.store)}
                {threadOf.channel === "wholesale" ? " · Wholesale" : ""}
              </Fact>
              <Fact label="Started">{clock(threadOf.created_at)}</Fact>
              <Fact label="Messages">{threadOf.message_count}</Fact>
              {threadOf.assigned_to && agents[threadOf.assigned_to] ? (
                <Fact label="With">{agents[threadOf.assigned_to]}</Fact>
              ) : null}
              {threadOf.page_url ? (
                <Fact label="Page">
                  {/^https?:\/\//.test(threadOf.page_url) ? (
                    <a
                      href={threadOf.page_url}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all text-gray-700 underline decoration-gray-300 hover:decoration-gray-500"
                    >
                      {threadOf.page_url.replace(/^https?:\/\/[^/]+/, "") || "/"}
                    </a>
                  ) : (
                    <span className="break-all">{threadOf.page_url}</span>
                  )}
                </Fact>
              ) : null}
            </dl>
            {conversion?.bagAdds || conversion?.orderNumber ? (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {conversion.bagAdds ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    <ShoppingBag size={11} /> {conversion.bagAdds} added to bag
                  </span>
                ) : null}
                {conversion.orderNumber ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    <Receipt size={11} /> Order #{conversion.orderNumber}
                    {conversion.paid ? " · paid" : ""}
                  </span>
                ) : null}
              </div>
            ) : null}
          </Panel>

          {threadOf.csat_rating ? (
            <Panel title="Rating">
              <p className="text-sm tracking-wider text-amber-500">{stars(threadOf.csat_rating)}</p>
              <p className="mt-0.5 text-xs text-gray-500">
                For {threadOf.csat_agent_id && agents[threadOf.csat_agent_id] ? agents[threadOf.csat_agent_id] : "the rep"}
              </p>
              {threadOf.csat_comment ? (
                <p className="mt-1.5 text-xs italic text-gray-600">&ldquo;{threadOf.csat_comment}&rdquo;</p>
              ) : null}
            </Panel>
          ) : null}

          <Panel title={`Earlier chats${related.length ? ` (${related.length})` : ""}`}>
            {related.length === 0 ? (
              <p className="text-xs text-gray-400">This is their first conversation.</p>
            ) : (
              <ul className="-mx-2 space-y-0.5">
                {related.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => setOpenId(r.id)}
                      className="w-full rounded-lg px-2 py-1.5 text-left transition hover:bg-white/70"
                    >
                      <p className="line-clamp-2 text-xs text-gray-800">{r.subject || "(no message)"}</p>
                      <p className="mt-0.5 text-[11px] text-gray-400">
                        {ago(r.last_message_at)} · {STATUS_LABEL[r.status]} · {r.message_count} msgs
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      ) : null}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-brand-900/6 px-4 py-3.5 last:border-b-0">
      <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-16 shrink-0 text-gray-400">{label}</dt>
      <dd className="min-w-0 text-gray-700">{children}</dd>
    </div>
  );
}

function ContactLine({
  icon,
  text,
  href,
  copied,
  onCopy,
}: {
  icon: React.ReactNode;
  text: string;
  href: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="group mt-1.5 flex items-center gap-2 text-xs">
      <span className="text-gray-400">{icon}</span>
      <a href={href} className="min-w-0 truncate text-gray-700 hover:underline">
        {text}
      </a>
      <button
        type="button"
        onClick={onCopy}
        aria-label={`Copy ${text}`}
        title="Copy"
        className="ml-auto shrink-0 rounded p-0.5 text-gray-300 hover:text-gray-700"
      >
        {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
      </button>
    </div>
  );
}

/** One message in the transcript. Customer on the left, us on the right. */
function Bubble({ m, joined = false }: { m: Message; joined?: boolean }) {
  if (m.role === "system") {
    return <p className="text-center text-[11px] italic text-gray-400">{m.content}</p>;
  }
  if (m.role === "note") {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-amber-200/80 bg-amber-50/85 px-3 py-2 shadow-sm">
        <p className="flex items-center gap-1 text-[11px] font-medium text-amber-700">
          <StickyNote size={11} /> Note · {m.author_name ?? "Team"} · {timeOnly(m.created_at)}
        </p>
        <p className="mt-0.5 whitespace-pre-wrap text-sm text-amber-900">{m.content}</p>
      </div>
    );
  }
  const fromShopper = m.role === "user";
  const showText = m.content !== "(sent a photo)" || !m.attachments?.length;
  return (
    <div className={fromShopper ? "flex justify-start" : "flex justify-end"}>
      <div className="max-w-[78%]">
        <p className={`mb-1 items-center gap-1 text-[11px] text-ink-subtle ${joined ? "hidden" : "flex"} ${fromShopper ? "" : "justify-end"}`}>
          {fromShopper ? (
            "Customer"
          ) : m.role === "agent" ? (
            <>
              {m.author_name ?? "Team"}
              {m.kind === "resolution_check" ? (
                <span className="rounded bg-sky-50 px-1 text-sky-700">asked if resolved</span>
              ) : null}
            </>
          ) : (
            <>
              <Bot size={11} /> AI
            </>
          )}
          <span>· {timeOnly(m.created_at)}</span>
        </p>
        {m.attachments?.length ? <PhotoGrid items={m.attachments} /> : null}
        {showText ? (
          <div
            title={clock(m.created_at)}
            className={`w-fit whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
              fromShopper
                ? "rounded-bl-md border border-white bg-white/90 text-ink shadow-sm ring-1 ring-brand-900/5"
                : m.role === "agent"
                  ? "ml-auto rounded-br-md bg-gradient-to-b from-brand-600 to-brand-700 text-white shadow-sm"
                  : "ml-auto rounded-br-md border border-white/70 bg-brand-900/7 text-ink"
            }`}
          >
            {m.content}
          </div>
        ) : null}
        {m.tools?.length ? <ToolTrace tools={m.tools} /> : null}
      </div>
    </div>
  );
}

/** One conversation in the queue. */
function QueueRow({
  c,
  agent,
  conversion,
  active,
  onOpen,
}: {
  c: Conversation;
  agent?: string;
  conversion?: { bagAdds: number; orderNumber: number | null; paid: boolean };
  active: boolean;
  onOpen: () => void;
}) {
  const closed = c.status === "closed";
  const stamp = closed ? c.resolved_at ?? c.last_message_at : c.last_message_at;
  const waiting = c.status === "needs_human";
  // A quarter of an hour unanswered is long for a chat: it turns red.
  const overdue = waiting && minsSince(stamp) >= 15;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? "true" : undefined}
      className={`relative flex w-full gap-3 px-3.5 py-3 text-left transition-colors ${
        active ? "bg-white/85" : "hover:bg-white/55"
      }`}
    >
      {active ? <span className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-brand-600" /> : null}
      <span className="relative mt-0.5 h-9">
        <Avatar c={c} />
        {c.agent_unread ? (
          <span
            className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white"
            title="New message from the customer"
          />
        ) : null}
      </span>
      <span className="block min-w-0 flex-1">
      <div className="flex items-baseline gap-2">
        <span
          className={`min-w-0 flex-1 truncate text-sm text-ink ${c.agent_unread ? "font-semibold" : "font-medium"}`}
        >
          {who(c)}
        </span>
        <span
          className={`shrink-0 text-[11px] tabular-nums ${
            overdue ? "font-semibold text-red-600" : waiting ? "font-medium text-amber-700" : "text-ink-subtle"
          }`}
          title={clock(stamp)}
        >
          {waiting ? `waiting ${ago(stamp)}` : ago(stamp)}
        </span>
      </div>
      <p className={`mt-0.5 line-clamp-2 text-[13px] leading-snug ${c.agent_unread ? "text-ink-secondary" : "text-ink-muted"}`}>
        {c.subject || "(no message yet)"}
      </p>
      {closed && c.resolution ? (
        <p className="mt-1 line-clamp-1 text-xs text-sky-800">→ {c.resolution}</p>
      ) : null}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-subtle">
        <StoreChip store={c.store} />
        {c.channel === "wholesale" ? <span className="rounded bg-brand-900/6 px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary">Wholesale</span> : null}
        {c.refund_requested ? (
          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">Refund</span>
        ) : null}
        {c.has_attachments ? (
          <span title="The customer sent photos" className="text-sky-600">
            <Camera size={12} />
          </span>
        ) : null}
        {conversion?.orderNumber ? (
          <span
            title={conversion.paid ? "Paid order after this chat" : "Order placed after this chat"}
            className="inline-flex items-center gap-0.5 font-medium text-emerald-700"
          >
            <Receipt size={11} /> #{conversion.orderNumber}
          </span>
        ) : conversion?.bagAdds ? (
          <span title={`${conversion.bagAdds} added to bag from chat`} className="inline-flex items-center gap-0.5 font-medium text-emerald-700">
            <ShoppingBag size={11} /> {conversion.bagAdds}
          </span>
        ) : null}
        {c.csat_rating ? (
          <span title={c.csat_comment ?? "Customer rating"} className="tracking-wider text-amber-500">
            {stars(c.csat_rating)}
          </span>
        ) : null}
        <span className="ml-auto truncate">
          {closed
            ? c.resolved_by === "ai"
              ? "by the AI"
              : c.resolved_by === "auto"
                ? "customer left"
                : c.resolved_by === "agent"
                  ? "by the team"
                  : ""
            : agent
              ? `with ${agent}`
              : ""}
        </span>
      </div>
      </span>
    </button>
  );
}

/** What the middle shows before a conversation is picked: how chat is doing. */
function Overview({
  conversions,
  ratings,
  waiting,
}: {
  conversions: Conversions | null;
  ratings: RepRating[];
  waiting: number;
}) {
  const s = conversions?.ready ? conversions.summary : null;
  return (
    <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-8">
      <div className="w-full max-w-xl">
        <div className="text-center">
          <span
            className={`mx-auto grid h-14 w-14 place-items-center rounded-full ring-1 ring-white ${
              waiting > 0 ? "bg-amber-100 text-amber-700" : "bg-brand-100/80 text-brand-700"
            }`}
          >
            {waiting > 0 ? <Headphones size={24} /> : <MessageSquare size={24} />}
          </span>
          <h2 className="mt-4 text-lg font-semibold text-ink">
            {waiting > 0
              ? `${waiting} ${waiting === 1 ? "customer is" : "customers are"} waiting`
              : "Nobody is waiting"}
          </h2>
          <p className="mt-1 text-sm text-ink-muted">Pick a conversation on the left to read it and reply.</p>
        </div>

        {s && conversions?.ready ? (
          <div className="mt-8">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
              Chat, last {conversions.days} days
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: "Chats", value: s.chats.toLocaleString(), sub: "conversations started" },
                { label: "Added to bag", value: pct(s.chatsWithAdd, s.chats), sub: `${s.chatsWithAdd} chats · ${usd(s.addValue)}` },
                { label: "Ordered after chat", value: pct(s.orders, s.chats), sub: `${s.orders} orders · ${s.paidOrders} paid` },
                { label: "Paid revenue", value: usd(s.paidRevenue), sub: "from chat-assisted orders" },
              ].map((k) => (
                <div key={k.label} className="rounded-2xl border border-white bg-white/65 px-4 py-3 shadow-sm ring-1 ring-brand-900/5">
                  <p className="text-xs text-ink-muted">{k.label}</p>
                  <p className="mt-0.5 text-xl font-semibold tabular-nums text-ink">{k.value}</p>
                  <p className="text-[11px] text-ink-subtle">{k.sub}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {ratings.length ? (
          <div className="mt-6">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
              Customer ratings, last 90 days
            </p>
            <div className="flex flex-wrap gap-1.5">
              {ratings.map((r) => (
                <span
                  key={r.agentId}
                  className="inline-flex items-center gap-1 rounded-full border border-white bg-white/70 px-2.5 py-1 text-xs shadow-sm ring-1 ring-brand-900/5"
                >
                  <span className="font-medium text-gray-800">{r.name}</span>
                  <span className="text-amber-500">★</span>
                  <span className="tabular-nums text-gray-700">{r.avg.toFixed(1)}</span>
                  <span className="text-gray-400">({r.count})</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
