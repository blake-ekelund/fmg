"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { ChevronRight } from "lucide-react";
import { pctChange } from "../constants";
import { LAST_YEAR, labelOf, money, moneyShort, monthLabel, type BreakdownRow, type Compare, type Dataset, type DimKey } from "./engine";

/** How the page's comparison is worded ("last year", "the period before", or its dates). */
export const CompareContext = createContext<Compare>(LAST_YEAR);
export const useCompare = () => useContext(CompareContext);
export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A figure that counts to its new value when it changes, so a recalculation
 * is seen and not just suddenly different. `fromZero` also counts up when
 * it first appears (a drawer step). Stands still for reduced motion.
 */
export function Num({ value, format, fromZero = false }: { value: number; format: (n: number) => string; fromZero?: boolean }) {
  const [shown, setShown] = useState(fromZero ? 0 : value);
  const at = useRef(fromZero ? 0 : value);
  useEffect(() => {
    const start = at.current;
    if (start === value) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const land = () => {
      at.current = value;
      setShown(value);
    };
    // The clock starts at the first frame: a frame's timestamp can be earlier
    // than "now", which would run the count backwards.
    let t0: number | null = null;
    let frame = requestAnimationFrame(function tick(t) {
      if (t0 === null) t0 = t;
      const p = still ? 1 : Math.min(1, Math.max(0, (t - t0) / 520));
      if (p === 1) return land();
      const v = start + (value - start) * (1 - Math.pow(1 - p, 3));
      at.current = v;
      setShown(v);
      frame = requestAnimationFrame(tick);
    });
    // A tab in the background gets no frames; the figure must still end up right.
    const backstop = window.setTimeout(() => {
      cancelAnimationFrame(frame);
      land();
    }, 900);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(backstop);
    };
  }, [value]);
  return <>{format(shown)}</>;
}

export const wholeNumber = (n: number) => Math.round(n).toLocaleString();
export const percent1 = (n: number) => `${n.toFixed(1)}%`;

/** Change against the comparison period. "New" when there was nothing then, nothing when both are nothing. */
export function Delta({ now, before, className, format = money }: { now: number; before: number; className?: string; format?: (n: number) => string }) {
  const cmp = useCompare();
  const change = pctChange(now, before);
  if (change === null) {
    if (now <= 0) return null;
    return <span className={clsx("font-medium text-brand-600", className)}>New</span>;
  }
  if (now <= 0 && before > 0) return <span className={clsx("font-medium text-red-600", className)}>Gone</span>;
  const up = change >= 0;
  return (
    <span className={clsx("font-medium tabular-nums", up ? "text-emerald-700" : "text-red-600", className)} title={`${format(before)} ${cmp.span}`}>
      {up ? "▲" : "▼"} {Math.abs(change * 100).toFixed(Math.abs(change) >= 1 ? 0 : 1)}%
    </span>
  );
}

/**
 * Months as paired bars: the comparison pale, this period solid. Each month is
 * a button when `onPick` is given.
 */
