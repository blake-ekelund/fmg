"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { CalendarClock, ChevronLeft, ChevronRight, LayoutGrid, Loader2, Search, UserRound, X } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { supabaseBrowser } from "@/lib/supabase/browser";
import ActivityDetail from "@/components/activity/ActivityDetail";
import { groupActivity, groupBreakdown, groupHeadline, groupNames, groupTook } from "@/lib/activityGroups";
import { AREAS, areaOf, changeSummary, changedFields, fieldName, headline, thingOf, type ActivityRow } from "@/lib/activityLabels";

/**
 * Activity Log (owner / admin): what each person added, edited or deleted in
 * FMG over the last 30 days, newest first, 50 lines to a page. Click a row for
 * every field that changed, with its old and new value.
 *
 * Changes made in one go (40 discount codes, an automation with its steps and
 * emails) are one line that opens to list them: lib/activityGroups.ts.
 *
 * The API hands rows over in batches of 500. Because a batch of changes is one
 * line, the page keeps fetching until it has enough lines to fill the page
 * being shown (and to know whether there is a next one).
 *
 * Reads /api/activity. The database records the changes itself (migration
 * 20261204110000_activity_log.sql); this page only shows them. It cannot put
 * anything back.
 */

type Reply = { ready?: boolean; rows?: ActivityRow[]; people?: { id: string; name: string }[]; more?: boolean; total?: number | null; error?: string };
const PAGE_SIZE = 50;
/** How many changes an opened batch lists. */
const GROUP_LIST = 100;
/** The page stops fetching on its own past this many changes; Next fetches more. */
const AUTO_FILL_MAX = 6000;

type RecordFilter = { table: string; id: string; label: string };

const PERIODS = [
  { days: 1, label: "Last 24 hours" },
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
];

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function read(query: string): Promise<Reply> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(`/api/activity?${query}`, { cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const json = (await res.json().catch(() => null)) as Reply | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "The activity log couldn't load. Refresh the page to try again.");
  return json;
}

const ACTION_STYLE: Record<ActivityRow["action"], string> = {
  insert: "bg-emerald-50 text-emerald-700",
  update: "bg-gray-100 text-gray-700",
  delete: "bg-red-50 text-red-700",
};

