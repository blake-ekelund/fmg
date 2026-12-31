"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, CalendarClock, Check, Download, FileSpreadsheet, Undo2, History, Loader2, Paperclip, Send, Sparkles, SquarePen, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useUser } from "@/components/UserContext";
import { isAppPath, renderMarkdown } from "@/lib/help/markdown";
import type { PublishConfirm } from "@/lib/assistant/helpTools";
import type { ImportCard } from "@/lib/imports/store";
import { readFromName } from "@/lib/imports/readFrom";
import type { DirectReview } from "@/lib/assistant/direct";
import type { Inbox } from "@/lib/chat";
import { projectCommand } from "@/lib/chatProject";
import { canGenerate } from "@/lib/images/higgsfield";
import { canOpenPath } from "@/components/navConfig";
import { Back } from "@/components/chat/ui";
import { draftStore, useDraft } from "@/components/chat/useDraft";
import SageRecap from "@/components/chat/SageRecap";
import ProductProject from "@/components/chat/ProductProject";
import ReviewChange from "@/components/chat/ReviewChange";
import { TurnReply, recoverMessages, runningTurn, interrupted, TURN_STALE, type TurnEvent, type TurnMessage as ChatMessage } from "@/lib/assistant/turn";
import type { ToolAction as ChatAction } from "@/lib/assistant/helpTools";

const ReviewPhoto=dynamic(()=>import("@/components/sage/ReviewPhoto"),{ssr:false});

/**
 * Sage, the floating assistant bottom-right on every internal page. Staff ask
 * "how do I…" questions, or ask Sage to do something — draft an email
 * template, add a task, write a social or blog post, look up stock or a
 * customer. /api/help/assistant answers from the user guide in lib/help and
 * the role-gated tools in lib/assistant/helpTools.ts. Everything it creates is
 * a draft, shown here as an "Open" button.
 *
 * Mounted once in LayoutShell, so the conversation survives client-side
 * navigation (and is mirrored to sessionStorage to survive a reload).
 */

/** "Thu, Oct 23, 9:00 AM" in Central time. */
const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Chicago",
  });

/** The schedule / publish request behind a confirmation card — the same calls the Social and Blog pages make. */
function publishRequest(c: PublishConfirm): { url: string; method: "PATCH" | "POST"; body: unknown } {
  if (c.kind === "social") {
    return c.mode === "publish_now"
      ? { url: `/api/social/posts/${c.id}/publish`, method: "POST", body: {} }
      : { url: `/api/social/posts/${c.id}`, method: "PATCH", body: { scheduled_at: c.when, action: "schedule" } };
  }
  return {
    url: `/api/marketing/blog/${c.id}`,
    method: "PATCH",
    body: c.mode === "publish_now" ? { status: "published" } : { status: "scheduled", publish_at: c.when },
  };
}
/* Attachments: text files only (e.g. an Amazon settlement report), kept for
   the current chat and resent each turn so Sage's tools can read them. Never
   saved with the conversation. */
type Attachment = { name: string; text: string };
const MAX_FILE_BYTES = 1_500_000;
const FILE_ACCEPT = ".txt,.tsv,.csv,.xlsx,.xls,.pdf,.jpg,.jpeg,.png,.webp,text/plain,text/csv,text/tab-separated-values,image/jpeg,image/png,image/webp,application/pdf";
/* Photos and PDFs are read into text by /api/help/read-file; these are the
   limits of what it takes. */
const MAX_PICTURE_BYTES = 4_000_000;
const MAX_PHOTO_SIDE = 2200;

/** A file as base64, without the "data:…;base64," prefix. */
const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("That file couldn't be read."));
    reader.readAsDataURL(blob);
  });

/** Phone photos are huge: shrink to a size that still reads clearly. */
async function shrinkPhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= MAX_PICTURE_BYTES && /jpeg|png|webp/.test(file.type)) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("That photo couldn't be read."))), "image/jpeg", 0.85));
}

type HistoryItem = { id: string; title: string; updated_at: string };

