"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Headphones, Volume2, VolumeX, X } from "lucide-react";
import clsx from "clsx";
import { useUser } from "@/components/UserContext";
import { getAllowedPaths } from "@/components/navConfig";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { onSupportPing } from "@/lib/supportRealtime";
import BodyPortal from "@/components/BodyPortal";
import { armDing, playDing } from "@/lib/ding";

/**
 * Top-bar shortcut to Customer Service (the Sassy + NI storefront chat board).
 *
 * The badge is the number of OUTSTANDING customer items: chats the AI sent to
 * a human plus chats a person is helping with. It turns amber while anything
 * is waiting for someone to take it.
 *
 * It is also the alert. While ANY ticket is open, every signed-in user who can
 * open the inbox sees a notice (top right) on whatever page they're on — amber
 * when a customer is waiting for someone to take the chat, neutral when the
 * open ones are all being helped. Closing the notice hides it until a new
 * customer starts waiting.
 *
 * And it dings: once when a new customer starts waiting, then again every few
 * minutes for as long as someone is still waiting untaken. The speaker button
 * on the notice mutes it for this browser. The same chat also sits at the top
 * of the notification bell until someone takes it. Hidden for roles that
 * can't open the inbox.
 */

const HREF = "/customer-service";
const POLL_MS = 30_000;
/** How often to ding again while a customer is still waiting untaken. */
const REDING_MS = 5 * 60_000;

/** sessionStorage: the waiting ticket we last dinged for / the notice last closed. */
const DINGED_KEY = "fmg.support.dinged";
const DISMISSED_KEY = "fmg.support.dismissed";
/** localStorage: "1" when this browser has the ding muted. */
const MUTED_KEY = "fmg.support.muted";

function read(store: "session" | "local", key: string): string | null {
  try {
    return (store === "session" ? sessionStorage : localStorage).getItem(key);
  } catch {
    return null;
  }
}
function write(store: "session" | "local", key: string, value: string) {
  try {
    (store === "session" ? sessionStorage : localStorage).setItem(key, value);
  } catch {
    /* storage blocked — the alert still works, it just forgets on reload */
  }
}

