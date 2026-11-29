"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase/browser";

/**
 * Instant Customer Service updates for the FMG side.
 *
 * The database broadcasts on `support:staff` the moment a chat changes
 * (migration 20261129040000): `message` for every new message, `conversation`
 * for a new chat or a change of status / owner. The headphones, the bell and
 * the inbox each listen here and refresh straight away instead of waiting for
 * their timers — which stay as the fallback, so nothing depends on this
 * working. A ping carries ids only; the data is still read through the
 * authenticated API.
 *
 * One shared channel for the whole tab: joining the same topic twice on one
 * socket makes the server drop the first join, so every listener hangs off
 * this single subscription. It opens with the first listener and closes with
 * the last.
 */

export type SupportPing = {
  event: "message" | "conversation";
  /** The chat it's about. */
  conversationId: string | null;
  /** message: who wrote it (user = the customer). */
  role: string | null;
  /** conversation: its status now. */
  status: string | null;
};

const TOPIC = "support:staff";
const listeners = new Set<(ping: SupportPing) => void>();
let channel: RealtimeChannel | null = null;

function open() {
  const sb = supabaseBrowser();
  channel = sb
    .channel(TOPIC)
    .on("broadcast", { event: "*" }, (msg) => {
      const p = (msg.payload ?? {}) as Record<string, unknown>;
      const ping: SupportPing = {
        event: msg.event === "conversation" ? "conversation" : "message",
        conversationId: typeof p.conversation_id === "string" ? p.conversation_id : null,
        role: typeof p.role === "string" ? p.role : null,
        status: typeof p.status === "string" ? p.status : null,
      };
      for (const fn of [...listeners]) {
        try {
          fn(ping);
        } catch {
          /* one listener failing must not starve the others */
        }
      }
    })
    .subscribe();
}

/** Listen for chat changes. Returns the function that stops listening. */
export function onSupportPing(fn: (ping: SupportPing) => void): () => void {
  listeners.add(fn);
  if (!channel) {
    try {
      open();
    } catch {
      /* no Realtime — the timers carry on as before */
    }
  }
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0 && channel) {
      const ch = channel;
      channel = null;
      void supabaseBrowser().removeChannel(ch);
    }
  };
}
