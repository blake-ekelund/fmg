"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ListOrdered, Pause, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { AutoTextarea } from "@/components/tasks/TaskText";
import { useTeamOwners } from "@/lib/team-owners";
import {
  describeDue,
  describeRule,
  describeStepDue,
  fillName,
  nextOccurrence,
  parseSteps,
  stepDueDate,
  type Frequency,
  type RecurringRule,
  type RuleStep,
} from "@/lib/recurringTasks";

/**
 * Repeating tasks (Task List → Repeating): the rules that add a task on a
 * schedule (table recurring_tasks; the daily job is /api/cron/recurring-tasks).
 * Any staff member can add, change, pause or delete one. A rule can be split
 * into steps, each with its own person and due day (column steps).
 */

export type RuleRow = RecurringRule & {
  id: string;
  name: string;
  description: string | null;
  owner: string | null;
  priority: string;
  active: boolean;
  starts_on: string;
  last_run_on: string | null;
  steps?: unknown;
};

const COLUMNS = "id, name, description, owner, priority, frequency, weekday, day_rule, month, due_days, due_day, active, starts_on, last_run_on";

export const NOT_SET_UP =
  "Repeating tasks need a database update before they can be saved. Ask Blake to apply the recurring tasks migration.";
const STEPS_NOT_SET_UP = "Steps need a database update before they can be saved. Ask Blake to apply the recurring task steps migration.";
const isMissing = (message: string) => /recurring_tasks|schema cache|does not exist/i.test(message);

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const today = () => new Date().toLocaleDateString("en-CA");
const niceDate = (iso: string) =>
  new Date(iso + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

export type RepeatValue = Pick<RecurringRule, "frequency" | "weekday" | "day_rule" | "month">;
export const DEFAULT_REPEAT: RepeatValue = { frequency: "monthly", weekday: 1, day_rule: "first_business", month: 1 };

const field = "w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-300";
const label = "text-[10px] font-medium text-gray-400 uppercase tracking-wider mb-1.5 block";

/** How often, and on which day. Shared with the New task dialog. */
export function RepeatFields({ value, onChange }: { value: RepeatValue; onChange: (v: RepeatValue) => void }) {
  const dayIsNumber = /^\d+$/.test(value.day_rule ?? "");
  return (
    <div className="flex flex-wrap gap-2">
      <select
        aria-label="How often"
        value={value.frequency}
        onChange={(e) => onChange({ ...value, frequency: e.target.value as Frequency })}
        className={field + " !w-auto"}
      >
        <option value="weekly">Every week</option>
        <option value="monthly">Every month</option>
        <option value="quarterly">Every quarter</option>
        <option value="yearly">Every year</option>
      </select>
      {value.frequency === "weekly" ? (
        <select
          aria-label="Day of the week"
          value={value.weekday ?? 1}
          onChange={(e) => onChange({ ...value, weekday: Number(e.target.value) })}
          className={field + " !w-auto"}
        >
          {WEEKDAYS.map((d, i) => (
            <option key={d} value={i}>
              on {d}
            </option>
          ))}
        </select>
      ) : (
        <>
          {value.frequency === "yearly" && (
            <select
              aria-label="Month"
              value={value.month ?? 1}
              onChange={(e) => onChange({ ...value, month: Number(e.target.value) })}
              className={field + " !w-auto"}
            >
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  in {m}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Day of the month"
            value={dayIsNumber ? "number" : (value.day_rule ?? "first_business")}
            onChange={(e) => onChange({ ...value, day_rule: e.target.value === "number" ? "15" : e.target.value })}
            className={field + " !w-auto"}
          >
            <option value="first_business">on the first business day</option>
            <option value="last_business">on the last business day</option>
            <option value="last">on the last day</option>
            <option value="number">on a set day</option>
          </select>
          {dayIsNumber && (
            <select
              aria-label="Which day"
              value={value.day_rule ?? "15"}
              onChange={(e) => onChange({ ...value, day_rule: e.target.value })}
              className={field + " !w-auto"}
            >
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={String(d)}>
                  {d}
                </option>
              ))}
            </select>
          )}
        </>
      )}
    </div>
  );
}

type StepDraft = { name: string; owner: string; kind: "bd" | "day" | "eom" | "plus"; n: number; description: string | null };

