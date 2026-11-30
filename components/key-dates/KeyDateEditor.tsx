"use client";

import { useEffect, useState } from "react";
import { Loader2, Trash2, X } from "lucide-react";
import { useTeamOwners } from "@/lib/team-owners";
import { MARKETING_DAY_CHOICES } from "@/lib/marketingDays";
import { KEY_DATE_SECTIONS, LEAD_UNITS, dayText, occurrence, type KeyDateRule, type KeyDateView, type LeadUnit } from "@/lib/keyDates";
import { deleteKeyDate, saveKeyDate, setKeyDateDay, type KeyDatesPayload } from "./api";

const FIELD =
  "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-brand-400 focus:outline-none";
const LABEL = "mb-1 block text-xs font-medium text-ink-muted";
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleDateString("en-US", { month: "long" }));

type Form = Omit<KeyDateRule, "id" | "sort" | "checklist"> & { checklist: string };

const toForm = (k: KeyDateView | null, today: string): Form =>
  k
    ? { ...k, checklist: k.checklist.join("\n") }
    : {
        name: "",
        section: "Other",
        kind: "deadline",
        month: Number(today.slice(5, 7)),
        day: Number(today.slice(8, 10)),
        holiday: null,
        tentative: false,
        repeats: true,
        first_year: Number(today.slice(0, 4)),
        ready_days: 0,
        lead_amount: 30,
        lead_unit: "days",
        owner: null,
        checklist: "",
        notes: null,
      };

