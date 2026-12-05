"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Check, Loader2, RotateCcw, Trash2 } from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import { useTeamOwners } from "@/lib/team-owners";
import { MARKETING_DAY_CHOICES } from "@/lib/marketingDays";
import { KEY_DATE_SECTIONS, LEAD_UNITS, dayText, occurrence, type KeyDateRule, type KeyDateView, type LeadUnit } from "@/lib/keyDates";
import { STATE_CHIP, deleteKeyDate, fetchKeyDates, saveKeyDate, setKeyDateDay, setKeyDateDone, stateText, type KeyDatesPayload } from "./api";

/**
 * One key date on its own page (/key-dates/[id], or /key-dates/new): what it
 * is and where it stands on the left, its rule on the right. Laid out like a
 * task's page, and like a task every change saves itself.
 *
 * Saving a rule can put a task on the owner's list (the server adds one as soon
 * as the start date has come), so a number or a date is saved when you leave
 * its box, never halfway through typing it: "6" on the way to "60" days of lead
 * time must not reach the server. Words save a second after you stop typing.
 */

const FIELD =
  "w-full rounded-lg border border-brand-900/10 bg-white/75 px-3 py-1.5 text-sm text-gray-800 placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25 disabled:bg-white/40 disabled:text-gray-600";
const LABEL = "mb-1.5 block text-xs font-medium text-gray-500";
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleDateString("en-US", { month: "long" }));

type Form = Omit<KeyDateRule, "id" | "sort" | "checklist"> & { checklist: string };

const toForm = (k: KeyDateView | null, today: string): Form =>
  k
    ? {
        name: k.name,
        section: k.section,
        kind: k.kind,
        month: k.month,
        day: k.day,
        holiday: k.holiday,
        tentative: k.tentative,
        repeats: k.repeats,
        first_year: k.first_year,
        ready_days: k.ready_days,
        lead_amount: k.lead_amount,
        lead_unit: k.lead_unit,
        owner: k.owner,
        notes: k.notes,
        checklist: k.checklist.join("\n"),
      }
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

export default function KeyDateDetail({ id }: { id: string }) {
  const isNew = id === "new";
  const [data, setData] = useState<KeyDatesPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetchKeyDates()
      .then(setData)
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : "Couldn't load this key date."));
  }, []);

  const item = data && !isNew ? (data.items.find((k) => k.id === id) ?? null) : null;
  const missing = !!data && (isNew ? !data.canEdit || !data.ready : !item);

  if (!data || missing) {
    return (
      <>
        <PageMeta title="Key Date" />
        {!data && !loadError ? (
          <div className="space-y-4 px-4 py-5 md:px-8" aria-busy="true" aria-label="Loading key date">
            <div className="h-9 w-28 animate-pulse rounded-xl bg-white/60" />
            <div className="glass-card h-72 animate-pulse" />
          </div>
        ) : (
          <div className="mx-auto max-w-md px-4 py-16 text-center">
            <h1 className="text-lg font-semibold text-gray-900">
              {loadError ? "Couldn't load this key date" : isNew ? "You can't add key dates" : "This key date isn't here"}
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              {loadError ?? (isNew ? "Only an owner or admin can add one. Ask Blake." : "It may have been deleted.")}
            </p>
            <Link href="/key-dates" className="glass-btn glass-btn-primary mt-4">
              Back to Key Dates
            </Link>
          </div>
        )}
      </>
    );
  }

  return <Body item={item} data={data} onData={setData} />;
}

