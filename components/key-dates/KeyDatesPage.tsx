"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, ChevronRight, CircleDot, FolderOpen, Loader2, Plus, RotateCcw, Search, Users } from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import { ListSkeleton } from "@/components/Skeletons";
import GlassMultiSelect from "@/components/ui/GlassMultiSelect";
import { KEY_DATE_SECTIONS, dayText, type KeyDateView, type OccurrenceState } from "@/lib/keyDates";
import { STATE_CHIP, fetchKeyDates, setKeyDateDone, stateText, type KeyDatesPayload } from "./api";

/**
 * Key Dates: the deadlines that can't be missed, in groups, each with when to
 * start, when it's due and who owns it. Dates come from rules, so they repeat
 * every year on their own (lib/keyDates). Laid out like the Task List: one row
 * of glass filters, one glass table, and each date opens on its own page
 * (/key-dates/[id]).
 */

const STATES: { value: OccurrenceState; label: string }[] = [
  { value: "overdue", label: "Late" },
  { value: "due_soon", label: "Due soon" },
  { value: "in_progress", label: "In progress" },
  { value: "upcoming", label: "Upcoming" },
  { value: "done", label: "Done" },
];
const NO_OWNER = "__none__";
const COLS = "grid grid-cols-[minmax(0,1fr)_92px_92px_112px_104px_150px_136px] items-center gap-3 px-5";

