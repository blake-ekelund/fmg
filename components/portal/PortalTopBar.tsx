"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FragranceTrim } from "@/components/FragranceTheme";
import { Bell, HelpCircle, LogOut, Mail, MessageSquare, Sparkles, type PortalIcon } from "@/components/portal/icons";
import { portalGet, portalHref, type PortalSummary } from "@/components/portal/api";

type MenuKey = "alerts" | "help" | "profile";

type Alert = { key: string; title: string; note: string; href: string; tone: string };

/** What the bell lists: the accounts in the rep's book that want a call. */
function alertsFrom(k: PortalSummary["kpis"]): Alert[] {
  const s = (n: number) => (n === 1 ? "" : "s");
  const out: Alert[] = [];
  if (k.at_risk > 0) {
    out.push({
      key: "at_risk",
      title: `${k.at_risk.toLocaleString()} customer${s(k.at_risk)} at risk`,
      note: "Ordering has slowed. Worth a call before they lapse.",
      href: portalHref("/portal/customers?status=at_risk"),
      tone: "bg-amber-400",
    });
  }
  if (k.churned > 0) {
    out.push({
      key: "churned",
      title: `${k.churned.toLocaleString()} customer${s(k.churned)} stopped ordering`,
      note: "No order in a long while. See who to win back.",
      href: portalHref("/portal/customers?status=churned"),
      tone: "bg-rose-400",
    });
  }
  if (k.no_orders > 0) {
    out.push({
      key: "none",
      title: `${k.no_orders.toLocaleString()} customer${s(k.no_orders)} with no orders yet`,
      note: "Set up but never ordered.",
      href: portalHref("/portal/customers?status=none"),
      tone: "bg-gray-300",
    });
  }
  return out;
}

const ICON_BTN =
  "relative flex h-10 w-10 items-center justify-center rounded-xl text-ink-secondary transition hover:bg-white/70 hover:text-ink aria-expanded:bg-white/80 aria-expanded:text-ink";
const PANEL = "absolute right-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-line bg-surface shadow-overlay";
const ITEM = "flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-ink-secondary transition hover:bg-surface-muted hover:text-ink";

/**
 * The rep portal's top bar (desktop): alerts, help, the assistant and the
 * account menu, in the staff top bar's place. Phones keep the menu button.
 */