/** "2:14 PM" today, "Yesterday", "Mon", or "Oct 3". */
function when(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const days = Math.floor((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days === 0) return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString("en-US", { weekday: "short" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/* What the server sees of past turns: what Sage made rides along as text so
   follow-ups ("change its subject line") know which one. */
const forApi = (m: ChatMessage) => ({
  role: m.role,
  content: m.files?.length
    ? `${m.content}\n\n[Attached: ${m.files.join(", ")}]`
    : m.actions?.length
    ? `${m.content}\n\n[Shown: ${m.actions
        .map((a) =>
          "href" in a
            ? `${a.label} → ${a.href}`
            : "review" in a
              ? `${a.label} — ${a.review.state ?? "awaiting click"} ${a.review.result ?? ""} ${JSON.stringify(a.review.details).slice(0,1800)}`
            : "import" in a
              ? `${a.label} — import card ${a.import.id}: ${a.import.cancelled ? "user cancelled, nothing changed" : a.import.status === "applied" ? `user clicked Apply (${a.import.result ?? "done"})` : a.import.status === "undone" ? `user undid it (${a.import.result ?? "undone"})` : "waiting for the user to click Apply"}`
            : "confirm" in a
              ? `${a.label} — ${a.confirm.state === "done" ? `user confirmed: ${a.confirm.result}` : a.confirm.state === "cancelled" ? "user cancelled" : "waiting for the user to click"}`
              : a.label,
        )
        .join("; ")}]`
    : m.content,
});

// Private history and the ordinary panel are separate. Keep only the active
// conversation pointer in tab storage while a job runs, never attachment text.
type SavedChat = {id:string;messages:ChatMessage[];updated_at:string};
function changed(href:string) {
  const path=href.split("?")[0];
  if (path.startsWith("/reports/")) window.dispatchEvent(new Event(SAGE_REPORT_EVENT));
  if (path.startsWith("/projects/") || path.startsWith("/task-list")) window.dispatchEvent(new Event("fmg:projects"));
  if (path === "/storefronts/discounts") window.dispatchEvent(new Event(SAGE_DISCOUNT_EVENT));
  if (path.startsWith("/studio/")) window.dispatchEvent(new CustomEvent("fmg:studio",{detail:path}));
}
const STORAGE_KEY = "fmg-help-chat";
const OPEN_EVENT = "fmg:open-help";

/** Open Sage from anywhere (e.g. the /help page), optionally asking a question. */
export function openHelpAssistant(question?: string, opts: { fresh?: boolean } = {}) {
  const detail: OpenDetail = question && opts.fresh ? { question, fresh: true } : (question ?? null);
  window.dispatchEvent(new CustomEvent<OpenDetail>(OPEN_EVENT, { detail }));
}

function newChatKey(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
}

type OpenDetail = string | { conversationId: string } | { question: string; fresh: true } | null;

/** Fired when Sage creates or changes a saved report, so an open Reports page reloads. */
export const SAGE_REPORT_EVENT = "fmg:sage-report";

/** Fired when Sage creates a discount code, so an open Discounts page reloads. */
export const SAGE_DISCOUNT_EVENT = "fmg:sage-discount";

/** Open Sage on a saved conversation (the sidebar's Recent chats). */
export function openSageConversation(conversationId: string) {
  window.dispatchEvent(new CustomEvent<OpenDetail>(OPEN_EVENT, { detail: { conversationId } }));
}

/** Fired when the saved history changes, so the sidebar list can refresh. */
export const SAGE_HISTORY_EVENT = "fmg:sage-history";
const historyChanged = () => window.dispatchEvent(new Event(SAGE_HISTORY_EVENT));

const DELETE_EVENT = "fmg:sage-delete";
/** Delete one of the user's saved chats (the sidebar's Recent chats trash). */
export function deleteSageConversation(conversationId: string) {
  window.dispatchEvent(new CustomEvent<string>(DELETE_EVENT, { detail: conversationId }));
}

/* Starter questions, by what the person does all day. The last one is always
   about the page they're on, so there's something to click anywhere. */
const SUGGESTIONS_BY_ROLE: Record<string, string[]> = {
  owner: [
    "How are sales this month compared with last year?",
    "What needs my approval today?",
    "Which wholesale customers are at risk of leaving?",
  ],
  admin: [
    "How are sales this month compared with last year?",
    "Which products are running low on stock?",
    "Create a discount code",
  ],
  marketing: [
    "Draft an NI holiday gift email for D2C shoppers",
    "Create a discount code",
    "Rewrite a product description",
  ],
  operations: [
    "Find a customer's order",
    "Is a product in stock?",
    "Which discount codes are live right now?",
  ],
  sales: [
    "Which of my customers haven't ordered this year?",
    "What are our best sellers this quarter?",
    "Look up a customer",
  ],
};
const DEFAULT_SUGGESTIONS = [
  "Which products are running low on stock?",
  "Pull a report of wholesale customers who haven't ordered in 2026",
  "Draft an NI holiday gift email for D2C shoppers",
];
const suggestionsFor = (role: string | null | undefined) => [
  ...(SUGGESTIONS_BY_ROLE[role ?? ""] ?? DEFAULT_SUGGESTIONS),
  "What can I do on this page?",
  "Something isn't working",
];

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

type Direct = {inbox:Inbox;back:()=>void;active:boolean};
const directHistory="/api/chat/sage/history";
export default function HelpAssistant({direct}:{direct?:Direct}={}) {
  const pathname = usePathname();
  const { profile } = useUser();
  const userId = profile?.id ?? null;
  const firstName = profile?.first_name?.trim() || "";
  const viewer=direct?.inbox.me;
  const canProject=!!direct && canGenerate(profile?.access) && canOpenPath(profile?.access || null,"/products");
  const [project,setProject]=useState<string|null>(null);
  const [restoring,setRestoring]=useState(!!direct);
  const version=useRef<string|null>(null);
  const [working,setWorking]=useState<string|null>(null);
  const historyUrl=direct?directHistory:"/api/help/conversations";
  const historyHeaders=async()=>({...await authHeader(),...(viewer?{"x-fmg-viewer":viewer}:{})});
  const suggestions = direct ? [
    ...(canOpenPath(profile?.access??null,"/studio")?["Create a D2C social post for Natural Inspirations featuring Agave Pear."]:[]),
    ...(canProject ? ["Prepare five lifestyle images for Agave Pear hand wash, rewrite the description and create a review task for Brooke."] : []),
    "Summarize my open tasks and help me decide what to do first.",
    "What can you do across my FMG apps?",
  ] : suggestionsFor(profile?.access);
  const router = useRouter();
  const [panelOpen, setOpen] = useState(false);
  const open=direct?direct.active:panelOpen;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // Latest transcript for handlers that run after a click (confirmation cards).
  const messagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  // Files attached in this chat (name → text), and the ones waiting to go with the next message.
  const filesRef = useRef<Map<string, string>>(new Map());
  const [pendingFiles, setPendingFiles] = useState<Attachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // The photo or PDF being read into text right now.
  const [reading, setReading] = useState<string | null>(null);
  const clearFiles = () => {
    filesRef.current = new Map();
    setPendingFiles([]);
  };
  const [streaming, setBusy] = useState(false);
  const [resume,setResume]=useState<{id:string;since:number;turnId?:string}|null>(null);
  const busy=streaming || !!resume;
  const epoch=useRef(0);
  const activeKey=(viewer || userId)?`${STORAGE_KEY}:active:${viewer?"dm":"ask"}:${viewer || userId}`:null;
  function remember(id:string|null,turnId?:string) {
    if(!activeKey)return;
    try {
      if(id)sessionStorage.setItem(activeKey,JSON.stringify({id,since:Date.now(),turnId}));
      else sessionStorage.removeItem(activeKey);
    } catch { /* history is also accessible on the server */ }
  }
  function detach() {
    epoch.current++;
    setBusy(false);
    setResume(null);
    setStatus(null);
    version.current=null;
  }
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  // The saved conversation this chat belongs to (null until its first save).
  const [conversationId, setConversationId] = useState<string | null>(null);
  const draftScope=viewer?"sage:dm:":"sage:ask:";
  const composer=useDraft(viewer || userId,draftScope+(conversationId||"new"));
  const input=composer.text;
  const setInput=(text:string)=>composer.edit(text);
  const conversationIdRef = useRef<string | null>(null);
  conversationIdRef.current = conversationId;
  // One key per chat, sent with every question so the usage log can show a
  // chat's questions together. A new chat gets a new key.
  const chatKeyRef = useRef<string>(newChatKey());
  const [view, setView] = useState<"chat" | "history">("chat");
  const [history, setHistory] = useState<{ ready: boolean; items: HistoryItem[]; error?: string } | null>(null);
  // A reply landed while the panel was closed — the launcher says so.
  const [hasUnread, setHasUnread] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Latest `open`, read inside the async send() without a stale closure.
  const openRef = useRef(open);
  const audioRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    openRef.current = open;
    if (open) setHasUnread(false);
  }, [open]);

  /* Create/resume the audio context during the send click, so the "done" chime
     is allowed to play later — by then we're outside any user gesture and a
     fresh context would be blocked by the browser's autoplay policy. */
  function unlockAudio() {
    if (!audioRef.current) {
      const Ctx =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) audioRef.current = new Ctx();
    }
    audioRef.current?.resume().catch(() => {});
  }

  /** A soft three-note rising chime, synthesized (no asset). Best-effort. */
  function playChime() {
    const ctx = audioRef.current;
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t = now + i * 0.11;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.1, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /* Tell the user Sage finished: chime when they may not be watching (panel
     closed, other tab, or it took a while); the launcher switches to "Sage is
     done" when the panel is closed; title flag while the tab is in the
     background. */
  function announceDone(ok: boolean, tookMs: number) {
    if(direct)return;
    const watching = openRef.current && !document.hidden;
    if (!watching || tookMs > 4000) playChime();
    if (!openRef.current) setHasUnread(true);
    if (document.hidden) {
      const original = document.title;
      document.title = ok ? "✓ Sage is done" : "Sage hit a snag";
      const restore = () => {
        if (document.hidden) return;
        document.title = original;
        document.removeEventListener("visibilitychange", restore);
      };
      document.addEventListener("visibilitychange", restore);
    }
  }

  /* Restore / persist the open conversation for this browser tab (the saved
     history lives server-side; this just survives a reload mid-chat).

     Chats are private: the tab copy is keyed by the signed-in user, so if
     someone else signs in on the same browser they start empty — they never
     see (or re-save) the previous person's chat. */
  const storageKey = userId && !direct ? `${STORAGE_KEY}:${userId}` : null;
  const [restoredFor, setRestoredFor] = useState<string | null>(null);
  function showChat(c:SavedChat) {
    version.current=c.updated_at;
    conversationIdRef.current=c.id;
    setConversationId(c.id);
    const restored=recoverMessages(c.messages);
    setMessages(restored);
    const pending=runningTurn(restored);
    if(pending)setResume({id:c.id,since:pending.since});
    else { setResume(null); remember(null); }
  }

  // On remount, resume only the signed-in user's original conversation.
  // Reconnect by GET, never by repeating the prompt or running the tools again.
  useEffect(()=>{
    const mine=++epoch.current;
    setBusy(false);
    setResume(null);
    setStatus(null);
    version.current=null;
    let active:{id:string;since:number;turnId?:string}|null=null;
    try { if(activeKey)active=JSON.parse(sessionStorage.getItem(activeKey)??"null"); } catch {}
    if(active?.id) {
      setResume(active);
      setRestoring(false);
    } else if(viewer && draftStore(viewer,"sage:dm:new").read().text){
      setRestoring(false);
    } else if(viewer) {
      setRestoring(true);
      void (async()=>{
        try {
          const res=await fetch(directHistory+"?latest=1",{cache:"no-store",headers:{...await authHeader(),"x-fmg-viewer":viewer}});
          if(!res.ok)throw new Error();
          const {conversation}=await res.json();
          if(mine===epoch.current && conversation)showChat(conversation);
        } catch {
          if(mine===epoch.current)setError("Couldn’t open your last Sage chat. Check History before continuing.");
        } finally {if(mine===epoch.current)setRestoring(false);}
      })();
    }
    const invalidate=()=>{epoch.current++;};
    return invalidate;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- session boundary
  },[activeKey,viewer]);

  useEffect(()=>{
    if(!resume)return;
    const mine=epoch.current;
    let live=true;
    let timer:ReturnType<typeof setTimeout>;
    const since=Date.now();
    setStatus("Sage is still working. You can leave this page.");
    const check=async()=>{
      try {
        const res=await fetch(historyUrl+"?id="+encodeURIComponent(resume.id),{cache:"no-store",headers:await historyHeaders()});
        if(!res.ok)throw new Error();
        const {conversation:c}:{conversation:SavedChat|null}=await res.json();
        if(!live || mine!==epoch.current)return;
        if(c) {
          const run=runningTurn(c.messages);
          // A fast reload may reach the old conversation before the POST
          // has even acquired its slot. Wait for this particular turn.
          const awaiting=resume.turnId && !c.messages.some(m=>m.completedTurnId===resume.turnId || m.running?.id===resume.turnId);
          if(awaiting)throw new Error();
          if(!run) {
            showChat(c);
            setStatus(null);
            setError(null);
            for(const a of c.messages.at(-1)?.actions??[])if("href" in a && isAppPath(a.href))changed(a.href);
            if(!viewer)historyChanged();
            announceDone(!c.messages.at(-1)?.running,Date.now()-resume.since);
            return;
          }
          setMessages(c.messages);
          setConversationId(c.id);
        } else if(Date.now()-since>10_000)throw new Error();
      } catch {
        if(!live || mine!==epoch.current)return;
        if(Date.now()-since>10_000)setStatus("Reconnecting to Sage…");
        if(Date.now()-since>20_000 && navigator.onLine) {
          setError("Couldn’t reconnect to Sage. Check History before trying again.");
          setResume(null);
          setStatus(null);
          return;
        }
      }
      if(Date.now()-since>TURN_STALE+5_000) {
        setError(interrupted);
        setResume(null);
        setStatus(null);
        return;
      }
      timer=setTimeout(check,2000);
    };
    void check();
    return ()=>{live=false;clearTimeout(timer);};
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stop polling when account or conversation changes
  },[resume,activeKey,historyUrl,viewer]);

  useEffect(() => {
    if(viewer)return;
    setMessages([]);
    clearFiles();
    setConversationId(null);
    conversationIdRef.current = null;
    chatKeyRef.current = newChatKey();
    setView("chat");
    setHistory(null);
    setError(null);
    try {
      sessionStorage.removeItem(STORAGE_KEY); // pre-privacy, un-keyed copy
      const saved = storageKey
        ? (JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as {
            messages: ChatMessage[];
            conversationId: string | null;
            chatKey?: string;
            version?:string;
          } | null)
        : null;
      if (saved) {
        setMessages(recoverMessages(saved.messages ?? []));
        version.current=saved.version??null;
        setConversationId(saved.conversationId ?? null);
        if (saved.chatKey && saved.messages?.length) chatKeyRef.current = saved.chatKey;
      }
    } catch {
      /* storage unavailable — start fresh */
    }
    setRestoredFor(storageKey);
  }, [storageKey,viewer]);
  useEffect(() => {
    // Only write once this user's copy has been restored (never under another key).
    if (busy || !storageKey || restoredFor !== storageKey) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ messages:messages.slice(-60), conversationId, chatKey: chatKeyRef.current, version:version.current }));
    } catch {
      /* ignore */
    }
  }, [messages, busy, conversationId, storageKey, restoredFor]);

  // Signing out (from anywhere) wipes this tab's copy of Sage chats.
  useEffect(() => {
    const { data } = supabaseBrowser().auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_OUT") return;
      detach();
      try {
        for (const k of Object.keys(sessionStorage)) if (k.startsWith(STORAGE_KEY)) sessionStorage.removeItem(k);
      } catch {
        /* ignore */
      }
      setMessages([]);
      clearFiles();
      setConversationId(null);
      setOpen(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Only manual interactions with saved cards need a client-side update.
  async function persist(all: ChatMessage[]) {
    const mine=epoch.current;
    try {
      const res = await fetch(historyUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await historyHeaders()) },
        body: JSON.stringify({ id: conversationIdRef.current, messages: all, version:version.current }),
      });
      const j = (await res.json().catch(() => null)) as { id?: string | null; updated_at?:string;error?:string } | null;
      if(mine!==epoch.current)return;
      if (res.ok && j?.id) {
        conversationIdRef.current = j.id;
        setConversationId(j.id);
        version.current=j.updated_at || null;
        if(!viewer)historyChanged();
      }else setError(j?.error || "Couldn’t update this conversation. Check History.");
    } catch {
      if(mine===epoch.current)setError("Couldn’t update this conversation. Check History.");
      /* history is a nice-to-have: never block the chat on it */
    }
  }

  async function openHistory() {
    setView("history");
    setHistory(null);
    try {
      const res = await fetch(historyUrl, { headers: await historyHeaders(), cache: "no-store" });
      const j = (await res.json()) as { ready?: boolean; items?: HistoryItem[]; error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't load your history.");
      setHistory({ ready: j.ready !== false, items: j.items ?? [] });
    } catch (e) {
      setHistory({ ready: true, items: [], error: e instanceof Error ? e.message : "Couldn't load your history." });
    }
  }

  async function loadConversation(id: string) {
    detach();
    const mine=epoch.current;
    remember(null);
    try {
      setRestoring(true);
      const res = await fetch(`${historyUrl}?id=${encodeURIComponent(id)}`, { headers: await historyHeaders(),cache:"no-store" });
      const j = (await res.json()) as { conversation?: SavedChat | null };
      if(mine!==epoch.current)return;
      if (!j.conversation) throw new Error("That conversation couldn't be found.");
      clearFiles();
      showChat(j.conversation);
      if(runningTurn(j.conversation.messages))remember(id);
      setError(null);
      setView("chat");
    } catch (e) {
      if(mine===epoch.current)setHistory((h) => (h ? { ...h, error: e instanceof Error ? e.message : "Couldn't open that." } : h));
    }finally{if(mine===epoch.current)setRestoring(false);}
  }

  async function removeConversation(id: string) {
    if(viewer && !window.confirm("Delete this private Sage conversation? This cannot be undone."))return;
    setHistory((h) => (h ? { ...h, items: h.items.filter((c) => c.id !== id) } : h));
    if (conversationIdRef.current === id) reset();
    try {
      const res=await fetch(`${historyUrl}?id=${encodeURIComponent(id)}`, { method: "DELETE", headers: await historyHeaders() });
      if(!res.ok)throw new Error();
      const removed=draftStore(viewer || userId,draftScope+id);
      removed.clear(removed.read().id);
      if(!viewer)historyChanged();
    } catch {
      if(viewer)setError("Couldn’t remove that conversation. Check History.");
      /* already gone from the list; a failed delete reappears next time */
    }
  }

  // send()/loadConversation() are redeclared each render; the listener reads
  // the latest through refs.
  const sendRef = useRef<(q: string) => void>(() => {});
  const loadRef = useRef<(id: string) => void>(() => {});
  const removeRef = useRef<(id: string) => Promise<void>>(async () => {});
  const resetRef = useRef<() => void>(() => {});
  // A question to ask once a fresh chat has cleared (openHelpAssistant(q, { fresh: true })).
  const pendingRef = useRef<string | null>(null);
  const [freshTick, setFreshTick] = useState(0);
  useEffect(() => {
    if(viewer)return;
    const onOpen = (e: Event) => {
      setOpen(true);
      const d = (e as CustomEvent<OpenDetail>).detail;
      if (typeof d === "string") sendRef.current(d);
      else if (d && "fresh" in d) {
        resetRef.current();
        pendingRef.current = d.question;
        setFreshTick((t) => t + 1);
      } else if (d?.conversationId) loadRef.current(d.conversationId);
    };
    // Deletes from the sidebar go through the same path as the History trash.
    const onDelete = (e: Event) => void removeRef.current((e as CustomEvent<string>).detail);
    window.addEventListener(OPEN_EVENT, onOpen);
    window.addEventListener(DELETE_EVENT, onDelete);
    return () => {
      window.removeEventListener(OPEN_EVENT, onOpen);
      window.removeEventListener(DELETE_EVENT, onDelete);
    };
  }, [viewer]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, busy, open, status]);

  useEffect(() => {
    if (open && !restoring && !viewer) inputRef.current?.focus();
  }, [open,restoring,viewer]);

  useEffect(() => {
    if (!open || viewer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open,viewer]);

  /* Reply links are real anchors; route in-app ones client-side so the shell
     (and this conversation) stays mounted. The panel stays open so the user
     can follow the steps on the page they just landed on. */
  function onTranscriptClick(e: React.MouseEvent) {
    const href = (e.target as HTMLElement).closest("a")?.getAttribute("href");
    if (!href || !isAppPath(href)) return;
    e.preventDefault();
    go(href);
  }

  /* /templates?edit= is read once on mount, so a hard load guarantees the
     editor opens even when we're already on /templates. */
  function go(href: string) {
    if (href.startsWith("/templates?") && pathname === "/templates") window.location.assign(href);
    else router.push(href);
  }

  /* Report buttons: the export route re-runs the query under the user's own
     permissions and returns a CSV, saved via a temporary object URL. */
  const [downloading, setDownloading] = useState<string | null>(null);
  async function download(a: Extract<ChatAction, { download: unknown } | { file: unknown }>) {
    setDownloading(a.label);
    setError(null);
    try {
      const res =
        "file" in a
          ? await fetch(a.file.url, { headers: await authHeader() })
          : await fetch("/api/help/export", {
              method: "POST",
              headers: { "Content-Type": "application/json", ...(await authHeader()) },
              body: JSON.stringify(a.download),
            });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error ?? "Couldn't build that report.");
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "file" in a ? a.file.filename : a.download.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't download that report.");
    } finally {
      setDownloading(null);
    }
  }

  /** Thumbs up / down on an answer — feeds the usage log Blake reads. */
  function rate(index: number, rating: 1 | -1) {
    const id = messages[index]?.usageId;
    if (!id) return;
    setMessages((ms) => ms.map((m, i) => (i === index ? { ...m, rating } : m)));
    void (async () => {
      try {
        await fetch("/api/help/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(await authHeader()) },
          body: JSON.stringify({ id, rating }),
        });
      } catch {
        // A lost rating isn't worth interrupting anyone for.
      }
    })();
  }

  async function send(text: string) {
    const attaching = pendingFiles;
    const names = attaching.map((f) => f.name);
    const q = text.trim() || (names.length ? `Here's ${names.join(", ")}.` : "");
    if (!q || busy || working || restoring || !(viewer || userId)) return;
    if (canProject && !names.length && projectCommand(q)) {
      setProject(q.replace(/^\s*(?:@sage[\s,:]*|\/project\s*)/i,""));
      return;
    }
    if (!direct) unlockAudio();
    const startedAt = Date.now();
    setView("chat");
    setError(null);
    setInput("");
    for (const f of attaching) filesRef.current.set(f.name, f.text);
    setPendingFiles([]);
    const next: ChatMessage[] = [...messages, { role: "user", content: q, ...(names.length ? { files: names } : {}) }];
    setMessages([...next, { role: "assistant", content: "" }]);
    setBusy(true);
    const mine=++epoch.current;
    const turnId=crypto.randomUUID();
    const id=conversationIdRef.current ?? turnId;
    const reply=new TurnReply();
    let accepted=false, saved=false, rejected=false;
    remember(id,turnId);
    try {
      const body=JSON.stringify({
        turnId,version:version.current,viewer:viewer || userId,direct:!!viewer,
        messages:next.map(forApi),pathname,conversationId:conversationIdRef.current,chatId:chatKeyRef.current,
        attachments:[...filesRef.current].map(([name,text])=>({name,text})),
      });
      const res=await fetch("/api/help/assistant",{
        method:"POST",headers:{"Content-Type":"application/json",...(await authHeader())},
        body,keepalive:new Blob([body]).size<60_000,
      });
      if(mine!==epoch.current)return;
      if(!res.ok || !res.body){
        rejected=res.status<500 || res.status===503;
        const j=await res.json().catch(()=>null);
        throw new Error(j?.error ?? "Sage couldn't answer right now.");
      }
      const reader=res.body.getReader();
      const decoder=new TextDecoder();
      let buf="";
      for (;;) {
        const {done,value}=await reader.read();
        if(mine!==epoch.current){ void reader.cancel().catch(()=>{}); return; }
        if(done)break;
        buf+=decoder.decode(value,{stream:true});
        const lines=buf.split("\n");
        buf=lines.pop()??"";
        for(const line of lines){
          if(!line.trim())continue;
          const ev=JSON.parse(line) as TurnEvent;
          if(ev.t==="accepted"){
            accepted=true;
            conversationIdRef.current=ev.id;
            setConversationId(ev.id);
            if(!viewer)historyChanged();
            setStatus("Sage is working. You can leave this page.");
          } else if(ev.t==="saved"){
            saved=true;
            version.current=ev.version;
            if(!viewer)historyChanged();
          } else if(ev.t==="unsaved"){
            saved=true; // Never overwrite a concurrently edited or deleted conversation.
            setError("Couldn’t save this reply to History. Check the app before retrying.");
          } else {
            reply.add(ev,!!viewer);
            if(ev.t==="status")setStatus(ev.v);
            if(ev.t==="text" || ev.t==="action")setStatus(null);
            if(ev.t==="action" && "href" in ev && isAppPath(ev.href))changed(ev.href);
          }
        }
        setMessages([...next,reply.message()]);
      }
      if(accepted && !saved)throw new Error(interrupted);
      if(!accepted && !reply.text && !reply.actions.length)throw new Error(interrupted);
      remember(null);
      announceDone(true, Date.now()-startedAt);
    } catch(e) {
      if(mine!==epoch.current)return;
      if(rejected){
        remember(null);
        setMessages(messages);
        setInput(q);
        setPendingFiles(attaching);
        setError(e instanceof Error?e.message:"Sage couldn’t start.");
      } else {
        setResume({id,since:startedAt,turnId});
      }
    } finally {
      if(mine===epoch.current){
        setBusy(false);
        setStatus(null);
      }
    }
  }

  async function attach(list: FileList | null) {
    if (!list?.length) return;
    setError(null);
    const out: Attachment[] = [];
    for (const f of Array.from(list)) {
      const picture = f.type.startsWith("image/") || f.type === "application/pdf" || /\.(pdf|xlsx|xls)$/i.test(f.name);
      if (!picture && f.size > MAX_FILE_BYTES) {
        setError(`${f.name} is too large to attach (1.5 MB max).`);
        continue;
      }
      if (/\.(xlsx|xls)$/i.test(f.name) && f.size > 8_000_000) {
        setError(`${f.name} is too large to attach (8 MB max).`);
        continue;
      }
      try {
        if (/\.(xlsx|xls)$/i.test(f.name)) {
          // Each sheet with something on it becomes its own attachment.
          const XLSX = await import("xlsx");
          const book = XLSX.read(await f.arrayBuffer(), { type: "array" });
          for (const n of book.SheetNames) {
            for (const cell of Object.values(book.Sheets[n]) as { t?: string; v?: unknown; w?: string }[]) {
              // A UPC typed as a number shows as 8.16E+11; read all of its digits.
              if (cell?.t === "n" && typeof cell.v === "number" && /E\+/i.test(cell.w ?? "") && Number.isSafeInteger(cell.v)) cell.w = String(cell.v);
            }
          }
          // Hidden sheets only feed drop-downs (the new product template has one).
          const visible = book.SheetNames.filter((_, i) => !book.Workbook?.Sheets?.[i]?.Hidden);
          const sheets = (visible.length ? visible : book.SheetNames).map((n) => ({ n, csv: XLSX.utils.sheet_to_csv(book.Sheets[n], { blankrows: false }) })).filter((s) => s.csv.trim());
          if (!sheets.length) setError(`${f.name} is empty.`);
          for (const s of sheets.slice(0, 3)) out.push({ name: sheets.length > 1 ? `${f.name} [${s.n}]` : f.name, text: s.csv.slice(0, MAX_FILE_BYTES) });
        } else if (f.type.startsWith("image/") || f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
          const pdf = !f.type.startsWith("image/");
          const blob = pdf ? f : await shrinkPhoto(f);
          if (blob.size > MAX_PICTURE_BYTES) {
            setError(`${f.name} is too large to read (4 MB max).${pdf ? " Try splitting the PDF." : ""}`);
            continue;
          }
          setReading(f.name);
          const res = await fetch("/api/help/read-file", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...(await authHeader()) },
            body: JSON.stringify({ name: f.name, mediaType: pdf ? "application/pdf" : blob.type || "image/jpeg", data: await toBase64(blob) }),
          });
          const j = (await res.json().catch(() => null)) as { text?: string; error?: string; truncated?: boolean } | null;
          if (!res.ok || !j?.text) throw new Error(j?.error ?? `Sage couldn't read ${f.name}. Please try again.`);
          if (j.truncated) setError(`${f.name} is long: Sage read the first part only. Send the rest as a second file.`);
          out.push({ name: readFromName(f.name, pdf ? "PDF" : "photo"), text: j.text });
        } else if (/\.(txt|tsv|csv)$/i.test(f.name) || f.type.startsWith("text/")) {
          out.push({ name: f.name, text: await f.text() });
        } else {
          setError(`Sage can read spreadsheets (Excel, CSV), photos, PDFs and text files. ${f.name} isn't one of those.`);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : `${f.name} couldn't be read. Please try again.`);
      } finally {
        setReading(null);
      }
    }
    setPendingFiles((prev) => [...prev.filter((p) => !out.some((o) => o.name === p.name)), ...out].slice(-5));
    inputRef.current?.focus();
  }

  sendRef.current = send;
  loadRef.current = loadConversation;
  removeRef.current = removeConversation;
  resetRef.current = reset;

  // Ask the pending question once the fresh chat has rendered empty.
  useEffect(() => {
    if (!pendingRef.current || busy || messages.length) return;
    const q = pendingRef.current;
    pendingRef.current = null;
    void send(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send is redeclared each render
  }, [freshTick, messages, busy]);

  /* Confirmation cards (schedule / publish). Only the user's "Yes" runs it —
     the same API call the Social / Blog page makes, under their own token. */
  const [confirming, setConfirming] = useState<string | null>(null);

  function settleConfirm(i: number, j: number, patch: Pick<PublishConfirm, "state" | "result">) {
    const out = messagesRef.current.map((m, mi) =>
      mi !== i
        ? m
        : {
            ...m,
            actions: m.actions?.map((a, aj) => (aj === j && "confirm" in a ? { ...a, confirm: { ...a.confirm, ...patch } } : a)),
          },
    );
    setMessages(out);
    void persist(out);
  }

  async function runConfirm(i: number, j: number) {
    const a = messages[i]?.actions?.[j];
    if (!a || !("confirm" in a) || confirming) return;
    const c = a.confirm;
    setConfirming(`${i}:${j}`);
    setError(null);
    try {
      const req = publishRequest(c);
      const res = await fetch(req.url, {
        method: req.method,
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify(req.body),
      });
      const j2 = (await res.json().catch(() => null)) as { error?: string; post?: { status?: string } } | null;
      if (!res.ok) throw new Error(j2?.error ?? "That didn't go through.");
      const status = j2?.post?.status;
      const result =
        c.mode === "schedule"
          ? `Scheduled for ${fmtWhen(c.when!)}`
          : status === "publishing"
            ? "Posting — finishing up in a minute"
            : status === "failed" || status === "partial"
              ? "Didn't fully post — check it on the Social page"
              : c.kind === "blog"
                ? "Published"
                : "Posted";
      settleConfirm(i, j, { state: "done", result });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't go through.");
    } finally {
      setConfirming(null);
    }
  }

  /* Import cards. Apply and Undo run only from the user's click, under their
     own token; Sage has no tool that can do either. */
  const [importing, setImporting] = useState<string | null>(null);

  function settleImport(i: number, j: number, card: Partial<ImportCard>) {
    setMessages(
      messagesRef.current.map((m, mi) =>
        mi !== i ? m : { ...m, actions: m.actions?.map((a, aj) => (aj === j && "import" in a ? { ...a, import: { ...a.import, ...card } } : a)) },
      ),
    );
  }

  async function runImport(i: number, j: number, what: "apply" | "undo" | "restore") {
    const a = messages[i]?.actions?.[j];
    if (!a || !("import" in a) || importing) return;
    setImporting(`${i}:${j}:${what}`);
    setError(null);
    try {
      const res = await fetch(`/api/imports/${a.import.id}/${what}`, { method: "POST", headers: await authHeader() });
      const body = (await res.json().catch(() => null)) as { card?: ImportCard; error?: string } | null;
      if (!res.ok || !body?.card) throw new Error(body?.error ?? "That didn't go through. Please try again.");
      settleImport(i, j, body.card);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't go through. Please try again.");
    } finally {
      setImporting(null);
    }
  }

  async function downloadReview(i: number, j: number, what: "review" | "backup" = "review") {
    const a = messages[i]?.actions?.[j];
    if (!a || !("import" in a) || importing) return;
    setImporting(`${i}:${j}:${what}`);
    setError(null);
    try {
      const res = await fetch(`/api/imports/${a.import.id}/${what}`, { headers: await authHeader() });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `The ${what} file couldn't be made. Please try again.`);
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `import-${what}-${a.import.kind}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : `The ${what} file couldn't be made. Please try again.`);
    } finally {
      setImporting(null);
    }
  }

  /** Start a new conversation (the current one stays in History). */
  function reset() {
    detach();
    remember(null);
    setRestoring(false);
    if(!conversationId)setInput("");
    clearFiles();
    setMessages([]);
    setError(null);
    conversationIdRef.current = null;
    setConversationId(null);
    chatKeyRef.current = newChatKey();
    setView("chat");
    inputRef.current?.focus();
  }

  const waiting = busy && messages[messages.length - 1]?.content === "";
  const blocked=busy || restoring || !!working;
  async function review(i:number,j:number,accept:boolean){
    const a=messages[i]?.actions?.[j];
    if(!viewer || blocked || !a || !("review" in a) || a.review.state)return;
    setWorking(a.review.id);
    setError(null);
    let state:DirectReview["state"]="failed",result="Check the destination app before retrying.";
    let link:{href:string;label:string}|undefined;
    try{
      const res=await fetch("/api/chat/sage/review",{method:"POST",headers:{"Content-Type":"application/json",...await authHeader()},
        body:JSON.stringify({id:a.review.id,viewer,action:accept?"confirm":"cancel"})});
      const data=await res.json();
      if(!res.ok)result=data.error || result;
      else{
        state=accept?"saved":"cancelled";
        result=accept?"Saved in the app.":"Cancelled.";
        if(data.link && isAppPath(data.link.href))link=data.link;
      }
    }catch{result="The connection dropped. Check the app before retrying.";}
    const out=messages.map((m,n)=>{
      if(n!==i)return m;
      const actions=[...(m.actions||[])];
      actions[j]={...a,review:{...a.review,state,result}};
      if(link)actions.push(link);
      return {...m,actions};
    });
    setMessages(out);
    await persist(out);
    setWorking(null);
  }

  return (
    <>
      {/* Launcher — shows Sage's state while the panel is closed: working
          (spinner + pulse) or done with a reply waiting (gold + dot). */}
      {!direct && pathname!=="/chat" && <button
        onClick={() => setOpen(true)}
        aria-label={busy ? "Sage is working — open" : hasUnread ? "Sage is done — open" : "Open Sage"}
        aria-hidden={open}
        tabIndex={open ? -1 : 0}
        className={`fixed bottom-5 right-5 z-40 flex items-center gap-2.5 rounded-full py-2 pl-2 pr-5 text-[15px] font-semibold shadow-[0_14px_34px_-12px_rgb(16_41_58/0.55)] ring-1 backdrop-blur-md transition-all duration-200 ease-out hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${
          open ? "pointer-events-none translate-y-2 scale-90 opacity-0" : "translate-y-0 scale-100 opacity-100"
        } ${
          hasUnread && !busy
            ? "bg-accent-400/95 text-brand-900 ring-white/60 hover:bg-accent-300"
            : "bg-brand-700/95 text-white ring-white/25 hover:bg-brand-600"
        }`}
      >
        {hasUnread && !busy && (
          <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-accent-600 ring-2 ring-surface" />
        )}
        <span
          className={`flex h-9 w-9 items-center justify-center rounded-full ${
            hasUnread && !busy ? "bg-brand-900/10" : "bg-white/15 text-accent-300"
          }`}
        >
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
        </span>
        <span>{busy ? "Sage is working…" : hasUnread ? "Sage is done" : "Ask Sage"}</span>
      </button>}

      {/* Always mounted (hidden + inert when closed) so open and close both animate. */}
      <div
        inert={!open}
        aria-hidden={!open}
        className={direct?"flex min-h-0 min-w-0 flex-1 flex-col":`fixed inset-x-0 bottom-0 z-[60] origin-bottom-right transition-all duration-200 ease-out motion-reduce:transition-none sm:inset-x-auto sm:bottom-5 sm:right-5 ${
          open ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-4 scale-95 opacity-0"
        }`}
      >
        <div className={direct?"flex min-h-0 flex-1 flex-col overflow-hidden":"flex h-[80vh] w-full flex-col overflow-hidden border border-white/80 bg-surface shadow-overlay ring-1 ring-brand-900/[0.06] sm:h-[640px] sm:max-h-[calc(100dvh-2.5rem)] sm:w-[440px] sm:rounded-3xl"}>
          <div className={"flex flex-wrap items-center justify-between gap-1 " + (direct ? "chat-heading glass-table-head" : "border-b border-line bg-gradient-to-r from-brand-50 to-accent-50/60 px-3 py-3")}>
            <div className="flex items-center gap-2">
              {direct && <Back onClick={direct.back}/>}
              <span className={"flex h-9 w-9 items-center justify-center rounded-full " + (direct ? "chat-sage-icon" : "bg-brand-700 text-accent-300")}>
                <Sparkles size={17} />
              </span>
              <div className="leading-tight">
                {direct ? <h2>Sage</h2> : <div className="text-[15px] font-semibold text-ink">Sage</div>}
                {direct?<p className="text-xs text-ink-muted">Private DM</p>:<button
                  onClick={() => router.push("/help")}
                  className="text-xs text-ink-muted underline-offset-2 hover:text-brand-700 hover:underline"
                >
                  Browse the full user guide
                </button>}
              </div>
            </div>
            <div className="flex items-center gap-1">
              {direct && conversationId && view==="chat" && <SageRecap key={conversationId} viewer={direct.inbox.me}
                source={{kind:"sage",id:conversationId}} label="Private Sage chat" disabled={blocked || !messages.length}/>}
              {canProject && <button className="glass-btn"
                disabled={blocked} onClick={()=>setProject(input.trim().replace(/^\/project\s*/i,""))}>Product project</button>}
              <button
                onClick={() => (view === "history" ? setView("chat") : openHistory())}
                disabled={!!working || restoring}
                aria-label={view === "history" ? "Back to the chat" : "Past conversations"}
                title={view === "history" ? "Back to the chat" : "Past conversations"}
                className={`rounded-lg p-1.5 transition hover:bg-surface-muted hover:text-ink disabled:opacity-40 ${
                  view === "history" ? "bg-surface-muted text-ink" : "text-ink-muted"
                }`}
              >
                <History size={16} />
              </button>
              {(messages.length > 0 || view === "history") && (
                <button
                  onClick={reset}
                  disabled={!!working || restoring}
                  aria-label="Start a new conversation"
                  title="New conversation"
                  className="rounded-lg p-1.5 text-ink-muted transition hover:bg-surface-muted hover:text-ink disabled:opacity-40"
                >
                  <SquarePen size={16} />
                </button>
              )}
              {!direct && <button
                onClick={() => setOpen(false)}
                aria-label="Close Sage"
                className="rounded-lg p-1.5 text-ink-muted transition hover:bg-surface-muted hover:text-ink"
              >
                <X size={18} />
              </button>}
            </div>
          </div>

          {view === "history" && (
            <div className="flex-1 overflow-y-auto px-2 py-2">
              <div className="px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                Past conversations
              </div>
              {!history && (
                <div className="flex items-center gap-2 px-2 py-3 text-sm text-ink-muted">
                  <Loader2 size={14} className="animate-spin" /> Loading…
                </div>
              )}
              {history && !history.ready && (
                <p className="px-2 py-3 text-sm text-ink-muted">
                  Conversation history isn&apos;t switched on yet — ask Blake to run the database update.
                </p>
              )}
              {history?.error && <p className="px-2 py-2 text-xs text-red-700">{history.error}</p>}
              {history?.ready && !history.error && history.items.length === 0 && (
                <p className="px-2 py-3 text-sm text-ink-muted">No past conversations yet. Sage saves each chat here.</p>
              )}
              {history?.items.map((c) => (
                <div
                  key={c.id}
                  className={`group flex items-center gap-1 rounded-lg ${c.id === conversationId ? "bg-brand-50" : "hover:bg-surface-muted"}`}
                >
                  <button disabled={!!working || restoring} onClick={() => loadConversation(c.id)} className="min-w-0 flex-1 px-2 py-2 text-left">
                    <div className="truncate text-sm text-ink">{c.title}</div>
                    <div className="text-[11px] text-ink-muted">{when(c.updated_at)}</div>
                  </button>
                  <button
                    disabled={blocked} onClick={() => removeConversation(c.id)}
                    aria-label={`Delete “${c.title}”`}
                    title="Delete"
                    className="mr-1 rounded-md p-1.5 text-ink-subtle opacity-0 transition hover:bg-red-50 hover:text-red-600 focus:opacity-100 group-hover:opacity-100"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div
            ref={scrollRef}
            onClick={onTranscriptClick}
            className={`flex-1 space-y-3 overflow-y-auto px-4 py-4 ${view === "history" ? "hidden" : ""}`}
          >
            {restoring && <p role="status" className="text-sm text-ink-muted">Opening your private conversation…</p>}
            {!restoring && messages.length === 0 && (
              <div className={direct ? "chat-sage-welcome mx-auto max-w-xl space-y-5" : "space-y-3"}>
                {direct?<div className="max-w-xl space-y-2">
                  <h2 className="chat-title text-brand-950">Hi{firstName?" "+firstName:""}, I’m Sage.</h2>
                  <p className="text-sm leading-6 text-ink-secondary">Ask me a question or tell me what to make. I’ll save drafts and edits in your apps. You can leave while I work.</p>
                </div>:<p className="text-[15px] leading-relaxed text-ink-secondary">
                  <span className="font-semibold text-ink">Hi{firstName ? ` ${firstName}` : ""}, I&apos;m Sage.</span> Ask me
                  anything about the site in your own words: where something is, how to do it, or why it isn&apos;t
                  working. I can also do it for you — look up an order, pull a report, make a discount code, fix a
                  product description, or draft an email.
                </p>}
                <div className="flex max-w-xl flex-col gap-2">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      onClick={() => direct?setInput(s):send(s)}
                      className={direct ? "glass-btn chat-suggestion" : "rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left text-sm text-ink-secondary shadow-card transition hover:border-brand-700/30 hover:bg-brand-50 hover:text-brand-700"}
                    >
                      {s}
                      {direct && <ArrowRight size={15} aria-hidden="true" />}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="flex flex-col items-end gap-1">
                  <div className={"max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-brand-700 px-3 py-2 text-sm text-white" + (direct ? " chat-question" : "")}>
                    {m.content}
                  </div>
                  {m.files?.map((name) => (
                    <span key={name} className="inline-flex max-w-[85%] items-center gap-1 truncate text-[11px] text-ink-muted">
                      <Paperclip size={11} className="shrink-0" /> {name}
                    </span>
                  ))}
                </div>
              ) : m.content || m.actions?.length || m.photo ? (
                <div key={i} className="flex flex-col items-start gap-2">
                  {m.photo && i===messages.length-1 && <ReviewPhoto plan={m.photo}/>}
                  {m.content && (
                    <div
                      className={"max-w-[92%] space-y-1.5 rounded-2xl rounded-bl-sm px-3 py-2 text-sm text-ink [&_strong]:font-semibold " + (direct ? "chat-answer" : "bg-surface-muted")}
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }}
                    />
                  )}
                  {m.actions?.map((a, j) =>
                    busy && ("import" in a || "confirm" in a) ? null :
                    "review" in a ? (direct && <ReviewChange key={a.review.id} label={a.label} review={a.review}
                      disabled={blocked} working={working===a.review.id} choose={accept=>void review(i,j,accept)}/>) :
                    "confirm" in a ? (
                      <ConfirmCard
                        key={j}
                        c={a.confirm}
                        working={confirming === `${i}:${j}`}
                        onYes={() => runConfirm(i, j)}
                        onCancel={() => settleConfirm(i, j, { state: "cancelled" })}
                      />
                    ) : "import" in a ? (
                      <ImportCardView
                        key={j}
                        c={a.import}
                        working={importing?.startsWith(`${i}:${j}:`) ? importing.split(":")[2] : null}
                        onReview={() => downloadReview(i, j)}
                        onBackup={() => downloadReview(i, j, "backup")}
                        onApply={() => runImport(i, j, "apply")}
                        onUndo={() => runImport(i, j, "undo")}
                        onRestore={() => runImport(i, j, "restore")}
                        onCancel={() => settleImport(i, j, { cancelled: true })}
                      />
                    ) : (
                      <button
                        key={j}
                        onClick={() => ("href" in a ? go(a.href) : download(a))}
                        disabled={!("href" in a) && downloading === a.label}
                        className="inline-flex max-w-[92%] items-center gap-1.5 rounded-xl border border-brand-700/20 bg-brand-50 px-3 py-2 text-left text-sm font-medium text-brand-700 transition hover:bg-brand-100 disabled:opacity-60"
                      >
                        {!("href" in a) &&
                          (downloading === a.label ? (
                            <Loader2 size={14} className="shrink-0 animate-spin" />
                          ) : (
                            <Download size={14} className="shrink-0" />
                          ))}
                        <span className="truncate">{a.label}</span>
                        {"href" in a && <ArrowRight size={14} className="shrink-0" />}
                      </button>
                    ),
                  )}
                  {/* Suggested next steps, or the answers to Sage's question — on the latest reply only, once it's finished. */}
                  {i === messages.length - 1 && !busy && m.next?.length ? (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {m.next.map((n) => (
                        <button
                          key={n}
                          onClick={() => send(n)}
                          className="rounded-full border border-line bg-surface px-3 py-1 text-xs text-ink-secondary transition hover:border-brand-700/40 hover:bg-brand-50 hover:text-brand-700"
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {m.usageId && !(busy && i === messages.length - 1) ? (
                    <div className="flex items-center gap-1 pt-0.5 text-xs text-ink-muted">
                      {m.rating ? (
                        <span>{m.rating === 1 ? "Thanks — glad that helped." : "Thanks — Blake will see this one missed."}</span>
                      ) : (
                        <>
                          <span className="mr-1">Did this help?</span>
                          <button
                            onClick={() => rate(i, 1)}
                            aria-label="Yes, this helped"
                            title="Yes, this helped"
                            className="rounded-lg p-1.5 transition hover:bg-positive-soft hover:text-positive"
                          >
                            <ThumbsUp size={15} />
                          </button>
                          <button
                            onClick={() => rate(i, -1)}
                            aria-label="No, this didn't help"
                            title="No, this didn't help"
                            className="rounded-lg p-1.5 transition hover:bg-critical-soft hover:text-critical"
                          >
                            <ThumbsDown size={15} />
                          </button>
                        </>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null,
            )}

            {/* Sage's progress, as a reply bubble under the user's ask: "Thinking…"
                until words arrive, or what it's doing while a tool runs. */}
            {busy && (status || waiting) && (
              <div className="flex justify-start" aria-live="polite">
                <div className="flex items-center gap-2 rounded-2xl rounded-bl-sm bg-surface-muted px-3 py-2 text-sm text-ink-muted">
                  <Loader2 size={14} className="shrink-0 animate-spin" />
                  {status ?? "Thinking…"}
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
            )}
          </div>

          <div className={direct ? "chat-compose glass-table-foot p-3" : "border-t border-line px-3 py-3"}>
            {reading && (
              <div className="mb-2 flex items-center gap-1.5 text-xs text-ink-muted" aria-live="polite">
                <Loader2 size={12} className="shrink-0 animate-spin" />
                <span className="truncate">Reading {reading}… this can take up to a minute.</span>
              </div>
            )}
            {pendingFiles.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {pendingFiles.map((f) => (
                  <span
                    key={f.name}
                    className="inline-flex max-w-full items-center gap-1 rounded-lg bg-surface-muted px-2 py-1 text-xs text-ink"
                  >
                    <Paperclip size={12} className="shrink-0 text-ink-muted" />
                    <span className="truncate">{f.name}</span>
                    <button
                      onClick={() => setPendingFiles((prev) => prev.filter((p) => p.name !== f.name))}
                      aria-label={`Remove ${f.name}`}
                      className="text-ink-muted hover:text-ink"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept={FILE_ACCEPT}
              multiple
              className="hidden"
              onChange={(e) => {
                void attach(e.target.files);
                e.target.value = "";
              }}
            />
            <div className="flex items-end gap-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
                aria-label="Attach a file"
                title="Attach a spreadsheet, photo or PDF (a list to import, or a report to read)"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-muted hover:text-ink disabled:opacity-40"
              >
                <Paperclip size={16} />
              </button>
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                rows={1}
                placeholder={direct?"Message Sage privately…":"Ask Sage, or tell it what to make…"}
                aria-label={direct?"Message Sage privately":"Ask Sage"}
                maxLength={direct?4000:undefined}
                className={direct ? "chat-field glass-input min-w-0 max-h-28 flex-1 resize-none px-3 py-2 placeholder:text-ink-muted" : "min-w-0 max-h-28 flex-1 resize-none rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-line-strong focus:outline-none focus:ring-2 focus:ring-brand-700/10"}
              />
              <button
                onClick={() => send(input)}
                disabled={blocked || !!reading || (!input.trim() && !pendingFiles.length)}
                aria-label="Send"
                className={direct ? "glass-btn glass-btn-primary chat-send shrink-0" : "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white transition hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-40"}
              >
                <Send size={16} />
              </button>
            </div>
            {direct?<p className="mt-2 text-center text-xs text-ink-muted">Only you see this conversation. Confirmed changes follow each app’s sharing settings.</p>:<p className="mt-2 text-center text-[11px] text-ink-subtle">
              Sage never sends email · it schedules or posts only when you click Yes
              <br />
              Owners and admins can read what you ask Sage and what it answers
            </p>}
          </div>
        </div>
        {direct && project!==null && <ProductProject inbox={direct.inbox} room="sage" instruction={project}
          context={messages.slice(-4).reverse().map(m=>m.content).join(" ")} close={()=>setProject(null)}/>}
      </div>
    </>
  );
}

/**
 * "Schedule / Post this?" card under a Sage reply. Nothing happens until the
 * user clicks Yes; afterwards it shows the outcome (or that they cancelled).
 */
function ConfirmCard({
  c,
  working,
  onYes,
  onCancel,
}: {
  c: PublishConfirm;
  working: boolean;
  onYes: () => void;
  onCancel: () => void;
}) {
  const schedule = c.mode === "schedule";
  const verb = schedule ? "Schedule" : c.kind === "blog" ? "Publish" : "Post";
  return (
    <div className="w-[92%] rounded-xl border border-line bg-surface p-3 text-sm shadow-sm">
      <div className="flex items-start gap-2">
        {schedule ? (
          <CalendarClock size={16} className="mt-0.5 shrink-0 text-brand-700" />
        ) : (
          <Send size={15} className="mt-0.5 shrink-0 text-brand-700" />
        )}
        <div className="min-w-0">
          <div className="font-medium text-ink">
            {verb} “{c.title}”{schedule ? "?" : " now?"}
          </div>
          <div className="text-xs text-ink-muted">
            {c.detail}
            {schedule && c.when ? ` · ${fmtWhen(c.when)}` : ""}
          </div>
        </div>
      </div>
      {c.state === "done" ? (
        <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <Check size={14} /> {c.result}
        </div>
      ) : c.state === "cancelled" ? (
        <div className="mt-2 text-xs text-ink-muted">Cancelled — nothing was changed.</div>
      ) : (
        <div className="mt-3 flex gap-2">
          <button
            onClick={onYes}
            disabled={working}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-brand-600 disabled:opacity-60"
          >
            {working && <Loader2 size={12} className="animate-spin" />}
            {schedule ? "Yes, schedule" : c.kind === "blog" ? "Yes, publish" : "Yes, post now"}
          </button>
          <button
            onClick={onCancel}
            disabled={working}
            className="rounded-lg border border-line px-3 py-1.5 text-xs text-ink-secondary transition hover:bg-surface-muted disabled:opacity-60"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * A mass import waiting on the user. Sage proposes; these buttons are the
 * only thing that changes data, and Undo puts it back.
 */
function ImportCardView({
  c,
  working,
  onReview,
  onBackup,
  onApply,
  onUndo,
  onRestore,
  onCancel,
}: {
  c: ImportCard;
  working: string | null;
  onReview: () => void;
  onBackup: () => void;
  onApply: () => void;
  onUndo: () => void;
  onRestore: () => void;
  onCancel: () => void;
}) {
  // Restore overwrites later edits, so it asks once before it runs.
  const [confirmRestore, setConfirmRestore] = useState(false);
  const n = c.counts.change + c.counts.create;
  const plural = (k: number) => `${k} ${c.noun}${k === 1 ? "" : "s"}`;
  const lines = [
    c.counts.change ? `${plural(c.counts.change)} will change` : "",
    c.counts.create ? `${plural(c.counts.create)} will be added` : "",
    c.counts.same ? `${c.counts.same} already match` : "",
  ].filter(Boolean);
  const waiting = [
    c.counts.unsure ? `${c.counts.unsure} need your decision` : "",
    c.counts.unmatched ? `${c.counts.unmatched} ${c.kind === "new_products" ? "can't be done" : "not matched"}` : "",
  ].filter(Boolean);
  const btn = "inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs text-ink-secondary transition hover:bg-surface-muted disabled:opacity-60";
  return (
    <div className="w-[92%] rounded-xl border border-line bg-surface p-3 text-sm shadow-sm">
      <div className="flex items-start gap-2">
        <FileSpreadsheet size={16} className="mt-0.5 shrink-0 text-brand-700" />
        <div className="min-w-0">
          <div className="font-medium text-ink">
            {c.status !== "proposed" ? `${plural(c.counts.change + c.counts.create)} ${c.kind === "new_products" ? "added or filled in" : "imported from a file"}` : lines.length ? lines.join(", ") : "Nothing to change"}
          </div>
          <div className="truncate text-xs text-ink-muted">
            From {c.file}
            {c.fields.length ? ` · changes ${c.fields.slice(0, 4).join(", ")}${c.fields.length > 4 ? ` +${c.fields.length - 4} more` : ""}` : ""}
          </div>
          {waiting.length > 0 && c.status === "proposed" && !c.cancelled && (
            <div className="mt-1 text-xs text-amber-700">{waiting.join(", ")}. {c.kind === "new_products" ? "Those lines are left out; the Review file says why." : "Those lines are left out unless you tell Sage what they are."}</div>
          )}
          {c.fromImage && c.status === "proposed" && !c.cancelled && (
            <div className="mt-1 text-xs text-amber-700">Read from a photo or PDF. Please check the review file before applying.</div>
          )}
        </div>
      </div>
      {c.cancelled ? (
        <div className="mt-2 text-xs text-ink-muted">Cancelled. Nothing was changed.</div>
      ) : (
        <>
          {c.status !== "proposed" && (
            <div className={"mt-2 flex items-start gap-1.5 text-xs font-medium " + (c.status === "applied" ? "text-emerald-700" : "text-ink-secondary")}>
              {c.status === "applied" ? <Check size={14} className="shrink-0" /> : <Undo2 size={14} className="shrink-0" />}
              <span>{c.status === "applied" ? `Applied: ${c.result ?? "done"}` : (c.result ?? "Undone")}</span>
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {c.status === "proposed" && n > 0 && (
              <button
                onClick={onApply}
                disabled={!!working}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-brand-600 disabled:opacity-60"
              >
                {working === "apply" ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                Apply {n} change{n === 1 ? "" : "s"}
              </button>
            )}
            <button onClick={onReview} disabled={!!working} className={btn}>
              {working === "review" ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
              Review file
            </button>
            {c.backup && c.status !== "proposed" && (
              <button onClick={onBackup} disabled={!!working} className={btn} title="Every record this import changed, exactly as it was before">
                {working === "backup" ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                Backup from before
              </button>
            )}
            {c.backup && c.status !== "proposed" && !confirmRestore && (
              <button onClick={() => setConfirmRestore(true)} disabled={!!working} className={btn} title="Put every record back exactly as it was before this import">
                {working === "restore" ? <Loader2 size={12} className="animate-spin" /> : <Undo2 size={12} />}
                Restore from backup
              </button>
            )}
            {c.status === "applied" && (
              <button onClick={onUndo} disabled={!!working} className={btn}>
                {working === "undo" ? <Loader2 size={12} className="animate-spin" /> : <Undo2 size={12} />}
                Undo this import
              </button>
            )}
            {c.status === "proposed" && (
              <button onClick={onCancel} disabled={!!working} className={btn}>
                Cancel
              </button>
            )}
          </div>
          {confirmRestore && (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
              This puts every {c.noun} from this import back exactly as it was before, including anything edited since. A copy of what is there now is kept.
              <div className="mt-2 flex gap-2">
                <button
                  onClick={() => {
                    setConfirmRestore(false);
                    onRestore();
                  }}
                  disabled={!!working}
                  className="rounded-lg bg-amber-700 px-3 py-1.5 font-medium text-white transition hover:bg-amber-600 disabled:opacity-60"
                >
                  Yes, restore
                </button>
                <button onClick={() => setConfirmRestore(false)} className={btn}>
                  Keep as is
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