export default function KeyDatesPage() {
  const router = useRouter();
  const [data, setData] = useState<KeyDatesPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [groups, setGroups] = useState<string[]>([]);
  const [ownerFilter, setOwnerFilter] = useState<string[]>([]);
  const [stateFilter, setStateFilter] = useState<string[]>([]);

  useEffect(() => {
    fetchKeyDates()
      .then(setData)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn't load key dates."));
  }, []);

  async function mark(k: KeyDateView, year: number, done: boolean) {
    setBusy(k.id);
    setError(null);
    try {
      setData(await setKeyDateDone(k.id, year, done));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(null);
    }
  }

  const items = useMemo(() => data?.items ?? [], [data]);
  const today = data?.today ?? "";
  const stateOf = (k: KeyDateView): OccurrenceState => k.state ?? "done";

  const allSections = [...new Set([...KEY_DATE_SECTIONS, ...items.map((k) => k.section)])].filter((s) => items.some((k) => k.section === s));
  const owners = [...new Set(items.flatMap((k) => (k.owner ? [k.owner] : [])))].sort();
  const hasUnowned = items.some((k) => !k.owner);

  const q = search.trim().toLowerCase();
  const shown = items.filter(
    (k) =>
      (!groups.length || groups.includes(k.section)) &&
      (!ownerFilter.length || ownerFilter.includes(k.owner ?? NO_OWNER)) &&
      (!stateFilter.length || stateFilter.includes(stateOf(k))) &&
      (!q || [k.name, k.notes ?? "", k.owner ?? "", ...k.checklist].some((t) => t.toLowerCase().includes(q))),
  );
  const sections = allSections.filter((s) => shown.some((k) => k.section === s));
  const filtered = groups.length > 0 || ownerFilter.length > 0 || stateFilter.length > 0 || !!q;

  const open = items.filter((k) => k.current);
  const late = open.filter((k) => k.state === "overdue").length;
  const soon = open.filter((k) => k.kind === "deadline" && k.state === "due_soon").length;
  const unowned = open.filter((k) => k.kind === "deadline" && !k.owner).length;
  const unconfirmed = open.filter((k) => k.current!.tentative).length;

  return (
    <>
      <PageMeta title="Key Dates" description="Deadlines that can't be missed. Each repeats every year and puts a task on its owner's list when it's time to start." />
      <div className="space-y-3 px-4 py-4 md:px-8 md:py-5">
        {data && !data.ready ? (
          <div className="flex items-start gap-2 rounded-xl border border-warning/20 bg-warning-soft px-4 py-3 text-sm text-warning">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <span>
              One step to activate: run <code className="rounded bg-surface px-1.5 py-0.5 text-[12px]">npx supabase db push</code> from the fmg
              folder, then refresh. That adds your list.
            </span>
          </div>
        ) : null}
        {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

        {/* Filters and the one action, all the same glass and height */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[180px] max-w-[300px] flex-1">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search key dates…"
              className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
            />
          </div>
          <GlassMultiSelect
            icon={<FolderOpen size={15} className="icon-folder" />}
            label="Group"
            options={allSections.map((s) => ({ value: s, label: s, count: items.filter((k) => k.section === s).length }))}
            selected={groups}
            onChange={setGroups}
          />
          <GlassMultiSelect
            icon={<Users size={15} className="icon-people" />}
            label="Owner"
            options={[...owners.map((o) => ({ value: o, label: o })), ...(hasUnowned ? [{ value: NO_OWNER, label: "No owner" }] : [])]}
            selected={ownerFilter}
            onChange={setOwnerFilter}
          />
          <GlassMultiSelect
            icon={<CircleDot size={15} className="icon-dot" />}
            label="Status"
            options={STATES.map((s) => ({
              value: s.value,
              label: s.label,
              count: items.filter((k) => stateOf(k) === s.value).length,
              countClass: s.value === "overdue" && late > 0 ? "bg-red-100 text-red-700" : undefined,
            }))}
            selected={stateFilter}
            onChange={setStateFilter}
          />
          {filtered ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setGroups([]);
                setOwnerFilter([]);
                setStateFilter([]);
              }}
              className="text-xs font-medium text-ink-muted transition hover:text-ink"
            >
              Clear filters
            </button>
          ) : null}
          {data?.ready && data.canEdit ? (
            <Link href="/key-dates/new" className="glass-btn glass-btn-primary ml-auto">
              <Plus size={16} className="icon-turn" />
              New key date
            </Link>
          ) : null}
        </div>

        <div className="glass-card overflow-hidden">
          <div className="overflow-x-auto">
            <div className="min-w-[56rem]">
              <div className={clsx(COLS, "glass-table-head py-2.5 text-xs font-medium text-ink-muted")}>
                <span>What</span>
                <span>Start by</span>
                <span>Due</span>
                <span>The day</span>
                <span>Owner</span>
                <span>Status</span>
                <span />
              </div>

              {!data && !error ? <ListSkeleton rows={6} avatar={false} label="Loading key dates…" /> : null}

              {sections.map((s) => (
                <div key={s}>
                  <div className="glass-table-foot flex items-center gap-2 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-brand-800">
                    {s}
                    <span className="font-medium normal-case tracking-normal text-ink-muted">{shown.filter((k) => k.section === s).length}</span>
                  </div>
                  <div className="glass-rows border-t border-brand-900/5">
                    {shown
                      .filter((k) => k.section === s)
                      .sort((a, b) => (a.current?.due ?? "9999").localeCompare(b.current?.due ?? "9999") || a.sort - b.sort)
                      .map((k) => {
                        const o = k.current;
                        const deadline = k.kind === "deadline";
                        const href = `/key-dates/${k.id}`;
                        return (
                          <div
                            key={k.id}
                            onClick={() => router.push(href)}
                            className={clsx(COLS, "group cursor-pointer py-3 text-sm transition hover:bg-white/55")}
                          >
                            <div className="min-w-0">
                              <Link href={href} onClick={(e) => e.stopPropagation()} className="font-medium text-ink group-hover:text-brand-800">
                                {k.name}
                              </Link>
                              {k.notes ? <p className="mt-0.5 truncate text-xs text-ink-muted">{k.notes}</p> : null}
                              {k.checklist.length ? <p className="mt-0.5 truncate text-xs text-ink-muted">{k.checklist.join(", ")}</p> : null}
                            </div>
                            <span className="tabular-nums text-ink">{o && deadline && o.start < o.due ? dayText(o.start) : "–"}</span>
                            <span className="font-medium tabular-nums text-ink">{o && deadline ? dayText(o.due) : "–"}</span>
                            <span className="tabular-nums text-ink">
                              {o ? dayText(o.day) : "–"}
                              {o?.tentative ? <span className="block text-xs text-warning">Confirm date</span> : null}
                            </span>
                            <span className="truncate">
                              {k.owner ? (
                                <span className="text-ink">{k.owner}</span>
                              ) : (
                                <span className={deadline ? "text-warning" : "text-ink-subtle"}>{deadline ? "No owner" : "–"}</span>
                              )}
                            </span>
                            <span>
                              <span className={clsx("inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", STATE_CHIP[stateOf(k)])}>
                                {stateText(k, today)}
                              </span>
                            </span>
                            <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                              {deadline && o && o.start <= today ? (
                                <button
                                  type="button"
                                  disabled={busy === k.id}
                                  onClick={() => void mark(k, o.year, true)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-brand-900/10 bg-white/75 px-2.5 py-1 text-xs font-medium text-ink transition hover:bg-white disabled:opacity-50"
                                >
                                  {busy === k.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Done
                                </button>
                              ) : null}
                              {k.lastDone && (!o || o.start > today) ? (
                                <button
                                  type="button"
                                  disabled={busy === k.id}
                                  onClick={() => void mark(k, k.lastDone!.year, false)}
                                  title={k.lastDone.doneBy ? `Marked done by ${k.lastDone.doneBy}` : undefined}
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-xs text-ink-muted transition hover:bg-white/70 hover:text-ink disabled:opacity-50"
                                >
                                  <RotateCcw size={12} /> Undo {k.lastDone.year}
                                </button>
                              ) : null}
                              <ChevronRight size={15} className="shrink-0 text-ink-subtle transition group-hover:translate-x-0.5 group-hover:text-brand-700" />
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              ))}

              {data?.ready && shown.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-ink-muted">{items.length ? "No key dates match these filters." : "No key dates yet."}</p>
              ) : null}
            </div>
          </div>

          {data?.ready && items.length > 0 ? (
            <div className="glass-table-foot flex flex-wrap items-center gap-x-5 gap-y-1 px-5 py-2.5 text-xs text-ink-muted">
              <span className="tabular-nums">
                Showing {shown.length} of {items.length}
              </span>
              <span className={clsx("ml-auto", late && "font-medium text-red-700")}>{late} late</span>
              <span className={soon ? "font-medium text-warning" : undefined}>{soon} due in the next two weeks</span>
              {unowned ? <span>{unowned} with no owner</span> : null}
              {unconfirmed ? <span>{unconfirmed} with a date to confirm</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
