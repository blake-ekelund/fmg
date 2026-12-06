"use client";

/**
 * Building blocks shared by the two views of /storefronts/reviews (product
 * reviews + store feedback). They follow the Products catalog page: one
 * compact toolbar row, a bordered table, a quiet "Showing X of Y" footer —
 * no KPI tiles.
 */

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, Search, Star, X } from "lucide-react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/browser";

export type StoreKey = "sassy" | "ni";
export type StoreFilter = "all" | StoreKey;
export type ReviewsView = "products" | "store";

export const STORE_LABEL: Record<StoreKey, string> = { sassy: "Sassy", ni: "NI" };

export async function authHeader(): Promise<Record<string, string>> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** "3 hours ago", "Yesterday", "Nov 12" — the exact time goes in a tooltip. */
export function ago(iso: string): string {
  const then = new Date(iso);
  const mins = Math.floor((Date.now() - then.getTime()) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(then.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
}


export function Stars({ rating, size = 12, label }: { rating: number | null; size?: number; label?: string }) {
  if (!rating) return <span className="text-gray-300">—</span>;
  return (
    <span className="inline-flex items-center gap-0.5" title={`${label ? `${label}: ` : ""}${rating} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} className={n <= rating ? "fill-amber-400 text-amber-400" : "fill-gray-100 text-gray-200"} />
      ))}
      <span className="sr-only">{rating} of 5</span>
    </span>
  );
}

export function StoreBadge({ store }: { store: StoreKey }) {
  return (
    <span
      className={clsx(
        "inline-flex rounded-md px-2 py-0.5 text-xs font-medium",
        store === "sassy" ? "bg-pink-50 text-pink-700" : "bg-emerald-50 text-emerald-700",
      )}
    >
      {STORE_LABEL[store]}
    </span>
  );
}

/** Product reviews ↔ store feedback. Sits first in each view's toolbar. */
export function ViewSwitch({
  view,
  onChange,
  counts,
}: {
  view: ReviewsView;
  onChange: (v: ReviewsView) => void;
  /** Items waiting on someone, per view — shown as a dot-count. */
  counts: Partial<Record<ReviewsView, number>>;
}) {
  const opts: { key: ReviewsView; label: string }[] = [
    { key: "products", label: "Product reviews" },
    { key: "store", label: "Store feedback" },
  ];
  return (
    <div className="glass-seg shrink-0" role="group" aria-label="Kind of feedback">
      {opts.map((o) => {
        const n = counts[o.key] ?? 0;
        return (
          <button key={o.key} type="button" aria-pressed={view === o.key} onClick={() => onChange(o.key)} className="glass-btn">
            {o.label}
            {n > 0 ? (
              <span
                className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold tabular-nums text-amber-800"
                title={`${n} waiting`}
              >
                {n}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** The toolbar's search box, in glass. */
export function GlassSearch({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative min-w-[200px] max-w-[360px] flex-1">
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="glass-input w-full pl-9 pr-8 placeholder:text-ink-subtle"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded p-1 text-ink-subtle hover:text-ink"
        >
          <X size={12} />
        </button>
      ) : null}
    </div>
  );
}

/** Table header on glass. */
export function GlassTableHead({ cols }: { cols: { label: string; className?: string }[] }) {
  return (
    <thead>
      <tr className="glass-table-head text-left text-[10px] uppercase tracking-wider text-ink-muted">
        {cols.map((c, i) => (
          <th key={i} className={clsx("px-3 py-2.5 font-medium", c.className)}>
            {c.label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

export { SkeletonRows, TableMessage, Pager, ErrorBar } from "@/components/listPage";


/* ─── Review links ────────────────────────────────────────────────────────
   Where reviews come from. The insert QR and generic email link are the same
   page with a different ?src so the moderation list can say which worked.
   NI's new store lives at redek.io (naturalinspirations.com is still the
   old Shopify site, which has no /review page). */

const REVIEW_LINKS: { store: StoreKey; base: string | null }[] = [
  { store: "sassy", base: "https://sassyandco.com" },
  { store: "ni", base: "https://www.redek.io" },
];

const LINK_KINDS: { src: string; label: string; hint: string }[] = [
  { src: "insert", label: "Order insert QR", hint: "Print as a QR code on the packing insert" },
  { src: "email", label: "Email link", hint: "For a follow-up email or automation" },
  { src: "invoice", label: "Invoice link", hint: "For the bottom of an invoice" },
];

export function ReviewLinksButton() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function copy(url: string) {
    void navigator.clipboard.writeText(url);
    setCopied(url);
    setTimeout(() => setCopied((c) => (c === url ? null : c)), 1500);
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="glass-btn glass-btn-primary"
      >
        <Link2 size={15} />
        Review links
      </button>
      {open ? (
        <div className="glass-menu absolute right-0 z-30 mt-2 w-[380px] p-3">
          <div className="text-sm font-medium text-gray-900">Ask for reviews</div>
          <p className="mt-0.5 text-xs text-gray-500">
            Every review lands here as pending. Add <span className="font-mono">&amp;o=</span> plus the order id to mark it a
            verified purchase.
          </p>
          {REVIEW_LINKS.map(({ store, base }) => (
            <div key={store} className="mt-3">
              <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-gray-400">{STORE_LABEL[store]}</div>
              {base ? (
                <ul className="space-y-1">
                  {LINK_KINDS.map((k) => {
                    const url = `${base}/review?src=${k.src}`;
                    const done = copied === url;
                    return (
                      <li key={k.src}>
                        <button
                          type="button"
                          onClick={() => copy(url)}
                          title={k.hint}
                          className="group flex w-full items-center gap-2 rounded-lg border border-gray-100 px-2.5 py-1.5 text-left hover:border-gray-300 hover:bg-gray-50"
                        >
                          <span className="w-28 shrink-0 text-xs font-medium text-gray-700">{k.label}</span>
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-gray-400">
                            {url.replace(/^https:\/\//, "")}
                          </span>
                          {done ? (
                            <Check size={13} className="shrink-0 text-emerald-600" />
                          ) : (
                            <Copy size={13} className="shrink-0 text-gray-300 group-hover:text-gray-600" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-lg bg-gray-50 px-2.5 py-2 text-xs text-gray-500">
                  Not ready yet — naturalinspirations.com is still the old Shopify site, which has no review page. Links appear
                  here once the new NI store is live.
                </p>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
