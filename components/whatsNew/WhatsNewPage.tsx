"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Calculator,
  CheckSquare,
  LayoutDashboard,
  Megaphone,
  Search,
  Sparkles,
  Store,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { FilterSelect } from "@/components/listPage";
import { useUser, type UserRole } from "@/components/UserContext";
import { getAllowedPaths } from "@/components/navConfig";
import { WHATS_NEW, WHATS_NEW_SEEN_EVENT, WHATS_NEW_SEEN_KEY, type WhatsNewEntry } from "@/lib/whatsNew";

/**
 * What's new: the portal's release notes as a page (it used to be a small
 * dialog off the top-bar ? menu). Everything in lib/whatsNew.ts that this
 * role can open, newest first, grouped by month and day, with a search, a
 * When filter (the last so many days, or between two dates) and an area filter, `PAGE_SIZE` to a page. Entries added since this browser last opened the page are
 * marked New; opening the page clears the dot on the ? icon.
 */

type Area = { key: string; label: string; icon: LucideIcon };

const AREAS: Area[] = [
  { key: "sage", label: "Sage", icon: Sparkles },
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "tasks", label: "Tasks & key dates", icon: CheckSquare },
  { key: "storefronts", label: "Storefronts", icon: Store },
  { key: "catalog", label: "Products & inventory", icon: Boxes },
  { key: "marketing", label: "Marketing & email", icon: Megaphone },
  { key: "reports", label: "Reports", icon: BarChart3 },
  { key: "accounting", label: "Accounting", icon: Calculator },
  { key: "team", label: "Team & settings", icon: Users },
  { key: "portal", label: "The portal", icon: Wrench },
];
const AREA_BY_KEY = new Map(AREAS.map((a) => [a.key, a]));

/** Which part of the portal an entry is about, from its title and link. */
function areaOf(e: WhatsNewEntry): Area {
  const href = e.href ?? "";
  const starts = (...p: string[]) => p.some((x) => href === x || href.startsWith(x + "/") || href.startsWith(x + "?"));
  let key = "portal";
  if (/\bsage\b/i.test(e.title) || starts("/sage-usage")) key = "sage";
  else if (starts("/dashboard")) key = "dashboard";
  else if (starts("/task-list", "/key-dates")) key = "tasks";
  else if (starts("/storefronts", "/customer-service")) key = "storefronts";
  else if (starts("/products", "/inventory")) key = "catalog";
  else if (starts("/marketing", "/templates", "/email", "/automations")) key = "marketing";
  else if (starts("/reports", "/sales")) key = "reports";
  else if (starts("/accounting")) key = "accounting";
  else if (starts("/sales-team", "/settings")) key = "team";
  return AREA_BY_KEY.get(key)!;
}

/** The When filter: the last so many days (today counts as one), or two dates. */
const WHEN = [
  { key: "all", label: "Any time" },
  { key: "1", label: "Today" },
  { key: "7", label: "Last 7 days" },
  { key: "30", label: "Last 30 days" },
  { key: "90", label: "Last 90 days" },
  { key: "custom", label: "Between two dates…" },
];
const ymdOf = (d: Date) => d.toLocaleDateString("en-CA");
const daysBack = (today: string, n: number) => {
  const d = new Date(`${today}T12:00:00`);
  d.setDate(d.getDate() - (n - 1));
  return ymdOf(d);
};

/** Updates to a page. */
const PAGE_SIZE = 15;

