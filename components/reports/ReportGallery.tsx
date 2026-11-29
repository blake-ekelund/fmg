"use client";

import Link from "next/link";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, CalendarClock } from "lucide-react";
import { reportsApi } from "@/lib/reports/client";
import { describeSchedule } from "@/lib/reports/schedule";
import { formatValue, kpiDelta } from "@/lib/reports/shape";
import type { ValueFormat } from "@/lib/reports/types";
import type { ReportRow } from "./SavedReportsTable";

/* The Reports page as cards: each report shows its headline number, how that
   compares with the period before, and a small trend — read live when the card
   scrolls into view (GET /api/reports/<id>/headline runs just those two
   widgets). Managing a report (schedule, pause, delete) is in the list view
   and on the report itself; a card is for reading and opening. */

type Headline = {
  kpi: { title: string; value: number | null; compare: number | null; format: ValueFormat; compareLabel: string | null } | null;
  spark: number[];
  periodLabel: string | null;
};

/** A tiny trend line; nothing when there are fewer than two points. */
function Sparkline({ values, up }: { values: number[]; up: boolean }) {
  if (values.length < 2) return null;
  const w = 120;
  const h = 36;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 3 - ((v - min) / span) * (h - 6)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={clsx("h-9 w-[120px] shrink-0", up ? "text-positive" : "text-brand-400")} aria-hidden>
      <path d={`${line} L${w},${h} L0,${h} Z`} fill="currentColor" opacity={0.1} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Card({ r }: { r: ReportRow }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [head, setHead] = useState<Headline | "error" | null>(null);

  // Read the headline once the card is on (or near) the screen.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        reportsApi<Headline>(`/api/reports/${r.id}/headline`)
          .then((h) => !cancelled && setHead(h))
          .catch(() => !cancelled && setHead("error"));
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
    // A changed report (new widgets or period) re-reads its headline.
  }, [r.id, r.updated_at]);

  const kpi = head && head !== "error" ? head.kpi : null;
  const delta = kpi ? kpiDelta(kpi.value, kpi.compare) : null;
  const spark = head && head !== "error" ? head.spark : [];

  return (
    <Link
      ref={ref}
      href={`/reports/${r.id}`}
      className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-5 shadow-card transition hover:border-brand-400 hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 truncate text-sm font-semibold text-ink group-hover:text-brand-700" title={r.title}>
          {r.title}
        </h3>
        {r.is_draft && (
          <span className="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warning">Not saved</span>
        )}
      </div>

      {/* Headline */}
      <div className="mt-3 flex min-h-[64px] items-end justify-between gap-3">
        {head === null ? (
          <div className="space-y-2">
            <div className="h-3 w-20 animate-pulse rounded bg-surface-sunken" />
            <div className="h-7 w-28 animate-pulse rounded bg-surface-sunken" />
          </div>
        ) : kpi ? (
          <div className="min-w-0">
            <div className="truncate text-xs text-ink-muted">{kpi.title}</div>
            <div className="text-2xl font-semibold tabular-nums text-ink">{formatValue(kpi.value, kpi.format)}</div>
            {delta != null && (
              <div className={clsx("flex items-center gap-1 text-xs", delta >= 0 ? "text-positive" : "text-critical")}>
                {delta >= 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                <span className="font-semibold tabular-nums">{Math.abs(delta * 100).toFixed(1)}%</span>
                {kpi.compareLabel && <span className="truncate text-ink-muted">{kpi.compareLabel}</span>}
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-ink-muted">
            {head === "error" ? "Couldn't read the latest numbers." : `${r.widgets.length} ${r.widgets.length === 1 ? "item" : "items"}`}
          </div>
        )}
        <Sparkline values={spark} up={delta == null || delta >= 0} />
      </div>

      {r.description && <p className="mt-3 line-clamp-2 text-xs text-ink-secondary">{r.description}</p>}

      <div className="mt-auto flex items-center gap-2 pt-4 text-[11px] text-ink-muted">
        {head && head !== "error" && head.periodLabel && <span className="truncate">{head.periodLabel}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {r.schedule ? (
            <span className={clsx("flex items-center gap-1", r.schedule_enabled ? "text-positive" : "text-ink-subtle")} title={`Emailed to ${r.schedule.recipients.join(", ")}`}>
              <CalendarClock className="h-3.5 w-3.5" />
              {describeSchedule(r.schedule)}
              {r.schedule_enabled ? "" : r.is_draft ? " (starts when saved)" : " (paused)"}
            </span>
          ) : (
            r.owner_name && <span>By {r.owner_name}</span>
          )}
        </span>
      </div>
    </Link>
  );
}

export default function ReportGallery({ rows }: { rows: ReportRow[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((r) => (
        <Card key={r.id} r={r} />
      ))}
    </div>
  );
}