/** Add or change a key date, or set the real day for one year. */
export default function KeyDateEditor({
  item,
  today,
  onSaved,
  onClose,
}: {
  item: KeyDateView | null;
  today: string;
  onSaved: (p: KeyDatesPayload) => void;
  onClose: () => void;
}) {
  const { owners } = useTeamOwners();
  const [f, setF] = useState<Form>(() => toForm(item, today));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const cur = item?.current ?? null;
  const [day, setDay] = useState(cur?.day ?? "");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));
  const event = f.kind === "event";
  const num = (v: string, hi: number) => Math.max(0, Math.min(hi, Math.floor(Number(v) || 0)));

  async function run(work: () => Promise<KeyDatesPayload>) {
    setBusy(true);
    setError(null);
    try {
      onSaved(await work());
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
      setBusy(false);
    }
  }

  const save = () =>
    run(async () => {
      let p = await saveKeyDate(item?.id ?? null, { ...f, checklist: f.checklist.split("\n") });
      // Only when they changed this year's day itself.
      if (item && cur && day && day !== cur.day) p = await setKeyDateDay(item.id, cur.year, day);
      return p;
    });

  // What the rule works out to, so a lead time can be checked before saving.
  const preview = occurrence({ ...f, id: "", sort: 0, checklist: [] }, Math.max(f.first_year, cur?.year ?? f.first_year));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={item ? `Edit ${item.name}` : "New key date"}
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="text-sm font-semibold text-ink">{item ? "Edit key date" : "New key date"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-ink-muted hover:bg-surface-sunken">
            <X size={16} />
          </button>
        </header>

        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <div>
            <label className={LABEL} htmlFor="kd-name">Name</label>
            <input id="kd-name" autoFocus value={f.name} onChange={(e) => set({ name: e.target.value })} className={FIELD} placeholder="Summer catalog supplement printed" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={LABEL} htmlFor="kd-section">Group</label>
              <input id="kd-section" list="kd-sections" value={f.section} onChange={(e) => set({ section: e.target.value })} className={FIELD} />
              <datalist id="kd-sections">
                {KEY_DATE_SECTIONS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div>
              <label className={LABEL} htmlFor="kd-kind">Type</label>
              <select id="kd-kind" value={f.kind} onChange={(e) => set({ kind: e.target.value as Form["kind"] })} className={FIELD}>
                <option value="deadline">Deadline (has work to finish)</option>
                <option value="event">Event (just a day, like a show)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={LABEL} htmlFor="kd-holiday">The day</label>
              <div className="flex flex-wrap gap-2">
                <select id="kd-holiday" value={f.holiday ?? ""} onChange={(e) => set({ holiday: e.target.value || null })} className={`${FIELD} sm:w-56`}>
                  <option value="">Same date each year</option>
                  {MARKETING_DAY_CHOICES.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.name}
                    </option>
                  ))}
                </select>
                {!f.holiday ? (
                  <>
                    <select aria-label="Month" value={f.month} onChange={(e) => set({ month: Number(e.target.value) })} className={`${FIELD} !w-36`}>
                      {MONTHS.map((m, i) => (
                        <option key={m} value={i + 1}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <input aria-label="Day" type="number" min={1} max={31} value={f.day} onChange={(e) => set({ day: Math.max(1, num(e.target.value, 31)) })} className={`${FIELD} !w-20`} />
                  </>
                ) : null}
              </div>
              <label className="mt-2 flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={f.tentative} onChange={(e) => set({ tentative: e.target.checked })} />
                This date is a placeholder until it&apos;s confirmed each year
              </label>
            </div>
            {cur ? (
              <div className="sm:col-span-2">
                <label className={LABEL} htmlFor="kd-this">The real day in {cur.year}</label>
                <input
                  id="kd-this"
                  type="date"
                  min={`${cur.year}-01-01`}
                  max={`${cur.year}-12-31`}
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                  className={`${FIELD} sm:w-56`}
                />
                <p className="mt-1 text-xs text-ink-muted">Change this when only {cur.year} is different, like a show&apos;s dates.</p>
              </div>
            ) : null}
            {!event ? (
              <>
                <div>
                  <label className={LABEL} htmlFor="kd-lead">The work takes</label>
                  <div className="flex gap-2">
                    <input id="kd-lead" type="number" min={0} max={365} value={f.lead_amount} onChange={(e) => set({ lead_amount: num(e.target.value, 365) })} className={`${FIELD} !w-20`} />
                    <select aria-label="Unit" value={f.lead_unit} onChange={(e) => set({ lead_unit: e.target.value as LeadUnit })} className={FIELD}>
                      {LEAD_UNITS.map((u) => (
                        <option key={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className={LABEL} htmlFor="kd-ready">Ready this many days before the day</label>
                  <input id="kd-ready" type="number" min={0} max={365} value={f.ready_days} onChange={(e) => set({ ready_days: num(e.target.value, 365) })} className={FIELD} />
                </div>
                <p className="rounded-lg bg-surface-sunken px-3 py-2 text-sm text-ink-secondary sm:col-span-2">
                  Start by {dayText(preview.start)}, {f.ready_days > 0 ? "ready by" : "due"} {dayText(preview.due)}
                  {f.ready_days > 0 ? `, for ${dayText(preview.day)}` : ""}.
                </p>
              </>
            ) : null}
            <div>
              <label className={LABEL} htmlFor="kd-owner">Owner</label>
              <select id="kd-owner" value={f.owner ?? ""} onChange={(e) => set({ owner: e.target.value || null })} className={FIELD}>
                <option value="">No owner yet</option>
                {[...new Set([...owners, ...(f.owner ? [f.owner] : [])])].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL} htmlFor="kd-first">{f.repeats ? "First year" : "Year"}</label>
              <div className="flex items-center gap-3">
                <input id="kd-first" type="number" min={2026} max={2100} value={f.first_year} onChange={(e) => set({ first_year: num(e.target.value, 2100) })} className={`${FIELD} !w-24`} />
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" checked={f.repeats} onChange={(e) => set({ repeats: e.target.checked })} />
                  Every year
                </label>
              </div>
            </div>
            {!event ? (
              <div className="sm:col-span-2">
                <label className={LABEL} htmlFor="kd-check">Checklist, one per line (goes in the task)</label>
                <textarea id="kd-check" rows={4} value={f.checklist} onChange={(e) => set({ checklist: e.target.value })} className={FIELD} placeholder={"Web banners\nPromos"} />
              </div>
            ) : null}
            <div className="sm:col-span-2">
              <label className={LABEL} htmlFor="kd-notes">Notes</label>
              <textarea id="kd-notes" rows={2} value={f.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} className={FIELD} />
            </div>
          </div>
          {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-5 py-3.5">
          {item ? (
            confirming ? (
              <>
                <button type="button" disabled={busy} onClick={() => void run(() => deleteKeyDate(item.id))} className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                  Delete for good
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="px-2 py-1.5 text-sm text-ink-muted hover:text-ink">
                  Keep
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-ink-muted hover:bg-red-50 hover:text-red-700">
                <Trash2 size={14} /> Delete
              </button>
            )
          ) : null}
          <button
            type="button"
            disabled={busy || !f.name.trim()}
            onClick={() => void save()}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-700 disabled:opacity-50"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} Save
          </button>
        </footer>
      </div>
    </div>
  );
}