const at = (ymd: string) => new Date(`${ymd}T12:00:00`);
const monthLabel = (ym: string) => at(`${ym}-01`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const dayLabel = (ymd: string) => at(ymd).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
const shortDay = (ymd: string) => at(ymd).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function readSeen(): string | null {
  try {
    return localStorage.getItem(WHATS_NEW_SEEN_KEY);
  } catch {
    return null;
  }
}

export default function WhatsNewPage() {
  const { profile } = useUser();
  return <WhatsNewView role={profile?.access ?? null} />;
}

/** The page for a given role (split out so it can be shown without a sign-in when checking the design). */
export function WhatsNewView({ role }: { role: UserRole | null }) {
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("all");
  const [when, setWhen] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [today] = useState(() => ymdOf(new Date()));
  // The page is remembered against the search + area it belongs to, so changing either starts again at page 1.
  const [pg, setPg] = useState<{ of: string; n: number }>({ of: "", n: 0 });
  // Ids that were added since this browser last opened What's new.
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const marked = useRef(false);

  // Only entries this role can follow; entries without a link are for everyone.
  const entries = useMemo<(WhatsNewEntry & { area: Area })[]>(() => {
    const allowed = new Set(getAllowedPaths(role));
    return WHATS_NEW.filter((e) => !e.href || allowed.has(e.href.split("?")[0])).map((e) => ({ ...e, area: areaOf(e) }));
  }, [role]);

  // Work out what's new to this person, then mark it all as seen (once: the
  // second pass of a dev double-render would otherwise find nothing new).
  useEffect(() => {
    if (marked.current || !entries.length) return;
    marked.current = true;
    const seen = readSeen();
    const upTo = seen ? entries.findIndex((e) => e.id === seen) : -1;
    // Never opened it (or the marker is too old to find): the newest day counts as new.
    const news = upTo >= 0 ? entries.slice(0, upTo) : entries.filter((e) => e.date === entries[0].date);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFresh(new Set(news.map((e) => e.id)));
    try {
      localStorage.setItem(WHATS_NEW_SEEN_KEY, entries[0].id);
    } catch {
      /* storage unavailable: the dot just comes back next visit */
    }
    window.dispatchEvent(new Event(WHATS_NEW_SEEN_EVENT));
  }, [entries]);

  // The dates the When filter keeps, as yyyy-mm-dd ("" = open on that side).
  const [since, until] = when === "all" ? ["", ""] : when === "custom" ? (from && to && from > to ? [to, from] : [from, to]) : [daysBack(today, Number(when)), ""];
  const inDates = (e: WhatsNewEntry) => (!since || e.date >= since) && (!until || e.date <= until);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter(
      (e) =>
        (area === "all" || e.area.key === area) &&
        (!since || e.date >= since) &&
        (!until || e.date <= until) &&
        (!q || `${e.title} ${e.body} ${e.area.label}`.toLowerCase().includes(q)),
    );
  }, [entries, query, area, since, until]);

  const pageOf = `${area}|${since}|${until}|${query.trim().toLowerCase()}`;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = pg.of === pageOf ? Math.min(pg.n, pageCount - 1) : 0;
  const onPage = useMemo(() => filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE), [filtered, page]);

  // Every month that matches, with the page its first update is on (the Jump to list).
  const allMonths = useMemo(() => {
    const out: { ym: string; count: number; page: number }[] = [];
    filtered.forEach((e, i) => {
      const ym = e.date.slice(0, 7);
      const m = out[out.length - 1];
      if (m && m.ym === ym) m.count++;
      else out.push({ ym, count: 1, page: Math.floor(i / PAGE_SIZE) });
    });
    return out;
  }, [filtered]);
  const monthTotal = useMemo(() => new Map(allMonths.map((m) => [m.ym, m.count])), [allMonths]);

  // month -> day -> entries on this page, keeping newest-first order.
  const months = useMemo(() => {
    const out: { ym: string; count: number; days: { ymd: string; items: typeof filtered }[] }[] = [];
    for (const e of onPage) {
      const ym = e.date.slice(0, 7);
      let m = out[out.length - 1];
      if (!m || m.ym !== ym) out.push((m = { ym, count: 0, days: [] }));
      let d = m.days[m.days.length - 1];
      if (!d || d.ymd !== e.date) m.days.push((d = { ymd: e.date, items: [] }));
      d.items.push(e);
      m.count++;
    }
    return out;
  }, [onPage]);

  const areaCounts = useMemo(() => {
    const c = new Map<string, number>();
    // Counts follow the When filter, so they say what a click would show.
    const dated = entries.filter((e) => (!since || e.date >= since) && (!until || e.date <= until));
    for (const e of entries) c.set(e.area.key, 0);
    for (const e of dated) c.set(e.area.key, (c.get(e.area.key) ?? 0) + 1);
    return AREAS.filter((a) => c.has(a.key)).map((a) => ({ ...a, count: c.get(a.key)! }));
  }, [entries, since, until]);
  const datedTotal = entries.filter(inDates).length;

  const total = entries.length;
  const first = entries[entries.length - 1]?.date;
  const thisMonth = entries.filter((e) => e.date.slice(0, 7) === entries[0]?.date.slice(0, 7)).length;
  const latest = entries.slice(0, 3);

  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  /** Go to a page, then scroll to an update on it (or the top of the list). */
  const goTo = (n: number, then = "whats-new-list") => {
    setPg({ of: pageOf, n });
    setTimeout(() => jump(then), 0);
  };
  const pick = (key: string) => {
    setArea(key);
    jump("whats-new-list");
  };

  return (
    <div className="min-h-full bg-surface">
      <PageMeta title="What's new" description="Every improvement to the portal, newest first." />

      {/* Masthead */}
      <header className="relative overflow-hidden bg-brand-950 text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(60% 90% at 88% 0%, rgb(235 183 0 / 0.16), transparent 60%), radial-gradient(70% 120% at 0% 100%, rgb(46 102 144 / 0.45), transparent 65%)",
          }}
        />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-5 py-12 md:grid-cols-[1.25fr_1fr] md:px-10 md:py-16">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.22em] text-accent-400">Release notes</div>
            <h1 className="mt-4 text-4xl font-semibold leading-[1.05] tracking-tight md:text-6xl">
              What&apos;s new
              <span className="block text-white/55">in the FMG portal</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-white/75">
              Every improvement, in plain words, newest first. If something here changes how you work, the link under it
              takes you straight there.
            </p>
            {total > 0 && (
              <dl className="mt-9 flex flex-wrap gap-x-10 gap-y-5">
                {[
                  { n: total, label: first ? `updates since ${shortDay(first)}` : "updates" },
                  { n: thisMonth, label: `in ${monthLabel(entries[0].date.slice(0, 7)).split(" ")[0]}` },
                  { n: areaCounts.length, label: "parts of the portal" },
                ].map((s) => (
                  <div key={s.label}>
                    <dt className="sr-only">{s.label}</dt>
                    <dd className="text-4xl font-semibold tabular-nums tracking-tight md:text-5xl">{s.n}</dd>
                    <div className="mt-1 text-sm text-white/60">{s.label}</div>
                  </div>
                ))}
              </dl>
            )}
          </div>

          {latest.length > 0 && (
            <div className="self-end rounded-2xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-sm">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-white/60">
                <span className="h-1.5 w-1.5 rounded-full bg-accent-400" /> Latest
              </div>
              <ol className="mt-3 divide-y divide-white/10">
                {latest.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setArea("all");
                        setQuery("");
                        setWhen("all");
                        setPg({ of: "all|||", n: 0 });
                        setTimeout(() => jump(`wn-${e.id}`), 0);
                      }}
                      className="group flex w-full items-start gap-3 py-3 text-left"
                    >
                      <span className="w-12 shrink-0 pt-0.5 text-xs font-medium text-white/50">{shortDay(e.date)}</span>
                      <span className="flex-1 text-[15px] font-medium leading-snug text-white group-hover:text-accent-300">{e.title}</span>
                      <ArrowRight size={14} className="mt-1 shrink-0 text-white/30 transition group-hover:translate-x-0.5 group-hover:text-accent-300" />
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </header>

      <div id="whats-new-list" className="mx-auto grid max-w-6xl scroll-mt-4 gap-8 px-5 py-8 md:grid-cols-[220px_1fr] md:gap-12 md:px-10 md:py-12">
        {/* Rail */}
        <aside className="md:sticky md:top-6 md:self-start">
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search updates…"
              aria-label="Search updates"
              className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
          </div>

          <div className="mt-3 space-y-2">
            <FilterSelect
              aria-label="When"
              value={when}
              on={when !== "all"}
              onChange={(e) => setWhen(e.target.value)}
              wrapClassName="!flex w-full"
              className="w-full rounded-lg border border-line bg-surface py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand-200"
            >
              {WHEN.map((w) => (
                <option key={w.key} value={w.key}>
                  {w.label}
                </option>
              ))}
            </FilterSelect>
            {when === "custom" && (
              <div className="check-pop grid grid-cols-2 gap-2">
                {[
                  { label: "From", value: from, set: setFrom },
                  { label: "To", value: to, set: setTo },
                ].map((d) => (
                  <label key={d.label} className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-subtle">
                    {d.label}
                    <input
                      type="date"
                      value={d.value}
                      max={today}
                      onChange={(e) => d.set(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm font-normal normal-case tracking-normal text-ink focus:outline-none focus:ring-2 focus:ring-brand-200"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          <nav aria-label="Filter by area" className="mt-5 flex gap-1.5 overflow-x-auto pb-1 md:block md:space-y-0.5 md:overflow-visible md:pb-0">
            {[{ key: "all", label: "Everything", icon: null as LucideIcon | null, count: datedTotal }, ...areaCounts].map((a) => {
              const Icon = a.icon;
              const on = area === a.key;
              return (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => pick(a.key)}
                  aria-pressed={on}
                  className={clsx(
                    "flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-sm transition md:w-full",
                    on ? "bg-brand-900 font-medium text-white" : "text-ink-secondary hover:bg-surface-muted hover:text-ink",
                  )}
                >
                  {Icon && <Icon size={14} className={on ? "text-accent-400" : "text-ink-subtle"} />}
                  <span className="flex-1 text-left">{a.label}</span>
                  <span className={clsx("text-xs tabular-nums", on ? "text-white/60" : "text-ink-subtle")}>{a.count}</span>
                </button>
              );
            })}
          </nav>

          {allMonths.length > 1 && (
            <div className="mt-6 hidden border-t border-line pt-5 md:block">
              <div className="px-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-subtle">Jump to</div>
              <div className="mt-2 space-y-0.5">
                {allMonths.map((m) => (
                  <button
                    key={m.ym}
                    type="button"
                    onClick={() => goTo(m.page, `wn-m-${m.ym}`)}
                    className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-sm text-ink-secondary transition hover:bg-surface-muted hover:text-ink"
                  >
                    <span className="flex-1 text-left">{monthLabel(m.ym)}</span>
                    <span className="text-xs tabular-nums text-ink-subtle">{m.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Timeline */}
        <main className="min-w-0">
          {filtered.length === 0 && (
            <div className="rounded-2xl border border-dashed border-line-strong px-6 py-14 text-center">
              <p className="text-base font-medium text-ink">No updates match that</p>
              <p className="mt-1 text-sm text-ink-muted">
                {when !== "all" && !query.trim() && area === "all" ? "Nothing was added in those dates. Pick a longer stretch or Any time." : "Clear the search, pick Any time or choose Everything to see the full list."}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setWhen("all");
                  setArea("all");
                }}
                className="mt-4 rounded-lg bg-brand-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-800"
              >
                Show everything
              </button>
            </div>
          )}

          {months.map((m) => (
            <section key={m.ym} id={`wn-m-${m.ym}`} className="scroll-mt-6 pb-10 last:pb-0">
              <div className="flex items-baseline gap-3 border-b border-line-strong pb-3">
                <h2 className="text-2xl font-semibold tracking-tight text-ink md:text-3xl">{monthLabel(m.ym)}</h2>
                <span className="text-sm text-ink-muted">
                  {(monthTotal.get(m.ym) ?? m.count)} update{(monthTotal.get(m.ym) ?? m.count) === 1 ? "" : "s"}
                  {m.count < (monthTotal.get(m.ym) ?? m.count) ? `, ${m.count} on this page` : ""}
                </span>
              </div>

              {m.days.map((d) => (
                <div key={d.ymd} className="grid gap-x-8 gap-y-2 pt-7 lg:grid-cols-[150px_1fr]">
                  <div className="lg:sticky lg:top-6 lg:self-start">
                    <div className="text-sm font-semibold text-ink">{dayLabel(d.ymd).split(",")[0]}</div>
                    <div className="text-sm text-ink-muted">{shortDay(d.ymd)}</div>
                  </div>
                  <ol className="relative space-y-7 border-l border-line pl-6">
                    {d.items.map((e) => {
                      const Icon = e.area.icon;
                      const isNew = fresh.has(e.id);
                      return (
                        <li key={e.id} id={`wn-${e.id}`} className="relative scroll-mt-6">
                          <span
                            aria-hidden
                            className={clsx(
                              "absolute -left-[29px] top-[7px] h-[9px] w-[9px] rounded-full ring-4 ring-surface",
                              isNew ? "bg-accent-500" : "bg-line-strong",
                            )}
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => pick(e.area.key)}
                              title={`Show only ${e.area.label}`}
                              className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-sunken"
                            >
                              <Icon size={12} className="text-brand-500" /> {e.area.label}
                            </button>
                            {isNew && (
                              <span className="rounded-full bg-accent-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent-700">
                                New
                              </span>
                            )}
                          </div>
                          <h3 className="mt-2 text-xl font-semibold leading-snug tracking-tight text-ink">{e.title}</h3>
                          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-secondary">{e.body}</p>
                          {e.href && (
                            <Link
                              href={e.href}
                              className="group mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-800"
                            >
                              {e.linkLabel ?? "Take a look"}
                              <ArrowRight size={14} className="transition group-hover:translate-x-0.5" />
                            </Link>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ))}
            </section>
          ))}

          {pageCount > 1 && (
            <nav aria-label="Pages" className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
              <button
                type="button"
                onClick={() => goTo(page - 1)}
                disabled={page === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-secondary transition hover:bg-surface-muted hover:text-ink disabled:opacity-40"
              >
                <ArrowRight size={14} className="rotate-180" /> Newer
              </button>
              <div className="flex flex-wrap items-center gap-1">
                {Array.from({ length: pageCount }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => goTo(i)}
                    aria-current={i === page ? "page" : undefined}
                    aria-label={`Page ${i + 1}`}
                    className={clsx(
                      "h-8 min-w-8 rounded-lg px-2 text-sm tabular-nums transition",
                      i === page ? "bg-brand-900 font-medium text-white" : "text-ink-secondary hover:bg-surface-muted hover:text-ink",
                    )}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => goTo(page + 1)}
                disabled={page + 1 >= pageCount}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-secondary transition hover:bg-surface-muted hover:text-ink disabled:opacity-40"
              >
                Older <ArrowRight size={14} />
              </button>
            </nav>
          )}

          {filtered.length > 0 && (
            <p className={clsx("text-sm text-ink-muted", pageCount > 1 ? "mt-4" : "mt-10 border-t border-line pt-5")}>
              Showing {page * PAGE_SIZE + 1}–{page * PAGE_SIZE + onPage.length} of {filtered.length}
              {filtered.length !== total ? ` matching (${total} in all)` : " updates"}
              {first ? `, going back to ${at(first).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}` : ""}.
              Something missing or not working the way it says? Use Report a bug under the ? at the top of the page.
            </p>
          )}
        </main>
      </div>
    </div>
  );
}
