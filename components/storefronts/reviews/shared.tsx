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

export const selectCls =
  "shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 focus:outline-none focus:ring-2 focus:ring-gray-300";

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
    <div role="tablist" aria-label="Kind of feedback" className="inline-flex shrink-0 rounded-lg border border-gray-200 bg-gray-50 p-0.5">
      {opts.map((o) => {
        const on = view === o.key;
        const n = counts[o.key] ?? 0;
        return (
          <button
            key={o.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.key)}
            className={clsx(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition",
              on ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800",
            )}
          >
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

export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative min-w-[200px] max-w-[420px] flex-1">
      <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-7 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-300"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700"
        >
          <X size={12} />
        </button>
      ) : null}
    </div>
  );
}

/** Header cells for a table — matches the Products catalog header. */
export function TableHead({ cols }: { cols: { label: string; className?: string }[] }) {
  return (
    <thead>
      <tr className="border-b border-gray-100 text-left text-[10px] uppercase tracking-wider text-gray-400">
        {cols.map((c, i) => (
          <th key={i} className={clsx("px-3 py-2 font-medium", c.className)}>
            {c.label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/**
 * Loading rows shaped like the real ones (stars, two-line text, chips), so
 * the table doesn't jump when data lands.
 */
export function SkeletonRows({ cols, rows = 6 }: { cols: number; rows?: number }) {
  return (
    <tbody aria-hidden>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r} className="border-b border-gray-50 last:border-0">
          {Array.from({ length: cols }).map((__, c) => (
            <td key={c} className="px-3 py-3 align-top">
              {c === 1 ? (
                <div className="space-y-1.5">
                  <div className="h-3 w-40 animate-pulse rounded bg-gray-100" style={{ animationDelay: `${r * 80}ms` }} />
                  <div className="h-2.5 w-64 max-w-full animate-pulse rounded bg-gray-50" style={{ animationDelay: `${r * 80}ms` }} />
                </div>
              ) : (
                <div
                  className={clsx("h-3 animate-pulse rounded bg-gray-100", c === 0 ? "w-16" : c === cols - 1 ? "ml-auto w-14" : "w-20")}
                  style={{ animationDelay: `${r * 80}ms` }}
                />
              )}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

/** A full-width message inside the table body (empty list, no matches). */
export function TableMessage({
  cols,
  icon,
  title,
  children,
}: {
  cols: number;
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <tbody>
      <tr>
        <td colSpan={cols}>
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="mb-3 rounded-full bg-gray-100 p-3 text-gray-400">{icon}</div>
            <p className="text-sm font-medium text-gray-900">{title}</p>
            {children ? <div className="mt-1 max-w-md text-sm text-gray-500">{children}</div> : null}
          </div>
        </td>
      </tr>
    </tbody>
  );
}

export function Pager({
  page,
  pageCount,
  total,
  pageSize,
  onPage,
  summary,
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  onPage: (p: number) => void;
  /** Extra roll-up after the count, e.g. "avg 4.6★ · 80% verified". */
  summary?: React.ReactNode;
}) {
  if (total === 0) return null;
  const from = page * pageSize + 1;
  const to = Math.min((page + 1) * pageSize, total);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-gray-400">
      <span>
        Showing {pageCount > 1 ? `${from}–${to}` : total} of {total}
      </span>
      {summary ? <span className="text-gray-400">· {summary}</span> : null}
      {pageCount > 1 ? (
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => onPage(page - 1)}
            className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-40"
          >
            Previous
          </button>
          <span className="tabular-nums">
            {page + 1} / {pageCount}
          </span>
          <button
            type="button"
            disabled={page >= pageCount - 1}
            onClick={() => onPage(page + 1)}
            className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function ErrorBar({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
      <span className="min-w-0 flex-1">{message}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
        <X size={14} />
      </button>
    </div>
  );
}

/* ─── Review links ────────────────────────────────────────────────────────
   Where reviews come from. The insert QR and generic email link are the same
   page with a different ?src so the moderation list can say which worked.
   NI's storefront isn't live yet — naturalinspirations.com is still the old
   Shopify site, which has no /review page — so only Sassy's links are real. */

const REVIEW_LINKS: { store: StoreKey; base: string | null }[] = [
  { store: "sassy", base: "https://sassyandco.com" },
  { store: "ni", base: null },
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
        className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-gray-800"
      >
        <Link2 size={14} />
        Review links
      </button>
      {open ? (
        <div className="absolute right-0 z-30 mt-1.5 w-[380px] rounded-xl border border-gray-200 bg-white p-3 shadow-lg">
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
