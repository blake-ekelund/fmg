"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { clearDrafts } from "./useDraft";
import { usePathname } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { unreadChats, type Inbox } from "@/lib/chat";
import type { TypingEvent } from "@/lib/chatTyping";

export async function chatFetch<T>(path: string, body?: object, viewer?:string): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error("Please sign in to use Chat.");
  const response = await fetch(path, {
    method: body ? "POST" : "GET", cache: "no-store",
    headers: { Authorization: "Bearer " + data.session.access_token, "Content-Type": "application/json", ...(viewer && {"x-fmg-viewer":viewer}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(
    path.startsWith("/api/support/") && result?.error && [400,409,503].includes(response.status) ? result.error :
    (path.startsWith("/api/chat") || path==="/api/studio" || path==="/api/images/higgsfield") && result?.error || "Couldn't reach the conversation. Please retry.",
  );
  return result;
}

type Refresh = (readRoom?: string, readIds?: number[]) => Promise<void>;
type Listener = (event: TypingEvent) => void;
const Context = createContext<{ inbox: Inbox | null; refresh: Refresh; offline: boolean;
  onTyping: (fn:Listener) => () => void }>({
  inbox: null, refresh: async () => {}, offline: false, onTyping: () => () => {},
});
export const useTeamChat = () => useContext(Context);

export function TeamChatProvider({ actor, children }: { actor: string | null; children: ReactNode }) {
  const inChat = usePathname() === "/chat";
  const [value, setValue] = useState<Inbox | null>(null);
  const [offline, setOffline] = useState(false);
  const version = useRef(0);
  const inbox = actor && value?.me === actor ? value : null;
  const signal = inbox?.signal;
  useEffect(()=>{
    const {data}=supabaseBrowser().auth.onAuthStateChange(event=>{
      if(event==="SIGNED_OUT"){clearDrafts();setValue(null);}
    });
    return ()=>data.subscription.unsubscribe();
  },[]);
  const listeners = useRef(new Set<Listener>());
  const onTyping = useCallback((fn: Listener) => {
    listeners.current.add(fn);
    return () => { listeners.current.delete(fn); };
  }, []);

  const refresh = useCallback(async (readRoom?: string, readIds?: number[]) => {
    if (!actor || document.hidden) return;
    const ticket = ++version.current;
    try {
      const result = await chatFetch<Inbox>("/api/chat", { action: "inbox", readRoom, readIds });
      if (ticket !== version.current || result.me !== actor) return;
      setValue(result); setOffline(false);
    } catch {
      if (ticket === version.current) setOffline(true);
    }
  }, [actor]);

  useEffect(() => {
    if (!actor) return;
    function tick() { void refresh(); }
    tick();
    const timer = setInterval(tick, inChat ? 15000 : 40000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("online", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("online", tick);
    };
  }, [actor, refresh, inChat]);

  useEffect(() => {
    if (!signal) return;
    const sb = supabaseBrowser();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Payloads never supply message data or authority. Coalesce bursts.
    const channel = sb.channel("fmg-inbox:" + signal).on("broadcast", { event: "refresh" }, () => {
      if (!timer) timer = setTimeout(() => { timer = undefined; void refresh(); }, 180);
    }).on("broadcast", { event: "typing" }, ({payload}) => {
      if (!document.hidden && typeof payload?.tag === "string" && typeof payload.active === "boolean"
          && Number.isSafeInteger(payload.at)) {
        for (const listener of listeners.current) listener(payload);
      }
    }).subscribe(status => { if (status === "SUBSCRIBED") void refresh(); });
    return () => { clearTimeout(timer); void sb.removeChannel(channel); };
  }, [signal, refresh]);

  return <Context.Provider value={{ inbox, refresh, offline, onTyping }}>{children}</Context.Provider>;
}

export function ChatBadge({ compact = false }: {compact?: boolean}) {
  const { inbox } = useTeamChat();
  const n = unreadChats(inbox?.rooms || []);
  if (!n) return null;
  const label=n+" unread chat"+(n===1?"":"s");
  return <span aria-label={label} title={label}
    className={compact ? "absolute right-0 top-0 min-w-4 rounded-full bg-accent-300 px-1 text-center text-[11px] font-semibold leading-4 text-brand-950"
      : "ml-auto shrink-0 rounded-full bg-accent-300 px-2 py-0.5 text-xs font-semibold text-brand-950"}>
    {n>99 ? "99+" : n}
  </span>;
}