export default function ActivityLogPage() {
  const [days, setDays] = useState(7);
  const [person, setPerson] = useState("");
  const [area, setArea] = useState("");
  const [record, setRecord] = useState<RecordFilter | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  // The opened line of several changes made in one go (its rows open with `open`).
  const [openGroup, setOpenGroup] = useState<string | null>(null);

  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [more, setMore] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  // The page is remembered against the filters + search it belongs to, so
  // changing either starts again at page 1.
  const [pg, setPg] = useState<{ of: string; n: number }>({ of: "", n: 0 });
  const [ready, setReady] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Set when a fetch of older changes fails, so the page doesn't keep retrying on its own.
  const [stalled, setStalled] = useState(false);

  // One line per name in the Who list: someone with two logins (a staff login
  // and a rep login for testing, say) is one person here.
  const who = useMemo(() => {
    const by = new Map<string, string[]>();
    for (const p of people) by.set(p.name, [...(by.get(p.name) ?? []), p.id]);
    return [...by.entries()].map(([name, ids]) => ({ name, value: ids.join(",") })).sort((a, b) => a.name.localeCompare(b.name));
  }, [people]);

  const key = useMemo(() => {
    const p = new URLSearchParams({ days: String(days) });
    if (person) p.set("person", person);
    if (record) {
      p.set("table", record.table);
      p.set("record", record.id);
    } else if (area) p.set("area", area);
    return p.toString();
  }, [days, person, area, record]);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const j = await read(key);
        if (!live) return;
        setRows(j.rows ?? []);
        setPeople((cur) => (j.people?.length ? j.people : cur));
        setMore(j.more === true);
        setTotal(typeof j.total === "number" ? j.total : null);
        setReady(j.ready !== false);
        setError(null);
        setStalled(false);
      } catch (e) {
        if (!live) return;
        setRows([]);
        setMore(false);
        setTotal(null);
        setError(e instanceof Error ? e.message : "The activity log couldn't load. Refresh the page to try again.");
      } finally {
        if (live) setLoadedKey(key);
      }
    })();
    return () => {
      live = false;
    };
  }, [key]);

  /** Fetch the next batch of older rows. True when it arrived. */
  async function loadMore(): Promise<boolean> {
    const last = rows[rows.length - 1];
    if (!last) return false;
    setLoadingMore(true);
    try {
      const j = await read(`${key}&before=${last.id}`);
      // Skip a reply for filters that have since changed, or one already added.
      setRows((cur) => (cur[cur.length - 1]?.id === last.id ? [...cur, ...(j.rows ?? [])] : cur));
      setMore(j.more === true);
      setStalled(false);
      return true;
    } catch (e) {
      setStalled(true);
      setError(e instanceof Error ? e.message : "The older changes couldn't load. Try again.");
      return false;
    } finally {
      setLoadingMore(false);
    }
  }

  const loading = loadedKey !== key;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.label, r.actor_name, headline(r), areaOf(r.table_name), r.record_id, changeSummary(r), ...changedFields(r).map(([k]) => fieldName(k))].some((v) =>
        (v ?? "").toLowerCase().includes(q),
      ),
    );
  }, [rows, query]);

  const searching = query.trim() !== "";
  const pageOf = `${key}|${query.trim().toLowerCase()}`;
  // Changes made in one go are one line, so a page is 50 lines, not 50 changes.
  const entries = useMemo(() => groupActivity(shown), [shown]);
  const lastPage = Math.max(0, Math.ceil(entries.length / PAGE_SIZE) - 1);
  const page = pg.of === pageOf ? Math.min(pg.n, lastPage) : 0;
  const visible = entries.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  // With no search the database's own count is the total; a search only looks
  // through the rows loaded so far.
  const totalShown = searching ? shown.length : Math.max(total ?? 0, rows.length);
  const pageCount = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const hasNext = page < lastPage || more;

  // Keep fetching older changes until this page is full and we know whether
  // there is a next one: 500 changes can be a handful of lines.
  const needMore = !loading && more && !loadingMore && !stalled && rows.length < AUTO_FILL_MAX && entries.length < (page + 1) * PAGE_SIZE + 1;
  useEffect(() => {
    if (!needMore) return;
    const t = setTimeout(() => void loadMore(), 0);
    return () => clearTimeout(t);
    // loadMore reads the latest rows; needMore changes whenever a batch lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needMore, rows.length]);
  const busy = loading || loadingMore || needMore;
  const filtersOn = !!person || !!area || !!record || searching || days !== 7;

  function goTo(n: number) {
    setOpen(null);
    setOpenGroup(null);
    setPg({ of: pageOf, n });
  }
  async function next() {
    if (page < lastPage) return goTo(page + 1);
    // Past the last loaded row: bring in the next batch first.
    if (more && (await loadMore())) goTo(page + 1);
  }
  function clearAll() {
    setQuery("");
    setPerson("");
    setArea("");
    setRecord(null);
    setDays(7);
  }

  const select =
    "appearance-none rounded-lg border bg-white py-1.5 pl-8 pr-7 text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-gray-300";
  const selectLook = (on: boolean, tint: string) => clsx(select, on ? tint : "border-gray-200 text-gray-700");

  return (
    <div className="space-y-3 px-4 py-4 md:px-8 md:py-5">
      <PageMeta title="Activity Log" description="What each person added, edited or deleted in FMG over the last 30 days." />

      <div className="flex flex-wrap items-center gap-2">
        <div className="act-search relative min-w-[240px] max-w-[460px] flex-1">
          {busy ? (
            <Loader2 size={14} className="pointer-events-none absolute left-2.5 top-1/2 -mt-[7px] animate-spin text-sky-600" />
          ) : (
            <Search size={14} className={clsx("act-glass pointer-events-none absolute left-2.5 top-1/2 -mt-[7px]", searching ? "text-sky-600" : "text-gray-400")} />
          )}
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the changes shown…"
            aria-label="Search the activity log"
            className={clsx(
              "w-full rounded-lg border bg-white py-1.5 pl-8 pr-8 text-sm transition-colors placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-sky-200",
              searching ? "border-sky-300" : "border-gray-200",
            )}
          />
          {searching && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear the search"
              className="check-pop absolute right-1.5 top-1/2 -mt-3 rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <label className="act-filter" data-on={!!person}>
          <UserRound size={14} className={person ? "text-violet-600" : "text-gray-400"} />
          <select value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Who" className={selectLook(!!person, "border-violet-300 bg-violet-50 text-violet-900")}>
            <option value="">Everyone</option>
            {who.map((p) => (
              <option key={p.value} value={p.value}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className={clsx("act-filter", record && "opacity-50")} data-on={!!area && !record}>
          <LayoutGrid size={14} className={area && !record ? "text-emerald-600" : "text-gray-400"} />
          <select
            value={area}
            onChange={(e) => setArea(e.target.value)}
            aria-label="Part of FMG"
            disabled={!!record}
            className={selectLook(!!area && !record, "border-emerald-300 bg-emerald-50 text-emerald-900")}
          >
            <option value="">All of FMG</option>
            {AREAS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label className="act-filter" data-on={days !== 7}>
          <CalendarClock size={14} className={days !== 7 ? "text-amber-600" : "text-gray-400"} />
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period" className={selectLook(days !== 7, "border-amber-300 bg-amber-50 text-amber-900")}>
            {PERIODS.map((p) => (
              <option key={p.days} value={p.days}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {filtersOn && (
          <button
            type="button"
            onClick={clearAll}
            className="check-pop inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900"
          >
            <X size={14} /> Clear
          </button>
        )}
      </div>

      {record && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          <span>
            Showing only the {thingOf(record.table)} <span className="font-medium text-gray-900">{record.label}</span>.
          </span>
          <button type="button" onClick={() => setRecord(null)} className="inline-flex items-center gap-1 font-medium underline hover:text-gray-900">
            <X size={13} /> Show everything
          </button>
        </div>
      )}

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {!ready && !error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The activity log isn&apos;t set up in the database yet, so nothing is being recorded. Ask Blake to apply the activity log
          migration, then come back.
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            <tr>
              <th className="w-8 px-2 py-2" />
              <th className="whitespace-nowrap px-3 py-2">When</th>
              <th className="px-3 py-2">Who</th>
              <th className="px-3 py-2">What</th>
              <th className="px-3 py-2">Change</th>
            </tr>
          </thead>
          <tbody key={`${pageOf}|${page}`} className="act-rows divide-y divide-gray-100">
            {loading &&
              [0, 1, 2, 3, 4].map((i) => (
                <tr key={i}>
                  <td colSpan={5} className="px-3 py-2.5">
                    <div className="h-4 animate-pulse rounded bg-gray-100" />
                  </td>
                </tr>
              ))}
            {!loading && shown.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-sm text-gray-500">
                  {rows.length ? "Nothing shown matches that search." : ready ? "No changes recorded for this period and filter." : "Nothing recorded yet."}
                </td>
              </tr>
            )}
            {!loading &&
              visible.map((entry) => {
                if (entry.kind === "group") {
                  const g = entry;
                  const groupOpen = openGroup === g.key;
                  const newest = g.rows[0];
                  const areas = [...new Set(g.rows.map((x) => areaOf(x.table_name)))];
                  const took = groupTook(g);
                  // The batch may run on into changes that haven't been loaded yet.
                  const partial = more && g.rows[g.rows.length - 1].id === rows[rows.length - 1]?.id;
                  const listed = g.rows.slice(0, GROUP_LIST);
                  return (
                    <Fragment key={g.key}>
                      <tr
                        onClick={() => {
                          setOpen(null);
                          setOpenGroup(groupOpen ? null : g.key);
                        }}
                        className={clsx("cursor-pointer align-top hover:bg-gray-50", groupOpen && "bg-gray-50")}
                      >
                        <td className="px-2 py-2 text-gray-400">
                          <button type="button" aria-label={groupOpen ? "Hide these changes" : "Show each change"} aria-expanded={groupOpen}>
                            <ChevronRight size={15} className={clsx("transition-transform duration-200", groupOpen && "rotate-90")} />
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-gray-600">{when(newest.at)}</td>
                        <td className="whitespace-nowrap px-3 py-2 font-medium text-gray-900">{newest.actor_name || "Unknown"}</td>
                        <td className="px-3 py-2">
                          <span className={clsx("mr-2 rounded-md px-1.5 py-0.5 text-xs font-medium", ACTION_STYLE[g.action])}>{groupHeadline(g)}</span>
                          <span className="text-gray-900">{groupNames(g)}</span>
                          <span className="ml-2 text-xs text-gray-400">{areas.join(", ")}</span>
                        </td>
                        <td className="max-w-[420px] truncate px-3 py-2 text-gray-600">
                          {groupBreakdown(g) || `${g.rows.length.toLocaleString()} changes`}
                          {partial ? " so far; Next loads the rest" : took ? `, ${took}` : ", all at once"}
                        </td>
                      </tr>
                      {groupOpen &&
                        listed.map((r) => {
                          const isOpen = open === r.id;
                          return (
                            <Fragment key={r.id}>
                              <tr
                                onClick={() => setOpen(isOpen ? null : r.id)}
                                className={clsx("cursor-pointer bg-gray-50/60 align-top text-[13px] hover:bg-gray-100", isOpen && "bg-gray-100")}
                              >
                                <td />
                                <td className="whitespace-nowrap py-1.5 pl-6 pr-3 text-gray-500">
                                  <span className="inline-flex items-center gap-1">
                                    <ChevronRight size={13} className={clsx("transition-transform duration-200", isOpen && "rotate-90")} />
                                    {new Date(r.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" })}
                                  </span>
                                </td>
                                <td />
                                <td className="px-3 py-1.5">
                                  <span className="mr-2 text-gray-500">{headline(r)}</span>
                                  <span className="text-gray-900">{r.label || r.record_id || ""}</span>
                                </td>
                                <td className="max-w-[420px] truncate px-3 py-1.5 text-gray-600">{changeSummary(r)}</td>
                              </tr>
                              {isOpen && (
                                <tr>
                                  <td colSpan={5} className="p-0">
                                    <ActivityDetail
                                      row={r}
                                      people={people}
                                      onRecord={() => {
                                        setOpen(null);
                                        setOpenGroup(null);
                                        setRecord({ table: r.table_name, id: r.record_id ?? "", label: r.label || r.record_id || "" });
                                      }}
                                    />
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      {groupOpen && g.rows.length > listed.length && (
                        <tr className="bg-gray-50/60 text-[13px]">
                          <td />
                          <td colSpan={4} className="py-1.5 pl-6 pr-3 text-gray-500">
                            And {(g.rows.length - listed.length).toLocaleString()} more like these. Search for one by name to find it.
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                }
                const r = entry.row;
                const isOpen = open === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr
                      onClick={() => {
                        setOpenGroup(null);
                        setOpen(isOpen ? null : r.id);
                      }}
                      className={clsx("cursor-pointer align-top hover:bg-gray-50", isOpen && "bg-gray-50")}
                    >
                      <td className="px-2 py-2 text-gray-400">
                        <button type="button" aria-label={isOpen ? "Hide the details" : "Show the details"} aria-expanded={isOpen}>
                          <ChevronRight size={15} className={clsx("transition-transform duration-200", isOpen && "rotate-90")} />
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-gray-600">{when(r.at)}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-medium text-gray-900">{r.actor_name || "Unknown"}</td>
                      <td className="px-3 py-2">
                        <span className={clsx("mr-2 rounded-md px-1.5 py-0.5 text-xs font-medium", ACTION_STYLE[r.action])}>{headline(r)}</span>
                        <span className="text-gray-900">{r.label || r.record_id || ""}</span>
                        <span className="ml-2 text-xs text-gray-400">{areaOf(r.table_name)}</span>
                      </td>
                      <td className="max-w-[420px] truncate px-3 py-2 text-gray-600">{changeSummary(r)}</td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={5} className="p-0">
                          <ActivityDetail
                            row={r}
                            people={people}
                            onRecord={() => {
                              setOpen(null);
                              setRecord({ table: r.table_name, id: r.record_id ?? "", label: r.label || r.record_id || "" });
                            }}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
          </tbody>
        </table>
      </div>

      {!loading && shown.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
          <span>
            Showing {(page * PAGE_SIZE + 1).toLocaleString()}–{(page * PAGE_SIZE + visible.length).toLocaleString()} of{" "}
            {entries.length.toLocaleString()}
            {more ? "+" : ""}
            {entries.length === 1 && !more ? " line" : " lines"} ({totalShown.toLocaleString()} {totalShown === 1 ? "change" : "changes"}
            {searching ? (more ? " found so far" : " found") : ""}){busy ? ". Loading older changes…" : ""}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => goTo(page - 1)}
              disabled={page === 0 || loadingMore}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
            >
              <ChevronLeft size={14} /> Previous
            </button>
            <span className="tabular-nums text-gray-500">
              Page {page + 1}
              {more ? "" : ` of ${pageCount.toLocaleString()}`}
            </span>
            <button
              type="button"
              onClick={() => void next()}
              disabled={!hasNext || loadingMore}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
            >
              {loadingMore ? "Loading…" : "Next"} <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      <p className="text-xs text-gray-500">
        Changes made by a signed-in team member or rep are kept for 30 days. Automatic syncs, scheduled jobs, emails sent and what shoppers do on
        the stores are not recorded here. Changes one person made seconds apart (a batch of discount codes, an automation with its emails) are
        one line; click it to see each one. This page shows changes; it can&apos;t put them back.
      </p>
    </div>
  );
}
