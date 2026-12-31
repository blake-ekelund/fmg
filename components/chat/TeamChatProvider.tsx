"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { Inbox } from "@/lib/chat";

export async function chatFetch<T>(path: string, body?: object): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error("Please sign in to use Chat.");
  const response = await fetch(path, {
    method: body ? "POST" : "GET", cache: "no-store",
    headers: { Authorization: "Bearer " + data.session.access_token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(
    response.status === 409 && path.startsWith("/api/support/") ? "This ticket was closed." :
    path.startsWith("/api/chat") && result?.error || "Couldn't reach the conversation. Please retry.",
  );
  return result;
}

type Refresh = (readRoom?: string, readId?: number) => Promise<void>;
const Context = createContext<{ inbox: Inbox | null; refresh: Refresh; offline: boolean }>({
  inbox: null, refresh: async () => {}, offline: false,
});
export const useTeamChat = () => useContext(Context);

export function TeamChatProvider({ actor, children }: { actor: string | null; children: ReactNode }) {
  const inChat = usePathname() === "/chat";
  const [value, setValue] = useState<Inbox | null>(null);
  const [offline, setOffline] = useState(false);
  const version = useRef(0);
  const inbox = actor && value?.me === actor ? value : null;
  const signal = inbox?.signal;

  const refresh = useCallback(async (readRoom?: string, readId?: number) => {
    if (!actor || document.hidden) return;
    const ticket = ++version.current;
    try {
      const result = await chatFetch<Inbox>("/api/chat", { action: "inbox", readRoom, readId });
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
    }).subscribe();
    return () => { clearTimeout(timer); void sb.removeChannel(channel); };
  }, [signal, refresh]);

  return <Context.Provider value={{ inbox, refresh, offline }}>{children}</Context.Provider>;
}

export function ChatBadge({ compact = false }: {compact?: boolean}) {
  const { inbox } = useTeamChat();
  const n = inbox?.rooms.reduce((sum, room) => sum + room.unread, 0) ?? 0;
  if (!n) return null;
  return <span aria-label={n + " unread messages"} title={n + " unread messages"}
    className={compact ? "absolute right-0.5 top-1 h-2 w-2 rounded-full bg-accent-400"
      : "ml-auto rounded-full bg-accent-300 px-2 py-0.5 text-xs font-semibold text-brand-950"}>
    {compact ? null : n > 99 ? "99+" : n}
  </span>;
}
