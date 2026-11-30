"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, Loader2, Pencil, Plus, RotateCcw } from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import { KEY_DATE_SECTIONS, dayText, type KeyDateView } from "@/lib/keyDates";
import KeyDateEditor from "./KeyDateEditor";
import { STATE_CHIP, fetchKeyDates, setKeyDateDone, stateText, type KeyDatesPayload } from "./api";

/**
 * Key Dates: the deadlines that can't be missed, in groups, each with when to
 * start, when it's due and who owns it. Dates come from rules, so they repeat
 * every year on their own (lib/keyDates).
 */
export default function KeyDatesPage() {
  const [data, setData] = useState<KeyDatesPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** The one open in the editor; "new" for a blank one. */
  const [editing, setEditing] = useState<KeyDateView | "new" | null>(null);
  const closeEditor = useCallback(() => setEditing(null), []);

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

  const items = data?.items ?? [];
  const today = data?.today ?? "";
  const sections = [...new Set([...KEY_DATE_SECTIONS, ...items.map((k) => k.section)])].filter((s) => items.some((k) => k.section === s));
  const open = items.filter((k) => k.current);
  const late = open.filter((k) => k.state === "overdue").length;
  const soon = open.filter((k) => k.kind === "deadline" && k.state === "due_soon").length;
  const unowned = open.filter((k) => k.kind === "deadline" && !k.owner).length;
  const unconfirmed = open.filter((k) => k.current!.tentative).length;

  return (
    <div className="w-full space-y-5 p-6 md:px-8">
      <PageMeta title="Key Dates" description="Deadlines that can't be missed. Each repeats every year and puts a task on its owner's list when it's time to start." />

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

      {!data && !error ? (
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <Loader2 size={14} className="animate-spin" /> Loading…
        </p>
      ) : null}

      {data?.ready ? (
        <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className={late ? "font-medium text-red-700" : "text-ink-muted"}>{late} late</span>
            <span className={soon ? "font-medium text-warning" : "text-ink-muted"}>{soon} due in the next two weeks</span>
            {unowned ? <span className="text-ink-muted">{unowned} with no owner</span> : null}
            {unconfirmed ? <span className="text-ink-muted">{unconfirmed} with a date to confirm</span> : null}
            {data.canEdit ? (
              <button
                type="button"
                onClick={() => setEditing("new")}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-brand-700"
              >
                <Plus size={15} /> New key date
              </button>
            ) : null}
          </div>

          {sections.map((s) => (
            <section key={s} className="overflow-hidden rounded-xl border border-line bg-surface">
              <h2 className="border-b border-line px-5 py-3 text-sm font-semibold text-ink">{s}</h2>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[46rem] table-fixed text-left text-sm">
                  <colgroup>
                    <col />
                    <col className="w-32" />
                    <col className="w-32" />
                    <col className="w-32" />
                    <col className="w-28" />
                    <col className="w-44" />
                    <col className="w-40" />
                  </colgroup>
                  <thead className="text-xs text-ink-muted">
                    <tr>
                      {["What", "Start by", "Due", "The day", "Owner", "Status", ""].map((h, i) => (
                        <th key={i} className="px-3 py-2 font-medium first:pl-5">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {items
                      .filter((k) => k.section === s)
                      .sort((a, b) => (a.current?.due ?? "9999").localeCompare(b.current?.due ?? "9999") || a.sort - b.sort)
                      .map((k) => {
                        const o = k.current;
                        const deadline = k.kind === "deadline";
                        return (
                          <tr key={k.id} className="align-top">
                            <td className="px-3 py-3 pl-5">
                              <p className="font-medium text-ink">{k.name}</p>
                              {k.notes ? <p className="mt-0.5 text-xs text-ink-muted">{k.notes}</p> : null}
                              {k.checklist.length ? <p className="mt-0.5 text-xs text-ink-muted">{k.checklist.join(", ")}</p> : null}
                              {k.next ? (
                                <p className="mt-0.5 text-xs text-ink-subtle">
                                  Next time: {deadline ? `start ${dayText(k.next.start)}, due ${dayText(k.next.due)}` : dayText(k.next.day)}
                                </p>
                              ) : null}
                            </td>
                            <td className="px-3 py-3 tabular-nums text-ink">{o && deadline && o.start < o.due ? dayText(o.start) : "–"}</td>
                            <td className="px-3 py-3 font-medium tabular-nums text-ink">{o && deadline ? dayText(o.due) : "–"}</td>
                            <td className="px-3 py-3 tabular-nums text-ink">
                              {o ? dayText(o.day) : "–"}
                              {o?.tentative ? <span className="block text-xs text-warning">Confirm date</span> : null}
                            </td>
                            <td className="truncate px-3 py-3">{k.owner ? <span className="text-ink">{k.owner}</span> : <span className={deadline ? "text-warning" : "text-ink-subtle"}>{deadline ? "No owner" : "–"}</span>}</td>
                            <td className="px-3 py-3">
                              <span className={clsx("inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", STATE_CHIP[k.state ?? "done"])}>{stateText(k, today)}</span>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center justify-end gap-1">
                                {deadline && o && o.start <= today ? (
                                  <button
                                    type="button"
                                    disabled={busy === k.id}
                                    onClick={() => void mark(k, o.year, true)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink transition hover:bg-surface-sunken disabled:opacity-50"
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
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-ink-muted transition hover:bg-surface-sunken hover:text-ink disabled:opacity-50"
                                  >
                                    <RotateCcw size={12} /> Undo {k.lastDone.year}
                                  </button>
                                ) : null}
                                {data.canEdit ? (
                                  <button type="button" onClick={() => setEditing(k)} aria-label={`Edit ${k.name}`} className="rounded-lg p-1.5 text-ink-muted transition hover:bg-surface-sunken hover:text-ink">
                                    <Pencil size={14} />
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          {items.length === 0 ? <p className="text-sm text-ink-muted">No key dates yet.</p> : null}
        </>
      ) : null}

      {editing && data ? (
        <KeyDateEditor item={editing === "new" ? null : editing} today={data.today} onSaved={setData} onClose={closeEditor} />
      ) : null}
    </div>
  );
}
