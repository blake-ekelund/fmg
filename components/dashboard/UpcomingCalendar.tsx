"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { CalendarDays, ChevronLeft, ChevronRight, Star } from "lucide-react";
import type { CalendarEventKind, OverviewEvent } from "@/lib/dashboardOverview";
import {
  getMarketingDays,
  MARKETING_DAYS_LAST_YEAR,
  MARKETING_KIND_LABEL,
  type MarketingDay,
} from "@/lib/marketingDays";

/**
 * A compact month calendar of what's coming up — task due dates, scheduled
 * social and blog posts, pinned automation emails, promotion start/end dates
 * and planned content — with holidays and promo-worthy days (lib/marketingDays)
 * highlighted on the grid.
 *
 * Under the grid: the next 7 days (or the picked day), then the next few
 * promo days further out, because those need lead time to plan around.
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
const UPCOMING_DAYS = 7;
/** How many promo days beyond the 7-day window to list under "plan ahead". */
const PLAN_AHEAD_COUNT = 5;
const PROMO_HREF = "/storefronts/discounts";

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
  const sameYear = iso.slice(0, 4) === todayISO.slice(0, 4);
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

function daysUntil(iso: string, todayISO: string): number {
  return Math.round(
    (new Date(`${iso}T12:00:00`).getTime() - new Date(`${todayISO}T12:00:00`).getTime()) / 86_400_000,
  );
}

/** One row in a list: a scheduled item or a holiday / promo day. */
type Row =
  | { type: "event"; date: string; event: OverviewEvent }
  | { type: "day"; date: string; day: MarketingDay };