type Escalation = {
  id: string;
  store: string | null;
  subject: string | null;
  name: string | null;
  email: string | null;
};

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function SupportInboxButton() {
  const { profile } = useUser();
  const pathname = usePathname();
  const [outstanding, setOutstanding] = useState(0);
  const [needsHuman, setNeedsHuman] = useState(0);
  const [latest, setLatest] = useState<Escalation | null>(null);
  // Read from storage up front; nothing that depends on these renders until
  // the first poll has come back, so there is no hydration mismatch.
  const [dismissed, setDismissed] = useState<string | null>(() => read("session", DISMISSED_KEY));
  const [muted, setMuted] = useState(() => read("local", MUTED_KEY) === "1");
  const mutedRef = useRef(muted);
  const lastDingAt = useRef(0);

  useEffect(() => {
    armDing();
  }, []);

  const allowed = useMemo(
    () => new Set(getAllowedPaths(profile?.access ?? null)).has(HREF),
    [profile?.access],
  );

  useEffect(() => {
    if (!allowed) return;
    let stopped = false;
    async function tick() {
      try {
        const res = await fetch("/api/support/conversations/count", {
          headers: await authHeader(),
          cache: "no-store",
        });
        if (!res.ok || stopped) return;
        const json = (await res.json()) as {
          outstanding?: number;
          needsHuman?: number;
          latestEscalation?: Escalation | null;
        };
        if (stopped) return;
        setOutstanding(json.outstanding ?? 0);
        setNeedsHuman(json.needsHuman ?? 0);

        const newest = json.latestEscalation ?? null;
        setLatest(newest);

        // Ding for a customer who just started waiting, then keep reminding
        // while anyone is still waiting untaken.
        const waiting = (json.needsHuman ?? 0) > 0;
        const isNew = !!newest && newest.id !== read("session", DINGED_KEY);
        const due = waiting && Date.now() - lastDingAt.current >= REDING_MS;
        if (waiting && (isNew || due)) {
          if (newest) write("session", DINGED_KEY, newest.id);
          lastDingAt.current = Date.now();
          if (!mutedRef.current) void playDing();
        }
      } catch {
        // a missed poll just keeps the last count
      }
    }
    void tick();
    // Instant: the database pings the moment a chat changes, so the badge,
    // the notice and the ding don't wait for the timer (which a background
    // tab slows right down). The timer stays as the fallback.
    const off = onSupportPing(() => void tick());
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      off();
      clearInterval(timer);
    };
    // Re-check on navigation too, so the badge follows what you just did.
  }, [allowed, pathname]);

  if (!allowed) return null;

  const active = pathname === HREF;
  const helping = Math.max(0, outstanding - needsHuman);
  // What "closing" the notice remembers: the newest waiting ticket, so a new
  // customer brings it back; with nobody waiting, just that it was closed.
  const noticeKey = needsHuman > 0 ? (latest?.id ?? "waiting") : "helping";
  const showNotice = outstanding > 0 && !active && pathname !== "/chat" && dismissed !== noticeKey;

  function dismiss() {
    setDismissed(noticeKey);
    write("session", DISMISSED_KEY, noticeKey);
  }
  function toggleMute() {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    write("local", MUTED_KEY, next ? "1" : "0");
    // Unmuting plays it once, so the person hears what they turned on.
    if (!next) void playDing();
  }
  return (
    <>
      <Link
        href={HREF}
        title={
          outstanding > 0
            ? `Customer Service: ${outstanding} outstanding (${needsHuman} waiting for someone)`
            : "Customer Service"
        }
        aria-label={outstanding > 0 ? `Customer Service, ${outstanding} outstanding` : "Customer Service"}
        className={clsx(
          "relative flex h-8 w-8 items-center justify-center rounded-lg transition",
          active
            ? "bg-surface-muted text-ink"
            : "text-ink-muted hover:bg-surface-muted hover:text-ink",
        )}
      >
        <Headphones size={17} />
        {outstanding > 0 && (
          <span
            className={clsx(
              "absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-surface",
              needsHuman > 0 ? "bg-amber-500" : "bg-accent-600",
            )}
          >
            {outstanding > 9 ? "9+" : outstanding}
          </span>
        )}
      </Link>

      {showNotice ? (
        <BodyPortal>
          <div
            role={needsHuman > 0 ? "alert" : "status"}
            className={clsx(
              "fixed right-4 top-16 z-[80] w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-white p-3.5 shadow-overlay",
              needsHuman > 0 ? "border-amber-300" : "border-gray-200",
            )}
          >
            <div className="flex items-start gap-2.5">
              <span
                className={clsx(
                  "grid h-8 w-8 shrink-0 place-items-center rounded-lg",
                  needsHuman > 0 ? "bg-amber-50 text-amber-600" : "bg-gray-100 text-gray-500",
                )}
              >
                <Headphones size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">
                  {needsHuman > 0
                    ? `${needsHuman} customer${needsHuman > 1 ? "s" : ""} waiting for help`
                    : `${outstanding} support ticket${outstanding > 1 ? "s" : ""} open`}
                </p>
                <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">
                  {needsHuman > 0
                    ? [
                        latest ? (latest.store === "ni" ? "NI" : "Sassy") : null,
                        latest?.name || latest?.email,
                        latest?.subject,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "The AI handed a chat to a person."
                    : "The team is helping. Nobody is waiting to be picked up."}
                  {needsHuman > 0 && helping > 0 ? ` · ${helping} more being helped` : ""}
                </p>
                <Link
                  href={needsHuman === 1 && latest ? `${HREF}?open=${latest.id}` : HREF}
                  className="mt-2 inline-block text-xs font-medium text-brand-700 hover:underline"
                >
                  {needsHuman === 1 && latest ? "Open the chat →" : "Open Customer Service →"}
                </Link>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-pressed={muted}
                  aria-label={muted ? "Turn the alert sound on" : "Mute the alert sound"}
                  title={muted ? "Sound is off" : "Sound is on"}
                  className="text-ink-subtle hover:text-ink"
                >
                  {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
                <button
                  type="button"
                  onClick={dismiss}
                  aria-label="Hide until a new customer is waiting"
                  title="Hide until a new customer is waiting"
                  className="text-ink-subtle hover:text-ink"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          </div>
        </BodyPortal>
      ) : null}
    </>
  );
}