const stepFrom = (s: RuleStep): StepDraft => {
  const [kind, raw] = s.due.split(":");
  return { name: s.name, owner: s.owner ?? "", kind: kind as StepDraft["kind"], n: Number(raw) || (kind === "plus" ? 0 : 1), description: s.description ?? null };
};
const dueOf = (s: StepDraft) => (s.kind === "eom" ? "eom" : `${s.kind}:${s.n}`);
const stepsOut = (steps: StepDraft[]): RuleStep[] =>
  steps.filter((s) => s.name.trim()).map((s) => ({ name: s.name.trim(), owner: s.owner || null, due: dueOf(s), description: s.description }));
const newStep = (after: StepDraft | undefined): StepDraft => ({
  name: "",
  owner: "",
  kind: "bd",
  n: after && after.kind === "bd" ? after.n + 2 : 1,
  description: null,
});

type Draft = {
  id: string | null;
  name: string;
  description: string;
  owner: string;
  priority: string;
  repeat: RepeatValue;
  dueMode: "days" | "day";
  dueDays: number;
  dueDay: number;
  steps: StepDraft[];
};

const blank = (): Draft => ({
  id: null,
  name: "",
  description: "",
  owner: "",
  priority: "Medium",
  repeat: DEFAULT_REPEAT,
  dueMode: "days",
  dueDays: 0,
  dueDay: 15,
  steps: [],
});

const fromRow = (r: RuleRow): Draft => ({
  id: r.id,
  name: r.name,
  description: r.description ?? "",
  owner: r.owner ?? "",
  priority: r.priority,
  repeat: { frequency: r.frequency, weekday: r.weekday ?? 1, day_rule: r.day_rule ?? "first_business", month: r.month ?? 1 },
  dueMode: r.due_day ? "day" : "days",
  dueDays: r.due_days ?? 0,
  dueDay: r.due_day ?? 15,
  steps: parseSteps(r.steps).map(stepFrom),
});

const toRule = (d: Draft): RecurringRule => ({
  ...d.repeat,
  due_days: d.dueMode === "days" ? d.dueDays : null,
  due_day: d.dueMode === "day" ? d.dueDay : null,
});

export function RecurringTasksModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Mounted only while open, so it starts fresh each time.
  return open ? <RecurringTasks onClose={onClose} /> : null;
}