export default function PortalTopBar({
  firstName,
  email,
  previewAgency,
  onOpenAssistant,
  onSignOut,
}: {
  firstName: string | null | undefined;
  email: string | null | undefined;
  /** Set while an owner or admin is previewing: sign out is switched off. */
  previewAgency: string | null;
  onOpenAssistant: () => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState<MenuKey | null>(null);
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [alertsError, setAlertsError] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    portalGet<PortalSummary>("/api/portal/summary")
      .then((d) => setAlerts(alertsFrom(d.kpis)))
      .catch(() => setAlertsError(true));
  }, []);

  // Click away or Escape closes whichever menu is open.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const toggle = (k: MenuKey) => setOpen((v) => (v === k ? null : k));
  const initial = (firstName || "?").trim().charAt(0).toUpperCase();
  const count = alerts?.length ?? 0;

  const iconButton = (k: MenuKey, label: string, Icon: PortalIcon, dot = false) => (
    <button type="button" aria-label={label} title={label} aria-haspopup="true" aria-expanded={open === k} onClick={() => toggle(k)} className={ICON_BTN}>
      <Icon size={20} />
      {dot && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white" />}
    </button>
  );

  return (
    <header className="glass sticky top-0 z-30 hidden h-18 items-center justify-between gap-6 border-b border-brand-900/10 px-8 md:flex">
      <FragranceTrim />
      <div className="flex min-w-0 items-center gap-3">
        <span className="text-[12px] font-semibold uppercase tracking-[0.2em] text-ink-muted">Rep Portal</span>
        {previewAgency && (
          <span className="truncate rounded-full bg-accent-100 px-2.5 py-1 text-[12px] font-semibold text-accent-700">
            Previewing agency {previewAgency}
          </span>
        )}
      </div>

      <div ref={ref} className="flex shrink-0 items-center gap-1">
        {/* Alerts */}
        <div className="relative">
          {iconButton("alerts", count > 0 ? `Alerts (${count})` : "Alerts", Bell, count > 0)}
          {open === "alerts" && (
            <div className={`${PANEL} w-80`}>
              <div className="border-b border-line px-4 py-3 text-sm font-semibold text-ink">Alerts</div>
              {alertsError ? (
                <p className="px-4 py-5 text-sm text-ink-muted">Alerts couldn&apos;t load. Refresh the page to try again.</p>
              ) : !alerts ? (
                <p className="px-4 py-5 text-sm text-ink-muted">Loading…</p>
              ) : alerts.length === 0 ? (
                <p className="px-4 py-5 text-sm text-ink-muted">Nothing needs you right now.</p>
              ) : (
                alerts.map((a) => (
                  <Link key={a.key} href={a.href} onClick={() => setOpen(null)} className={`${ITEM} items-start`}>
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.tone}`} />
                    <span className="min-w-0">
                      <span className="block font-medium text-ink">{a.title}</span>
                      <span className="block text-xs text-ink-muted">{a.note}</span>
                    </span>
                  </Link>
                ))
              )}
            </div>
          )}
        </div>

        {/* Help */}
        <div className="relative">
          {iconButton("help", "Help", HelpCircle)}
          {open === "help" && (
            <div className={`${PANEL} w-72`}>
              <div className="border-b border-line px-4 py-3 text-sm font-semibold text-ink">Help</div>
              <button
                type="button"
                className={ITEM}
                onClick={() => {
                  setOpen(null);
                  onOpenAssistant();
                }}
              >
                <Sparkles size={18} className="shrink-0 text-brand-600" />
                <span>
                  <span className="block font-medium text-ink">Ask the assistant</span>
                  <span className="block text-xs text-ink-muted">Customers, orders, what&apos;s in stock</span>
                </span>
              </button>
              <Link href={portalHref("/portal/contact")} onClick={() => setOpen(null)} className={ITEM}>
                <Mail size={18} className="shrink-0 text-brand-600" />
                <span>
                  <span className="block font-medium text-ink">Contact FMG</span>
                  <span className="block text-xs text-ink-muted">Reach the team directly</span>
                </span>
              </Link>
            </div>
          )}
        </div>

        {/* Assistant */}
        <button
          type="button"
          aria-label="Open the assistant"
          title="Ask the assistant"
          onClick={() => {
            setOpen(null);
            onOpenAssistant();
          }}
          className={ICON_BTN}
        >
          <MessageSquare size={20} />
        </button>

        <div className="mx-2 h-5 w-px bg-line" />

        {/* Profile */}
        <div className="relative">
          <button
            type="button"
            aria-label="Account"
            aria-haspopup="true"
            aria-expanded={open === "profile"}
            onClick={() => toggle("profile")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-700 text-sm font-semibold text-white ring-2 ring-white/80 transition hover:bg-brand-600"
          >
            {initial}
          </button>
          {open === "profile" && (
            <div className={`${PANEL} w-64`}>
              <div className="border-b border-line bg-surface-muted px-4 py-3">
                <div className="truncate text-sm font-medium text-ink">{firstName || "Signed in"}</div>
                {email && <div className="truncate text-xs text-ink-muted">{email}</div>}
                <div className="mt-0.5 text-xs text-ink-muted">{previewAgency ? "Previewing as a rep" : "Sales rep"}</div>
              </div>
              {/* In preview, signing out would log the admin out of the staff app. */}
              <button
                type="button"
                onClick={previewAgency ? undefined : onSignOut}
                disabled={!!previewAgency}
                title={previewAgency ? "Disabled while previewing" : undefined}
                className={`${ITEM} disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent`}
              >
                <LogOut size={17} className="shrink-0" />
                Log out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