export function TrendBars({
  series,
  onPick,
  picked,
  size = "lg",
}: {
  series: { month: string; rev: number; prior: number }[];
  onPick?: (month: string) => void;
  picked?: string | null;
  size?: "lg" | "sm";
}) {
  const cmp = useCompare();
  const max = Math.max(1, ...series.map((s) => Math.max(s.rev, s.prior)));
  const showLastYear = series.some((s) => s.prior > 0);
  return (
    <div>
      <div className={clsx("flex items-stretch gap-1", size === "lg" ? "h-56" : "h-28")}>
        {series.map((s) => {
          const Tag = onPick ? "button" : "div";
          return (
            <Tag
              key={s.month}
              type={onPick ? "button" : undefined}
              onClick={onPick ? () => onPick(s.month) : undefined}
              title={`${monthLabel(s.month, true)}: ${money(s.rev)}${showLastYear ? ` (${cmp.short} ${money(s.prior)})` : ""}`}
              className={clsx(
                "group flex min-w-0 flex-1 flex-col rounded-lg px-0.5 pt-1 text-center transition",
                onPick && "cursor-pointer hover:bg-brand-50",
                picked === s.month && "bg-brand-50 ring-1 ring-brand-200",
              )}
            >
              <span className={clsx("block truncate font-semibold tabular-nums text-ink", size === "lg" ? "text-[11px]" : "text-[9px]")}>
                {s.rev ? moneyShort(s.rev) : ""}
              </span>
              <span className="flex min-h-0 flex-1 items-end justify-center gap-[3px] pt-1">
                {showLastYear && <span className="w-[38%] max-w-5 rounded-t bg-brand-200 transition-[height] duration-500 ease-out" style={{ height: `${(s.prior / max) * 100}%` }} />}
                <span
                  className="w-[38%] max-w-5 rounded-t bg-brand-600 transition-[height,background-color] duration-500 ease-out group-hover:bg-brand-700"
                  style={{ height: `${Math.max(s.rev > 0 ? 1 : 0, (s.rev / max) * 100)}%` }}
                />
              </span>
              <span className={clsx("block border-t border-brand-100 pt-1 text-ink-muted", size === "lg" ? "text-[11px]" : "text-[9px]")}>
                {monthLabel(s.month)}
              </span>
            </Tag>
          );
        })}
      </div>
      {showLastYear && (
        <div className="mt-2 flex items-center gap-4 text-[11px] text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-brand-600" /> This period
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-brand-200" /> {capitalize(cmp.short === "last year" ? "same months last year" : cmp.short)}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * A ranked list of one dimension's values: name, share bar, amount, change.
 * Every row is a button that drills into that value.
 */
export function BreakdownList({
  data,
  dim,
  rows,
  total,
  onPick,
  mode = "amount",
}: {
  data: Dataset;
  dim: DimKey;
  rows: BreakdownRow[];
  /** Revenue the share bars are measured against. */
  total: number;
  onPick: (value: string) => void;
  /** "change" shows the dollar change in place of the amount. */
  mode?: "amount" | "change";
}) {
  const scale = mode === "change" ? Math.max(1, ...rows.map((r) => Math.abs(r.rev - r.prior))) : Math.max(1, ...rows.map((r) => r.rev));
  return (
    <ul className="glass-rows">
      {rows.map((r) => {
        const change = r.rev - r.prior;
        const width = mode === "change" ? Math.abs(change) / scale : r.rev / scale;
        return (
          <li key={r.key}>
            <button type="button" onClick={() => onPick(r.key)} className="group flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-brand-50/70">
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="truncate text-[13px] font-medium text-ink">{labelOf(data, dim, r.key)}</span>
                  {dim === "sku" && <span className="shrink-0 text-[11px] tabular-nums text-ink-subtle">{r.key}</span>}
                </span>
                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-brand-100/70">
                  <span
                    className={clsx("block h-full rounded-full transition-[width] duration-500 ease-out", mode === "change" ? (change >= 0 ? "bg-emerald-500" : "bg-red-400") : "bg-brand-500")}
                    style={{ width: `${Math.max(1.5, width * 100)}%` }}
                  />
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-[13px] font-semibold tabular-nums text-ink">
                  {mode === "change" ? `${change >= 0 ? "+" : "-"}${money(Math.abs(change))}` : money(r.rev)}
                </span>
                <span className="block text-[11px] tabular-nums text-ink-muted">
                  {mode === "change" ? (
                    <>
                      {money(r.prior)} → {money(r.rev)}
                    </>
                  ) : (
                    <>
                      {total > 0 ? `${((r.rev / total) * 100).toFixed(r.rev / total < 0.1 ? 1 : 0)}%` : ""}
                      <Delta now={r.rev} before={r.prior} className="ml-2" />
                    </>
                  )}
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-ink-subtle opacity-0 transition group-hover:opacity-100" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
