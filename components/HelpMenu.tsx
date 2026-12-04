"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { BookOpen, Bug, CircleHelp, Rocket, Sparkles } from "lucide-react";
import { useUser } from "@/components/UserContext";
import { getAllowedPaths } from "@/components/navConfig";
import { openHelpAssistant } from "@/components/HelpAssistant";
import BugReportModal from "@/components/BugReportModal";
import BodyPortal from "@/components/BodyPortal";
import { WHATS_NEW, WHATS_NEW_SEEN_EVENT, WHATS_NEW_SEEN_KEY, type WhatsNewEntry } from "@/lib/whatsNew";

/**
 * The top-bar "?" menu: Report a bug, What's new, Ask Sage, User guide. A dot
 * on the icon means there's a What's new entry this browser hasn't opened yet;
 * the What's new page (/whats-new) clears it when it opens.
 */

function readSeen(): string | null {
  try {
    return localStorage.getItem(WHATS_NEW_SEEN_KEY);
  } catch {
    return null;
  }
}

export default function HelpMenu() {
  const { profile } = useUser();
  const [open, setOpen] = useState(false);
  const [bugOpen, setBugOpen] = useState(false);
  const [seen, setSeen] = useState<string | null>(null);
  const [seenLoaded, setSeenLoaded] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Only entries this role can follow; entries without a link are for everyone.
  const entries = useMemo<WhatsNewEntry[]>(() => {
    const allowed = new Set(getAllowedPaths(profile?.access ?? null));
    return WHATS_NEW.filter((e) => !e.href || allowed.has(e.href.split("?")[0]));
  }, [profile?.access]);
  const newestId = entries[0]?.id ?? null;
  const hasUnseen = seenLoaded && !!newestId && seen !== newestId;

  useEffect(() => {
    // localStorage is browser-only — read after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSeen(readSeen());
    setSeenLoaded(true);
    // The What's new page marks everything seen when it opens.
    const onSeen = () => setSeen(readSeen());
    window.addEventListener(WHATS_NEW_SEEN_EVENT, onSeen);
    return () => window.removeEventListener(WHATS_NEW_SEEN_EVENT, onSeen);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item =
    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-ink-secondary transition hover:bg-surface-muted hover:text-ink";

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-muted hover:text-ink"
        aria-label={hasUnseen ? "Help — something new to see" : "Help"}
        aria-expanded={open}
      >
        <CircleHelp size={17} />
        {hasUnseen && (
          <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent-600 ring-2 ring-surface" />
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-overlay">
          <button
            onClick={() => {
              setOpen(false);
              setBugOpen(true);
            }}
            className={item}
          >
            <Bug size={14} className="text-ink-subtle" />
            Report a bug
          </button>
          <Link href="/whats-new" onClick={() => setOpen(false)} className={item}>
            <Rocket size={14} className="text-ink-subtle" />
            <span className="flex-1">What&apos;s new</span>
            {hasUnseen && <span className="h-1.5 w-1.5 rounded-full bg-accent-600" />}
          </Link>
          <button
            onClick={() => {
              setOpen(false);
              openHelpAssistant();
            }}
            className={item}
          >
            <Sparkles size={14} className="text-ink-subtle" />
            Ask Sage
          </button>
          <Link href="/help" onClick={() => setOpen(false)} className={item}>
            <BookOpen size={14} className="text-ink-subtle" />
            User guide
          </Link>
        </div>
      )}

      {/* Portaled: the top bar's backdrop-blur would otherwise trap these
          fixed dialogs inside the 56px header. */}
      {bugOpen && (
        <BodyPortal>
          <BugReportModal onClose={() => setBugOpen(false)} />
        </BodyPortal>
      )}
    </div>
  );
}
