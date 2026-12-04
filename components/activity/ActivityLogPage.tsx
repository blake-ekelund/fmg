"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { AREAS, areaOf, changeSummary, changedFields, fieldName, headline, showValue, thingOf, type ActivityRow } from "@/lib/activityLabels";

/**
 * Activity Log (owner / admin): what each person added, edited or deleted in
 * FMG over the last 30 days, newest first. Click a row for every field that
 * changed, with its old and new value.
 *
 * Reads /api/activity. The database records the changes itself (migration
 * 20261204110000_activity_log.sql); this page only shows them. It cannot put
 * anything back.
 */

type Reply = { ready?: boolean; rows?: ActivityRow[]; people?: { id: string; name: string }[]; more?: boolean; error?: string };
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

/** Every field of one change: what it was, what it became. */
function Detail({ row, onRecord }: { row: ActivityRow; onRecord: () => void }) {
  const fields = changedFields(row);
  return (
    <div className="space-y-3 bg-gray-50/70 px-4 py-3">
      {fields.length === 0 ? (
        <p className="text-sm text-gray-500">No field values were kept for this change.</p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
          <table className="w-full table-fixed text-sm">
            <thead className="bg-gray-50 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500">
              <tr>
                <th className="w-[22%] px-3 py-1.5">Field</th>
                {row.action !== "insert" && <th className="px-3 py-1.5">{row.action === "delete" ? "Was" : "Before"}</th>}
                {row.action !== "delete" && <th className="px-3 py-1.5">{row.action === "insert" ? "Value" : "After"}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {fields.map(([key, was, now]) => (
                <tr key={key} className="align-top">
                  <td className="px-3 py-1.5 font-medium text-gray-700">{fieldName(key)}</td>
                  {row.action !== "insert" && (
                    <td className="px-3 py-1.5 text-gray-600">
                      <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words">{showValue(key, was)}</div>
                    </td>
                  )}
                  {row.action !== "delete" && (
                    <td className="px-3 py-1.5 text-gray-900">
                      <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words">{showValue(key, now)}</div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
        <span>{new Date(row.at).toLocaleString("en-US", { dateStyle: "full", timeStyle: "medium" })}</span>
        <span>{row.via === "browser" ? "Saved from the page" : "Saved through FMG's server"}</span>
        {row.record_id && (
          <button type="button" onClick={onRecord} className="font-medium text-gray-700 underline hover:text-gray-900">
            Everything that happened to this {thingOf(row.table_name)}
          </button>
        )}
      </div>
    </div>
  );
}

export default function ActivityLogPage() {
  const [days, setDays] = useState(7);
  const [person, setPerson] = useState("");
  const [area, setArea] = useState("");
  const [record, setRecord] = useState<RecordFilter | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [more, setMore] = useState(false);
  const [ready, setReady] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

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
        setReady(j.ready !== false);
        setError(null);
      } catch (e) {
        if (!live) return;
        setRows([]);
        setMore(false);
        setError(e instanceof Error ? e.message : "The activity log couldn't load. Refresh the page to try again.");
      } finally {
        if (live) setLoadedKey(key);
      }
    })();
    return () => {
      live = false;
    };
  }, [key]);

  async function loadMore() {
    const last = rows[rows.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const j = await read(`${key}&before=${last.id}`);
      setRows((cur) => [...cur, ...(j.rows ?? [])]);
      setMore(j.more === true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The older changes couldn't load. Try again.");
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

  const select =
    "shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-300";

  return (
    <div className="space-y-3 px-4 py-4 md:px-8 md:py-5">
      <PageMeta title="Activity Log" description="What each person added, edited or deleted in FMG over the last 30 days." />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] max-w-[460px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the changes shown…"
            aria-label="Search the activity log"
            className="w-full rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-3 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-300"
          />
        </div>
        <select value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Who" className={select}>
          <option value="">Everyone</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Part of FMG" disabled={!!record} className={clsx(select, record && "opacity-50")}>
          <option value="">All of FMG</option>
          {AREAS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period" className={select}>
          {PERIODS.map((p) => (
            <option key={p.days} value={p.days}>
              {p.label}
            </option>
          ))}
        </select>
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
          <tbody className="divide-y divide-gray-100">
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
              shown.map((r) => {
                const isOpen = open === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr
                      onClick={() => setOpen(isOpen ? null : r.id)}
                      className={clsx("cursor-pointer align-top hover:bg-gray-50", isOpen && "bg-gray-50")}
                    >
                      <td className="px-2 py-2 text-gray-400">
                        <button type="button" aria-label={isOpen ? "Hide the details" : "Show the details"} aria-expanded={isOpen}>
                          {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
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
                          <Detail
                            row={r}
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

      {!loading && more && (
        <button
          type="button"
          onClick={() => void loadMore()}
          disabled={loadingMore}
          className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {loadingMore ? "Loading…" : "Show older changes"}
        </button>
      )}

      <p className="text-xs text-gray-500">
        Changes made by a signed-in team member or rep are kept for 30 days. Automatic syncs, scheduled jobs, emails sent and what shoppers do on
        the stores are not recorded here. This page shows changes; it can&apos;t put them back.
      </p>
    </div>
  );
}