function RecurringTasks({ onClose }: { onClose: () => void }) {
  const [rules, setRules] = useState<RuleRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const { owners } = useTeamOwners();
  // False until the steps column exists; single tasks work either way.
  const [hasSteps, setHasSteps] = useState(true);

  // Bumped after every change, so the list is read again.
  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);

  useEffect(() => {
    let live = true;
    (async () => {
      let { data, error: loadError } = await supabase.from("recurring_tasks").select(COLUMNS + ", steps").order("name");
      let withSteps = true;
      if (loadError && /steps/i.test(loadError.message)) {
        withSteps = false;
        ({ data, error: loadError } = (await supabase.from("recurring_tasks").select(COLUMNS).order("name")) as never);
      }
      if (!live) return;
      setHasSteps(withSteps);
      if (loadError) {
        setError(isMissing(loadError.message) ? NOT_SET_UP : "The repeating tasks couldn't load. Close this and try again.");
        setRules([]);
        return;
      }
      setError(null);
      setRules((data ?? []) as unknown as RuleRow[]);
    })();
    return () => {
      live = false;
    };
  }, [version]);

  async function save() {
    if (!draft || !draft.name.trim() || saving) return;
    const steps = stepsOut(draft.steps);
    if (steps.length && !hasSteps) {
      setError(STEPS_NOT_SET_UP);
      return;
    }
    setSaving(true);
    const row = {
      name: draft.name.trim(),
      description: draft.description.trim() || null,
      owner: draft.owner || null,
      priority: draft.priority,
      ...toRule(draft),
      ...(hasSteps ? { steps: steps.length ? steps : null } : {}),
    };
    const { error: saveError } = draft.id
      ? await supabase.from("recurring_tasks").update(row).eq("id", draft.id)
      : await supabase.from("recurring_tasks").insert(row);
    setSaving(false);
    if (saveError) {
      setError(isMissing(saveError.message) ? NOT_SET_UP : "That didn't save. Nothing you typed is lost: try again.");
      return;
    }
    setDraft(null);
    load();
  }

  async function setActive(r: RuleRow, active: boolean) {
    // Switching back on starts from today, so it doesn't add the days it missed.
    const { error: e } = await supabase.from("recurring_tasks").update(active ? { active, starts_on: today() } : { active }).eq("id", r.id);
    if (e) setError("That didn't save. Please try again.");
    else load();
  }

  async function remove(id: string) {
    const { error: e } = await supabase.from("recurring_tasks").delete().eq("id", id);
    if (e) setError("That couldn't be deleted. Please try again.");
    setConfirmDelete(null);
    if (!e) load();
  }

  const t = today();
  const setStep = (i: number, patch: Partial<StepDraft>) =>
    draft && setDraft({ ...draft, steps: draft.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const moveStep = (i: number, by: number) => {
    if (!draft) return;
    const steps = [...draft.steps];
    const j = i + by;
    if (j < 0 || j >= steps.length) return;
    [steps[i], steps[j]] = [steps[j], steps[i]];
    setDraft({ ...draft, steps });
  };
  const stepped = !!draft && draft.steps.length > 0;
  const nextDay = draft ? nextOccurrence(toRule(draft), t) : t;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative mx-4 flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-6 py-4">
          <span className="text-sm font-semibold text-gray-900">{draft ? (draft.id ? "Change repeating task" : "New repeating task") : "Repeating tasks"}</span>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 transition hover:text-gray-600">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {error && (
            <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {error}
            </p>
          )}

          {draft ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
              className="space-y-4"
            >
              <div>
                <label className={label}>{stepped ? "Name of the whole job" : "Task name"}</label>
                <input
                  autoFocus
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder={stepped ? "Commissions for {last_month}" : "Upload the A/R report for {month}"}
                  className={field}
                />
                <p className="mt-1 text-xs text-gray-500">
                  Type {"{month}"} or {"{last_month}"} to put the month in each task&apos;s name.
                  {draft.name.trim() && <> Next one: “{fillName(draft.name.trim(), nextOccurrence(toRule(draft), t))}”.</>}
                </p>
              </div>
              <div>
                <label className={label}>Repeats</label>
                <RepeatFields value={draft.repeat} onChange={(repeat) => setDraft({ ...draft, repeat })} />
              </div>
              <div>
                <label className={label}>Steps</label>
                {stepped ? (
                  <div className="space-y-2">
                    <p className="text-xs text-gray-500">
                      Each step becomes its own task for its own person, all added on {niceDate(nextDay)} and after. Type {"{month}"} or {"{last_month}"} in a step&apos;s name too.
                    </p>
                    {draft.steps.map((s, i) => (
                      <div key={i} className="check-pop rounded-xl border border-gray-200 bg-gray-50/60 p-2.5">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-900 text-xs font-semibold text-white">{i + 1}</span>
                          <input
                            aria-label={`Step ${i + 1}: what is done`}
                            value={s.name}
                            onChange={(e) => setStep(i, { name: e.target.value })}
                            placeholder={i === 0 ? "Upload the A/R report for {month}" : "What is done in this step"}
                            className={field}
                          />
                          <span className="inline-flex shrink-0 items-center text-gray-400">
                            <button type="button" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => moveStep(i, -1)} className="rounded p-1 hover:bg-gray-100 hover:text-gray-800 disabled:opacity-30">
                              <ArrowUp size={14} />
                            </button>
                            <button type="button" aria-label={`Move step ${i + 1} down`} disabled={i === draft.steps.length - 1} onClick={() => moveStep(i, 1)} className="rounded p-1 hover:bg-gray-100 hover:text-gray-800 disabled:opacity-30">
                              <ArrowDown size={14} />
                            </button>
                            <button type="button" aria-label={`Remove step ${i + 1}`} onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, j) => j !== i) })} className="rounded p-1 hover:bg-red-50 hover:text-red-700">
                              <Trash2 size={14} />
                            </button>
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 pl-8 text-sm text-gray-700">
                          <select aria-label={`Step ${i + 1}: who does it`} value={s.owner} onChange={(e) => setStep(i, { owner: e.target.value })} className={field + " !w-auto"}>
                            <option value="">No owner</option>
                            {owners.map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                            {s.owner && !owners.includes(s.owner) && <option value={s.owner}>{s.owner}</option>}
                          </select>
                          <span>due</span>
                          <select
                            aria-label={`Step ${i + 1}: when it is due`}
                            value={s.kind}
                            onChange={(e) => setStep(i, { kind: e.target.value as StepDraft["kind"], n: e.target.value === "day" ? 15 : 1 })}
                            className={field + " !w-auto"}
                          >
                            <option value="bd">by business day</option>
                            <option value="day">by day of the month</option>
                            <option value="eom">by the end of the month</option>
                            <option value="plus">days after it appears</option>
                          </select>
                          {s.kind !== "eom" && (
                            <input
                              type="number"
                              min={s.kind === "plus" ? 0 : 1}
                              max={s.kind === "bd" ? 20 : s.kind === "day" ? 28 : 90}
                              aria-label={`Step ${i + 1}: which day`}
                              value={s.n}
                              onChange={(e) => setStep(i, { n: Math.max(s.kind === "plus" ? 0 : 1, Math.min(s.kind === "bd" ? 20 : s.kind === "day" ? 28 : 90, Number(e.target.value) || 0)) })}
                              className={field + " !w-20"}
                            />
                          )}
                          <span className="text-xs text-gray-500">Next: {niceDate(stepDueDate(dueOf(s), nextDay))}</span>
                        </div>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, steps: [...draft.steps, newStep(draft.steps[draft.steps.length - 1])] })}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
                    >
                      <Plus size={14} /> Add a step
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, steps: [{ ...newStep(undefined), owner: draft.owner }, newStep({ ...newStep(undefined), n: 1 })] })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
                  >
                    <ListOrdered size={14} /> Split into steps, each with its own person and due day
                  </button>
                )}
              </div>
              <div className={stepped ? "hidden" : undefined}>
                <label className={label}>Due</label>
                <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
                  <select
                    aria-label="When it is due"
                    value={draft.dueMode === "day" ? "day" : draft.dueDays === 0 ? "same" : "later"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        dueMode: e.target.value === "day" ? "day" : "days",
                        dueDays: e.target.value === "same" ? 0 : Math.max(1, draft.dueDays),
                      })
                    }
                    className={field + " !w-auto"}
                  >
                    <option value="same">The day it appears</option>
                    <option value="later">Some days later</option>
                    <option value="day">By a day of that month</option>
                  </select>
                  {draft.dueMode === "days" && draft.dueDays > 0 && (
                    <>
                      <input
                        type="number"
                        min={1}
                        max={90}
                        aria-label="Days later"
                        value={draft.dueDays}
                        onChange={(e) => setDraft({ ...draft, dueDays: Math.min(90, Math.max(1, Number(e.target.value) || 1)) })}
                        className={field + " !w-20"}
                      />
                      <span>days later</span>
                    </>
                  )}
                  {draft.dueMode === "day" && (
                    <>
                      <span>the</span>
                      <input
                        type="number"
                        min={1}
                        max={28}
                        aria-label="Day of the month it is due"
                        value={draft.dueDay}
                        onChange={(e) => setDraft({ ...draft, dueDay: Math.min(28, Math.max(1, Number(e.target.value) || 1)) })}
                        className={field + " !w-20"}
                      />
                      <span className="text-xs text-gray-500">(the Friday before when that is a weekend)</span>
                    </>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className={stepped ? "hidden" : undefined}>
                  <label className={label}>Owner</label>
                  <select aria-label="Owner" value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })} className={field}>
                    <option value="">No owner</option>
                    {owners.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                    {draft.owner && !owners.includes(draft.owner) && <option value={draft.owner}>{draft.owner}</option>}
                  </select>
                </div>
                <div>
                  <label className={label}>Priority</label>
                  <select aria-label="Priority" value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })} className={field}>
                    <option>Low</option>
                    <option>Medium</option>
                    <option>High</option>
                  </select>
                </div>
              </div>
              <div>
                <label className={label}>Description</label>
                <AutoTextarea
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  placeholder={stepped ? "Anything every step should say. Each task already says which step it is and what comes before and after." : "The steps, and anything the owner needs to do it. Start lines with 1. or - for a list."}
                  minRows={4}
                  className={field + " resize-none overflow-hidden leading-6"}
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setDraft(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-500 transition hover:text-gray-700">
                  Back
                </button>
                <button
                  type="submit"
                  disabled={saving || !draft.name.trim()}
                  className="rounded-lg bg-gray-900 px-5 py-2 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-40"
                >
                  {saving ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-gray-600">Each of these adds a task to the list on its day, early in the morning.</p>
                <button
                  type="button"
                  onClick={() => setDraft(blank())}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-gray-800"
                >
                  <Plus size={15} />
                  New repeating task
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-gray-200">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-left text-[11px] uppercase tracking-wider text-gray-500">
                      <th className="px-3 py-2.5 font-semibold">Task</th>
                      <th className="px-3 py-2.5 font-semibold">Repeats</th>
                      <th className="px-3 py-2.5 font-semibold">Owner</th>
                      <th className="px-3 py-2.5 font-semibold">Next</th>
                      <th className="px-3 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {rules === null && (
                      <tr>
                        <td colSpan={5} className="px-3 py-3">
                          <div className="h-4 w-full animate-pulse rounded bg-gray-100" />
                        </td>
                      </tr>
                    )}
                    {rules !== null && rules.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-3 py-8 text-center text-sm text-gray-500">
                          No repeating tasks yet. Add one for anything that comes round every week, month, quarter or year.
                        </td>
                      </tr>
                    )}
                    {(rules ?? []).map((r) => (
                      <tr key={r.id} className={"border-b border-gray-50 align-top " + (r.active ? "" : "text-gray-400")}>
                        <td className="px-3 py-2.5 font-medium text-gray-900">
                          {r.name}
                          {parseSteps(r.steps).length > 0 && (
                            <ol className="mt-1 space-y-0.5 text-xs font-normal text-gray-500">
                              {parseSteps(r.steps).map((s, i) => (
                                <li key={i}>
                                  {i + 1}. {s.name} <span className="text-gray-400">· {s.owner ?? "no owner"}, {describeStepDue(s.due)}</span>
                                </li>
                              ))}
                            </ol>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {describeRule(r)}
                          <div className="text-xs text-gray-500">{parseSteps(r.steps).length ? `${parseSteps(r.steps).length} steps` : describeDue(r)}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {parseSteps(r.steps).length
                            ? [...new Set(parseSteps(r.steps).map((s) => s.owner ?? "No owner"))].join(", ")
                            : (r.owner ?? "No owner")}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">{r.active ? niceDate(nextOccurrence(r, t)) : "Paused"}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          {confirmDelete === r.id ? (
                            <span className="inline-flex items-center gap-2 text-xs">
                              Delete it?
                              <button type="button" onClick={() => void remove(r.id)} className="font-semibold text-red-700 hover:underline">
                                Delete
                              </button>
                              <button type="button" onClick={() => setConfirmDelete(null)} className="text-gray-500 hover:underline">
                                Keep
                              </button>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-gray-500">
                              <button type="button" title="Change" aria-label={`Change ${r.name}`} onClick={() => setDraft(fromRow(r))} className="rounded p-1.5 hover:bg-gray-100 hover:text-gray-800">
                                <Pencil size={14} />
                              </button>
                              <button
                                type="button"
                                title={r.active ? "Pause" : "Turn back on"}
                                aria-label={`${r.active ? "Pause" : "Turn back on"} ${r.name}`}
                                onClick={() => void setActive(r, !r.active)}
                                className="rounded p-1.5 hover:bg-gray-100 hover:text-gray-800"
                              >
                                {r.active ? <Pause size={14} /> : <Play size={14} />}
                              </button>
                              <button type="button" title="Delete" aria-label={`Delete ${r.name}`} onClick={() => setConfirmDelete(r.id)} className="rounded p-1.5 hover:bg-red-50 hover:text-red-700">
                                <Trash2 size={14} />
                              </button>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-gray-500">
                Deleting or pausing one stops new tasks; tasks already on the list stay. Business days are Monday to Friday and skip US federal holidays.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
