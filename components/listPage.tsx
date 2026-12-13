"use client";

/**
 * The standard list-page kit, after the Products catalog page: one compact
 * toolbar row (segmented view switch, search, dropdown filters with counts,
 * actions on the right), a bordered table with skeleton rows while loading
 * and in-table empty states, then a quiet "Showing X of Y" footer. No KPI
 * tile rows — roll-up numbers go in the footer summary.
 *
 * Used by Orders, Prebookings, Discounts, Accounts and Reviews & Feedback.
 */

import { Search, X } from "lucide-react";
import clsx from "clsx";
import { FilterIcon } from "@/components/ui/filterIcon";

/** Page wrapper padding/spacing — same as /products. */
export const listPageCls = "space-y-3 px-4 py-4 md:px-8 md:py-5";

export const selectCls =
  "shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 focus:outline-none focus:ring-2 focus:ring-gray-300";

/** Small secondary toolbar button (Sync, Export…). */
export const toolbarBtnCls =
  "inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50";

/** Primary toolbar button (New …), pushed to the right of the toolbar. */
export const primaryBtnCls =
  "inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-50";

/**
 * Segmented control for switching a page between views. A `count` shows a
 * small amber badge (things waiting on someone).
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { key: T; label: string; count?: number }[];
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex shrink-0 rounded-lg border border-gray-200 bg-gray-50 p-0.5">
      {options.map((o) => {
        const on = value === o.key;
        return (
          <button
            key={o.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.key)}
            className={clsx(
              "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition",
              on ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800",
            )}
          >
            {o.label}
            {o.count ? (
              <span
                className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold tabular-nums text-amber-800"
                title={`${o.count} waiting`}
              >
                {o.count}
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
      <Search size={13} className={clsx("pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 transition-colors", value ? "text-sky-600" : "text-gray-400")} />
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
          className="check-pop absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700"
        >
          <X size={12} />
        </button>
      ) : null}
    </div>
  );
}

/**
 * A plain dropdown with an icon inside it, the same as the Activity Log's
 * filters: the icon nods when you reach for it and pops when the filter is
 * switched on. Use it in place of <select>; it keeps the look you give it.
 * The icon comes from `icon`, or is picked from the aria-label's words.
 * `on` says the filter is narrowing the list (it tints the icon).
 */
export function FilterSelect({
  icon,
  on,
  wrapClassName,
  className,
  style,
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement> & {
  icon?: React.ReactNode;
  on?: boolean;
  wrapClassName?: string;
}) {
  return (
    <label className={clsx("act-filter", rest.disabled && "opacity-50", wrapClassName)} data-on={!!on}>
      {icon ?? (
        <FilterIcon
          words={`${rest["aria-label"] ?? ""} ${rest.title ?? ""}`}
          size={14}
          className={on ? "text-brand-600" : "text-gray-400"}
        />
      )}
      <select {...rest} className={clsx("appearance-none", className)} style={{ paddingLeft: "2rem", paddingRight: "1.75rem", ...style }}>
        {children}
      </select>
    </label>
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
              {c === 0 ? null : c === 1 ? (
                <div className="space-y-1.5">
                  <div className="h-3 w-40 animate-pulse rounded bg-gray-100" style={{ animationDelay: `${r * 80}ms` }} />
                  <div className="h-2.5 w-64 max-w-full animate-pulse rounded bg-gray-50" style={{ animationDelay: `${r * 80}ms` }} />
                </div>
              ) : (
                <div
                  className={clsx("h-3 animate-pulse rounded bg-gray-100", c === cols - 1 ? "ml-auto w-14" : "w-20")}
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
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-ink-muted">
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
            className="rounded-lg border border-white/90 bg-white/70 px-2.5 py-1 font-medium text-ink-secondary shadow-sm transition hover:bg-white disabled:opacity-40"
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
            className="rounded-lg border border-white/90 bg-white/70 px-2.5 py-1 font-medium text-ink-secondary shadow-sm transition hover:bg-white disabled:opacity-40"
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