function ListRow({ row, showDate, todayISO }: { row: Row; showDate: boolean; todayISO: string }) {
  const isDay = row.type === "day";
  const title = isDay ? row.day.name : row.event.title;
  const detail = isDay
    ? `${MARKETING_KIND_LABEL[row.day.kind]} · ${row.day.note}`
    : row.event.detail;
  return (
    <li>
      <Link
        href={isDay ? PROMO_HREF : row.event.href}
        title={isDay ? `${row.day.name} — ${row.day.note}` : undefined}
        className={clsx(
          "flex items-start gap-2.5 px-4 py-2 transition-colors",
          isDay ? "bg-amber-50/60 hover:bg-amber-50" : "hover:bg-gray-50",
        )}
      >
        {isDay ? (
          <Star size={12} className="mt-1 shrink-0 fill-amber-400 text-amber-500" />
        ) : (
          <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", KIND[row.event.kind].dot)} />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-gray-900">
            {title}
            {isDay && row.day.approximate && (
              <span className="ml-1.5 text-[11px] font-normal text-amber-700">confirm date</span>
            )}
          </div>
          <div className={clsx("text-xs text-gray-500", isDay ? "line-clamp-2" : "truncate")}>{detail}</div>
        </div>
        {showDate && (
          <span
            className={clsx(
              "shrink-0 pt-0.5 text-xs tabular-nums",
              row.date === todayISO ? "font-semibold text-gray-900" : "text-gray-400",
            )}
          >
            {dayLabel(row.date, todayISO)}
          </span>
        )}
      </Link>
    </li>
  );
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
  // The calendar runs through the last year the promo-day list covers.
  const maxOffset = Math.max(
    0,
    (MARKETING_DAYS_LAST_YEAR - now.getFullYear()) * 12 + (11 - now.getMonth()),
  );

  const marketingDays = useMemo(() => getMarketingDays(), []);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, OverviewEvent[]>();
    for (const e of events) {
      const list = map.get(e.date);
      if (list) list.push(e);
      else map.set(e.date, [e]);
    }
    return map;
  }, [events]);

  const daysByDate = useMemo(() => {
    const map = new Map<string, MarketingDay[]>();
    for (const d of marketingDays) {
      const list = map.get(d.date);
      if (list) list.push(d);
      else map.set(d.date, [d]);
    }
    return map;
  }, [marketingDays]);

  const usedKinds = useMemo(
    () => (Object.keys(KIND) as CalendarEventKind[]).filter((k) => events.some((e) => e.kind === k)),
    [events],
  );

  // "Coming up" is the next 7 days only (today through a week out); anything
  // later is on the grid and shows when its day is picked.
  const weekOut = new Date();
  weekOut.setDate(weekOut.getDate() + UPCOMING_DAYS);
  const weekOutISO = localISO(weekOut);

  /** Promo days first within a day, then the scheduled items. */
  const rowsFor = (inRange: (date: string) => boolean): Row[] => {
    const rows: Row[] = [
      ...marketingDays.filter((d) => inRange(d.date)).map((day) => ({ type: "day" as const, date: day.date, day })),
      ...events.filter((e) => inRange(e.date)).map((event) => ({ type: "event" as const, date: event.date, event })),
    ];
    return rows.sort((a, b) =>
      a.date === b.date ? (a.type === b.type ? 0 : a.type === "day" ? -1 : 1) : a.date.localeCompare(b.date),
    );
  };

  const listed = picked
    ? rowsFor((d) => d === picked)
    : rowsFor((d) => d >= todayISO && d <= weekOutISO);

  const planAhead = picked
    ? []
    : marketingDays.filter((d) => d.date > weekOutISO).slice(0, PLAN_AHEAD_COUNT);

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
            disabled={offset >= maxOffset}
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
        <div className="grid grid-cols-7 gap-0.5">
          {Array.from({ length: lead }).map((_, i) => (
            <div key={`lead-${i}`} />
          ))}
          {Array.from({ length: totalDays }).map((_, i) => {
            const iso = localISO(new Date(year, m, i + 1));
            const dayEvents = eventsByDate.get(iso) ?? [];
            const special = daysByDate.get(iso) ?? [];
            const kinds = Array.from(new Set(dayEvents.map((e) => e.kind))).slice(0, 3);
            const isToday = iso === todayISO;
            const isPicked = iso === picked;
            const isPast = iso < todayISO;
            const isSpecial = special.length > 0;
            const count = dayEvents.length;
            const label = [
              dayLabel(iso, todayISO),
              ...special.map((s) => s.name),
              count ? `${count} scheduled item${count > 1 ? "s" : ""}` : null,
            ]
              .filter(Boolean)
              .join(", ");
            return (
              <button
                key={iso}
                type="button"
                onClick={() => setPicked(isPicked ? null : iso)}
                aria-pressed={isPicked}
                aria-label={label}
                title={isSpecial ? special.map((s) => s.name).join(" · ") : undefined}
                className={clsx(
                  "flex h-10 flex-col items-center justify-center gap-0.5 rounded-lg transition-colors",
                  isPicked
                    ? "bg-gray-900"
                    : isSpecial
                      ? clsx(
                          "bg-amber-100 ring-1 ring-inset ring-amber-300 hover:bg-amber-200",
                          isPast && "opacity-50",
                        )
                      : "hover:bg-gray-100",
                )}
              >
                <span
                  className={clsx(
                    "flex h-5 w-5 items-center justify-center rounded-full text-xs tabular-nums",
                    isPicked
                      ? "font-semibold text-white"
                      : isToday
                        ? "bg-gray-900 font-semibold text-white"
                        : isSpecial
                          ? "font-semibold text-amber-900"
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

        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 px-1 text-[11px] text-gray-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-100 ring-1 ring-inset ring-amber-300" />
            Holiday / promo day
          </span>
          {usedKinds.map((k) => (
            <span key={k} className="inline-flex items-center gap-1">
              <span className={clsx("h-1.5 w-1.5 rounded-full", KIND[k].dot)} />
              {KIND[k].label}
            </span>
          ))}
        </div>
      </div>

      <div className="mt-3 border-t border-gray-100">
        <div className="flex items-baseline gap-2 px-4 pt-3 pb-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400">
            {picked ? dayLabel(picked, todayISO) : "Coming up · next 7 days"}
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
            overdueTaskCount > 0 && (
              <Link href="/task-list" className="ml-auto text-xs font-medium text-rose-600 hover:text-rose-700">
                {overdueTaskCount} of your tasks overdue
              </Link>
            )
          )}
        </div>

        {loading && listed.length === 0 ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-8 animate-pulse rounded-lg bg-gray-50" />
            ))}
          </div>
        ) : listed.length === 0 ? (
          <p className="px-4 pt-2 pb-4 text-sm text-gray-500">
            {picked ? "Nothing on this day." : "Nothing in the next 7 days."}
          </p>
        ) : (
          <ul className="max-h-96 overflow-y-auto pb-2">
            {listed.map((row) => (
              <ListRow
                key={row.type === "day" ? row.day.id : row.event.id}
                row={row}
                showDate={!picked}
                todayISO={todayISO}
              />
            ))}
          </ul>
        )}
      </div>

      {planAhead.length > 0 && (
        <div className="border-t border-gray-100">
          <h3 className="px-4 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
            Promo days to plan for
          </h3>
          <ul className="pb-2">
            {planAhead.map((d) => {
              const n = daysUntil(d.date, todayISO);
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => {
                      const target = new Date(`${d.date}T12:00:00`);
                      setOffset(
                        (target.getFullYear() - now.getFullYear()) * 12 + (target.getMonth() - now.getMonth()),
                      );
                      setPicked(d.date);
                    }}
                    className="flex w-full items-start gap-2.5 px-4 py-1.5 text-left transition-colors hover:bg-gray-50"
                  >
                    <Star size={12} className="mt-1 shrink-0 fill-amber-400 text-amber-500" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-gray-900">{d.name}</span>
                      <span className="block truncate text-xs text-gray-500">
                        {MARKETING_KIND_LABEL[d.kind]} · {dayLabel(d.date, todayISO)}
                        {d.approximate ? " · confirm date" : ""}
                      </span>
                    </span>
                    <span className="shrink-0 pt-0.5 text-xs tabular-nums text-gray-400">in {n} days</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
