"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import type { CalendarEventKind, OverviewEvent } from "@/lib/dashboardOverview";

/**
 * A compact month calendar of what's coming up — task due dates, scheduled
 * social and blog posts, pinned automation emails, promotion start/end dates
 * and planned content. Dots mark days with something on them; the list under
 * the grid shows the next items, or the picked day's.
 */

const KIND: Record<CalendarEventKind, { label: string; dot: string }> = {
  task: { label: "Tasks", dot: "bg-gray-700" },
  social: { label: "Social", dot: "bg-pink-500" },
  blog: { label: "Blog", dot: "bg-violet-500" },
  email: { label: "Email", dot: "bg-blue-500" },
  promo: { label: "Promos", dot: "bg-amber-500" },
  content: { label: "Content", dot: "bg-emerald-500" },
};

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const MAX_UPCOMING = 8;
/** The overview endpoint loads this month plus the next three. */
const MONTHS_AHEAD = 3;

function localISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dayLabel(iso: string, todayISO: string): string {
  if (iso === todayISO) return "Today";
  const d = new Date(`${iso}T12:00:00`);
  const tomorrow = new Date(`${todayISO}T12:00:00`);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (iso === localISO(tomorrow)) return "Tomorrow";
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export default function UpcomingCalendar({
  events,
  overdueTaskCount,
  loading,
}: {
  events: OverviewEvent[];
  /** The signed-in user's own overdue tasks (they can predate the calendar window). */
  overdueTaskCount: number;
  loading: boolean;
}) {
  const todayISO = localISO(new Date());
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);

  const now = new Date();
  const month = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const year = month.getFullYear();
  const m = month.getMonth();
  const lead = month.getDay();
  const totalDays = new Date(year, m + 1, 0).getDate();

  const byDate = useMemo(() => {
    const map = new Map<string, OverviewEvent[]>();
    for (const e of events) {
      const list = map.get(e.date);
      if (list) list.push(e);
      else map.set(e.date, [e]);
    }
    return map;
  }, [events]);

  const usedKinds = useMemo(
    () => (Object.keys(KIND) as CalendarEventKind[]).filter((k) => events.some((e) => e.kind === k)),
    [events],
  );

  const overdueTasks = overdueTaskCount;

  const listed = picked
    ? (byDate.get(picked) ?? [])
    : events.filter((e) => e.date >= todayISO).slice(0, MAX_UPCOMING);
  const upcomingTotal = events.filter((e) => e.date >= todayISO).length;

  return (
    <section className="rounded-xl border border-gray-200 bg-white">
      <header className="flex items-center gap-2 border-b border-gray-100 px-4 py-3">
        <CalendarDays size={16} className="shrink-0 text-gray-400" />
        <h2 className="text-sm font-semibold text-gray-900">
          {month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
        </h2>
        <div className="ml-auto flex items-center gap-1">
          {offset !== 0 && (
            <button
              type="button"
              onClick={() => {
                setOffset(0);
                setPicked(null);
              }}
              className="rounded-md px-2 py-1 text-xs font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-900"
            >
              Today
            </button>
          )}
          <button
            type="button"
            aria-label="Previous month"
            disabled={offset <= 0}
            onClick={() => setOffset((o) => o - 1)}
            className="rounded-md p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            aria-label="Next month"
            disabled={offset >= MONTHS_AHEAD}
            onClick={() => setOffset((o) => o + 1)}
            className="rounded-md p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </header>

      <div className="px-3 pt-3">
        <div className="grid grid-cols-7 text-center text-[10px] font-semibold uppercase tracking-wider text-gray-400">
          {WEEKDAYS.map((d, i) => (
            <div key={i} className="py-1">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5">
          {Array.from({ length: lead }).map((_, i) => (
            <div key={`lead-${i}`} />
          ))}
          {Array.from({ length: totalDays }).map((_, i) => {
            const iso = localISO(new Date(year, m, i + 1));
            const dayEvents = byDate.get(iso) ?? [];
            const kinds = Array.from(new Set(dayEvents.map((e) => e.kind))).slice(0, 3);
            const isToday = iso === todayISO;
            const isPicked = iso === picked;
            const isPast = iso < todayISO;
            return (
              <button
                key={iso}
                type="button"
                onClick={() => setPicked(isPicked ? null : iso)}
                aria-pressed={isPicked}
                aria-label={`${dayLabel(iso, todayISO)}${dayEvents.length ? `, ${dayEvents.length} item${dayEvents.length > 1 ? "s" : ""}` : ""}`}
                className={clsx(
                  "flex h-10 flex-col items-center justify-center gap-0.5 rounded-lg transition-colors",
                  isPicked ? "bg-gray-900" : "hover:bg-gray-100",
                )}
              >
                <span
                  className={clsx(
                    "flex h-5 w-5 items-center justify-center rounded-full text-xs tabular-nums",
                    isPicked
                      ? "font-semibold text-white"
                      : isToday
                        ? "bg-gray-900 font-semibold text-white"
                        : isPast
                          ? "text-gray-400"
                          : "text-gray-700",
                  )}
                >
                  {i + 1}
                </span>
                <span className="flex h-1.5 items-center gap-0.5">
                  {kinds.map((k) => (
                    <span
                      key={k}
                      className={clsx("h-1.5 w-1.5 rounded-full", isPicked ? "bg-white" : KIND[k].dot)}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        {usedKinds.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 px-1 text-[11px] text-gray-500">
            {usedKinds.map((k) => (
              <span key={k} className="inline-flex items-center gap-1">
                <span className={clsx("h-1.5 w-1.5 rounded-full", KIND[k].dot)} />
                {KIND[k].label}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="mt-3 border-t border-gray-100">
        <div className="flex items-baseline gap-2 px-4 pt-3 pb-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400">
            {picked ? dayLabel(picked, todayISO) : "Coming up"}
          </h3>
          {picked ? (
            <button
              type="button"
              onClick={() => setPicked(null)}
              className="ml-auto text-xs font-medium text-gray-500 hover:text-gray-900"
            >
              Show upcoming
            </button>
          ) : (
            overdueTasks > 0 && (
              <Link href="/task-list" className="ml-auto text-xs font-medium text-rose-600 hover:text-rose-700">
                {overdueTasks} of your tasks overdue
              </Link>
            )
          )}
        </div>

        {loading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-8 animate-pulse rounded-lg bg-gray-50" />
            ))}
          </div>
        ) : listed.length === 0 ? (
          <p className="px-4 pt-2 pb-4 text-sm text-gray-500">
            {picked ? "Nothing on this day." : "Nothing scheduled in the next few months."}
          </p>
        ) : (
          <ul className="pb-2">
            {listed.map((e) => (
              <li key={e.id}>
                <Link
                  href={e.href}
                  className="flex items-start gap-2.5 px-4 py-2 transition-colors hover:bg-gray-50"
                >
                  <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", KIND[e.kind].dot)} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-gray-900">{e.title}</div>
                    <div className="truncate text-xs text-gray-500">{e.detail}</div>
                  </div>
                  {!picked && (
                    <span
                      className={clsx(
                        "shrink-0 pt-0.5 text-xs tabular-nums",
                        e.date === todayISO ? "font-semibold text-gray-900" : "text-gray-400",
                      )}
                    >
                      {dayLabel(e.date, todayISO)}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {!picked && !loading && upcomingTotal > listed.length && (
          <p className="px-4 pb-3 text-xs text-gray-400">
            +{upcomingTotal - listed.length} more later — pick a day to see it.
          </p>
        )}
      </div>
    </section>
  );
}