function Body({ item, data, onData }: { item: KeyDateView | null; data: KeyDatesPayload; onData: (p: KeyDatesPayload) => void }) {
  const router = useRouter();
  const { owners } = useTeamOwners();
  const { today, canEdit } = data;
  const cur = item?.current ?? null;

  const [f, setF] = useState<Form>(() => toForm(item, today));
  const [day, setDay] = useState(cur?.day ?? "");
  /** Everything on the page that can be saved, as one value to compare. */
  const sig = JSON.stringify([f, day]);
  // Compared with what was last sent, not with what came back: the server
  // tidies some values (blank checklist lines), which must not read as a change.
  const [savedSig, setSavedSig] = useState(sig);
  const [failedSig, setFailedSig] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "done" | "delete" | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  /** Bumped when a box loses focus, so a held number or date gets saved. */
  const [tick, setTick] = useState(0);

  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));
  const event = f.kind === "event";
  const num = (v: string, hi: number) => Math.max(0, Math.min(hi, Math.floor(Number(v) || 0)));
  const dirty = sig !== savedSig;
  const valid = !!f.name.trim() && f.first_year >= 2026;

  // Leaving with a change still on its way asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function run(kind: "done" | "delete", work: () => Promise<KeyDatesPayload>, then?: () => void) {
    setBusy(kind);
    setError(null);
    try {
      const p = await work();
      if (then) then();
      else onData(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    const sent = sig;
    setBusy("save");
    setError(null);
    try {
      let p = await saveKeyDate(item?.id ?? null, { ...f, checklist: f.checklist.split("\n") });
      // Only when they changed this year's day itself.
      if (item && cur && day && day !== cur.day) p = await setKeyDateDay(item.id, cur.year, day);
      if (!item) {
        // A new one: carry on on its own page, where it saves itself from here.
        const made = p.items.find((k) => !data.items.some((o) => o.id === k.id));
        gone.current = true;
        router.replace(made ? `/key-dates/${made.id}` : "/key-dates");
        return;
      }
      onData(p);
      setSavedSig(sent);
      setFailedSig(null);
      setJustSaved(true);
    } catch (e) {
      setFailedSig(sent);
      setError(`Your last change didn't save (${e instanceof Error ? e.message : "no connection"}). Change it again to retry.`);
    } finally {
      setBusy(null);
    }
  }

  /* ─── Saving on its own ─── */
  const autosave = !!item && canEdit && dirty && valid && !busy && sig !== failedSig;
  const saveRef = useRef(save);
  const pending = useRef(false);
  /** Deleted, or moved to its new page: nothing more to save from here. */
  const gone = useRef(false);
  useEffect(() => {
    saveRef.current = save;
    pending.current = autosave;
  });
  useEffect(() => {
    if (!autosave) return;
    // Still typing a number or a date: wait until they leave the box.
    const el = document.activeElement as HTMLInputElement | null;
    if (el?.tagName === "INPUT" && (el.type === "number" || el.type === "date")) return;
    const t = setTimeout(() => void saveRef.current(), 1000);
    return () => clearTimeout(t);
  }, [autosave, sig, tick]);
  // Leaving the page inside that second still saves.
  useEffect(
    () => () => {
      if (pending.current && !gone.current) void saveRef.current();
    },
    [],
  );

  // What the rule works out to, so a lead time can be checked before saving.
  const preview = occurrence({ ...f, id: "", sort: 0, checklist: [] }, Math.max(f.first_year, cur?.year ?? f.first_year));
  const deadline = item?.kind === "deadline";
  const canMarkDone = !!item && deadline && !!cur && cur.start <= today;
  const canUndo = !!item?.lastDone && (!cur || cur.start > today);

  return (
    <div className="px-4 py-4 md:px-8 md:py-5">
      <PageMeta title="Key Date" description={item?.name ?? "New key date"} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href="/key-dates" className="glass-btn">
          <ArrowLeft size={15} className="icon-slide-left" /> Key Dates
        </Link>
        <span className="ml-auto inline-flex items-center gap-1 text-xs text-gray-500" aria-live="polite">
          {busy === "save" ? (
            <>
              <Loader2 size={12} className="animate-spin" /> Saving…
            </>
          ) : !item ? null : dirty && !valid ? (
            f.name.trim() ? "The year needs to be 2026 or later" : "It needs a name to save"
          ) : dirty ? (
            sig === failedSig ? "Not saved" : "Not saved yet"
          ) : justSaved ? (
            <>
              <Check size={12} className="text-green-600" /> Saved
            </>
          ) : (
            "Changes save on their own"
          )}
        </span>
        {canEdit && !item ? (
          <button type="button" disabled={!!busy || !valid} onClick={() => void save()} className="glass-btn glass-btn-primary">
            {busy === "save" ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Add key date
          </button>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
        </div>
      ) : null}

      <fieldset disabled={!canEdit} onBlur={() => setTick((t) => t + 1)} className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* ─── The date ─── */}
        <div className="glass-card min-w-0 overflow-hidden">
          <div className="border-b border-brand-900/8 px-5 py-5 md:px-8 md:py-6">
            <input
              aria-label="Name"
              autoFocus={!item}
              value={f.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="Name this key date, like “Summer catalog supplement printed”"
              className="w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-2xl font-semibold text-gray-900 placeholder:text-gray-400 hover:border-brand-900/10 focus:border-brand-900/10 focus:bg-white/70 focus:outline-none"
            />
            {item ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {canMarkDone ? (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => void run("done", () => setKeyDateDone(item.id, cur!.year, true))}
                    className="glass-btn glass-btn-primary"
                  >
                    {busy === "done" ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Mark done
                  </button>
                ) : null}
                {canUndo ? (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => void run("done", () => setKeyDateDone(item.id, item.lastDone!.year, false))}
                    title={item.lastDone!.doneBy ? `Marked done by ${item.lastDone!.doneBy}` : undefined}
                    className="glass-btn"
                  >
                    <RotateCcw size={15} /> Undo {item.lastDone!.year}
                  </button>
                ) : null}
                <span className={clsx("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium", STATE_CHIP[item.state ?? "done"])}>
                  {stateText(item, today)}
                </span>
                {cur?.tentative ? <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">Date to confirm</span> : null}
                <span className="text-xs text-gray-500">{item.section}</span>
              </div>
            ) : null}
          </div>

          <div className="space-y-8 px-5 py-6 md:px-8">
            {item && cur ? (
              <div>
                <h2 className={LABEL}>{cur.year}</h2>
                <div className={clsx("grid gap-3", deadline ? "sm:grid-cols-3" : "sm:max-w-xs")}>
                  {deadline ? <DateTile label="Start by" day={cur.start} muted={cur.start >= cur.due} /> : null}
                  {deadline ? <DateTile label="Due" day={cur.due} strong /> : null}
                  <DateTile label="The day" day={cur.day} />
                </div>
                {item.next ? (
                  <p className="mt-3 text-xs text-gray-500">
                    Next time: {deadline ? `start ${dayText(item.next.start)}, due ${dayText(item.next.due)}` : dayText(item.next.day)}
                  </p>
                ) : null}
              </div>
            ) : null}

            {!event ? (
              <div>
                <label className={LABEL} htmlFor="kd-check">
                  Checklist, one per line (goes in the owner&apos;s task)
                </label>
                <textarea id="kd-check" rows={5} value={f.checklist} onChange={(e) => set({ checklist: e.target.value })} className={FIELD} placeholder={"Web banners\nPromos"} />
              </div>
            ) : null}

            <div>
              <label className={LABEL} htmlFor="kd-notes">
                Notes
              </label>
              <textarea id="kd-notes" rows={4} value={f.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} className={FIELD} placeholder="Anything worth knowing next year." />
            </div>
          </div>
        </div>

        {/* ─── The rule ─── */}
        <aside className="glass-card space-y-5 p-5 lg:sticky lg:top-4">
          <div>
            <label className={LABEL} htmlFor="kd-owner">
              Owner
            </label>
            <select id="kd-owner" value={f.owner ?? ""} onChange={(e) => set({ owner: e.target.value || null })} className={FIELD}>
              <option value="">No owner yet</option>
              {[...new Set([...owners, ...(f.owner ? [f.owner] : [])])].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL} htmlFor="kd-section">
                Group
              </label>
              <input id="kd-section" list="kd-sections" value={f.section} onChange={(e) => set({ section: e.target.value })} className={FIELD} />
              <datalist id="kd-sections">
                {KEY_DATE_SECTIONS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div>
              <label className={LABEL} htmlFor="kd-kind">
                Type
              </label>
              <select id="kd-kind" value={f.kind} onChange={(e) => set({ kind: e.target.value as Form["kind"] })} className={FIELD}>
                <option value="deadline">Deadline</option>
                <option value="event">Event</option>
              </select>
            </div>
            <p className="col-span-2 -mt-1 text-xs text-gray-500">{event ? "An event is just a day to know about, like a show." : "A deadline has work to finish, so it gets a start date and a task."}</p>
          </div>

          <div>
            <label className={LABEL} htmlFor="kd-holiday">
              The day
            </label>
            <select id="kd-holiday" value={f.holiday ?? ""} onChange={(e) => set({ holiday: e.target.value || null })} className={FIELD}>
              <option value="">Same date each year</option>
              {MARKETING_DAY_CHOICES.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.name}
                </option>
              ))}
            </select>
            {!f.holiday ? (
              <div className="mt-2 flex gap-2">
                <select aria-label="Month" value={f.month} onChange={(e) => set({ month: Number(e.target.value) })} className={FIELD}>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
                <input aria-label="Day" type="number" min={1} max={31} value={f.day} onChange={(e) => set({ day: Math.max(1, num(e.target.value, 31)) })} className={`${FIELD} !w-20`} />
              </div>
            ) : null}
            <label className="mt-2 flex items-start gap-2 text-sm text-gray-700">
              <input type="checkbox" className="mt-0.5" checked={f.tentative} onChange={(e) => set({ tentative: e.target.checked })} />
              A placeholder until it&apos;s confirmed each year
            </label>
          </div>

          {cur ? (
            <div>
              <label className={LABEL} htmlFor="kd-this">
                The real day in {cur.year}
              </label>
              <input
                id="kd-this"
                type="date"
                min={`${cur.year}-01-01`}
                max={`${cur.year}-12-31`}
                value={day}
                onChange={(e) => setDay(e.target.value)}
                className={FIELD}
              />
              <p className="mt-1 text-xs text-gray-500">Change this when only {cur.year} is different, like a show&apos;s dates.</p>
            </div>
          ) : null}

          {!event ? (
            <div>
              <label className={LABEL} htmlFor="kd-lead">
                The work takes
              </label>
              <div className="flex gap-2">
                <input id="kd-lead" type="number" min={0} max={365} value={f.lead_amount} onChange={(e) => set({ lead_amount: num(e.target.value, 365) })} className={`${FIELD} !w-20`} />
                <select aria-label="Unit" value={f.lead_unit} onChange={(e) => set({ lead_unit: e.target.value as LeadUnit })} className={FIELD}>
                  {LEAD_UNITS.map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </div>
              <label className={`${LABEL} mt-3`} htmlFor="kd-ready">
                Ready this many days before the day
              </label>
              <input id="kd-ready" type="number" min={0} max={365} value={f.ready_days} onChange={(e) => set({ ready_days: num(e.target.value, 365) })} className={`${FIELD} !w-24`} />
              <p className="mt-3 rounded-lg bg-brand-50/70 px-3 py-2 text-sm text-brand-900">
                By this rule: start by {dayText(preview.start)}, {f.ready_days > 0 ? "ready by" : "due"} {dayText(preview.due)}
                {f.ready_days > 0 ? `, for ${dayText(preview.day)}` : ""}.
              </p>
            </div>
          ) : null}

          <div>
            <label className={LABEL} htmlFor="kd-first">
              {f.repeats ? "First year" : "Year"}
            </label>
            <div className="flex items-center gap-3">
              <input id="kd-first" type="number" min={2026} max={2100} value={f.first_year} onChange={(e) => set({ first_year: num(e.target.value, 2100) })} className={`${FIELD} !w-24`} />
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={f.repeats} onChange={(e) => set({ repeats: e.target.checked })} />
                Every year
              </label>
            </div>
          </div>

          {item && canEdit ? (
            <div className="border-t border-brand-900/8 pt-3">
              {confirming ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() =>
                      void run("delete", () => deleteKeyDate(item.id), () => {
                        gone.current = true;
                        router.push("/key-dates");
                      })
                    }
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                  >
                    {busy === "delete" ? "Deleting…" : "Delete for good"}
                  </button>
                  <button type="button" onClick={() => setConfirming(false)} className="px-2 py-1.5 text-sm text-gray-500 hover:text-gray-900">
                    Keep
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-gray-500 hover:bg-red-50 hover:text-red-700">
                  <Trash2 size={14} /> Delete key date
                </button>
              )}
            </div>
          ) : null}
          {!canEdit ? <p className="border-t border-brand-900/8 pt-3 text-xs text-gray-500">Only an owner or admin can change key dates.</p> : null}
        </aside>
      </fieldset>
    </div>
  );
}

function DateTile({ label, day, strong, muted }: { label: string; day: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className={clsx("rounded-xl border px-4 py-3", strong ? "border-brand-500/30 bg-brand-50/70" : "border-brand-900/8 bg-white/60")}>
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className={clsx("mt-0.5 text-lg font-semibold tabular-nums", muted ? "text-gray-400" : "text-gray-900")}>{dayText(day)}</p>
      <p className="text-xs text-gray-500">{new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}</p>
    </div>
  );
}
