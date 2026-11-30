import { createHash } from "crypto";
import { supabaseServer } from "@/lib/supabaseServer";
import {
  LEAD_UNITS,
  addDays,
  dayText,
  fmgToday,
  isDay,
  occurrence,
  occurrences,
  openWork,
  taskName,
  viewOf,
  type KeyDateRule,
  type KeyDateRun,
  type KeyDateView,
  type Occurrence,
} from "@/lib/keyDates";
import { marketingDayOn } from "@/lib/marketingDays";

/** Key Dates storage, and the tasks they create. SERVER ONLY (service role). */

const RULE_COLS =
  "id, name, section, kind, month, day, holiday, tentative, repeats, first_year, ready_days, lead_amount, lead_unit, owner, checklist, notes, sort";
const RUN_COLS = "key_date_id, year, date_override, task_id, done_at, done_by, reminded";

export const KEY_DATES_HINT =
  "Key Dates needs a database update first: run npx supabase db push (supabase/migrations/20261130030000_key_dates.sql).";

const missingTable = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || /key_dates|key_date_runs/.test(e.message ?? ""));

export class KeyDatesNotReady extends Error {}

export type KeyDatesData = { rules: KeyDateRule[]; runs: KeyDateRun[] };

/** Null until the migration is applied. */
export async function loadKeyDates(): Promise<KeyDatesData | null> {
  const [{ data: rules, error }, { data: runs, error: runErr }] = await Promise.all([
    supabaseServer.from("key_dates").select(RULE_COLS).order("sort").order("name").order("id"),
    supabaseServer.from("key_date_runs").select(RUN_COLS).order("key_date_id").order("year"),
  ]);
  const err = error ?? runErr;
  if (missingTable(err)) return null;
  if (err) throw new Error(err.message);
  const list = (runs ?? []) as KeyDateRun[];
  // While its task exists the task decides, so un-ticking one re-opens its key
  // date. Saved as it changes, so it survives the task being deleted later.
  const ids = list.flatMap((r) => (r.task_id ? [r.task_id] : []));
  if (ids.length) {
    const { data: tasks, error: taskErr } = await supabaseServer.from("tasks").select("id, status, completed, owner").in("id", ids);
    if (taskErr) throw new Error(taskErr.message);
    const byId = new Map(
      ((tasks ?? []) as { id: string; status: string | null; completed: boolean | null; owner: string | null }[]).map((t) => [t.id, t]),
    );
    for (const r of list) {
      const t = r.task_id ? byId.get(r.task_id) : undefined;
      if (!t) continue;
      const finished = t.status === "done" || t.completed === true;
      if (finished === !!r.done_at) continue;
      r.done_at = finished ? new Date().toISOString() : null;
      r.done_by = finished ? t.owner : null;
      await saveRun(r.key_date_id, r.year, { done_at: r.done_at, done_by: r.done_by });
    }
  }
  return { rules: (rules ?? []) as KeyDateRule[], runs: list };
}

export async function listKeyDates(today = fmgToday()): Promise<KeyDateView[] | null> {
  const data = await loadKeyDates();
  return data && data.rules.map((k) => viewOf(k, data.runs, today));
}

/* ─── Runs ─── */

async function saveRun(keyDateId: string, year: number, patch: Partial<KeyDateRun>): Promise<void> {
  const { error } = await supabaseServer
    .from("key_date_runs")
    .upsert({ key_date_id: keyDateId, year, ...patch }, { onConflict: "key_date_id,year" });
  if (error) throw new Error(error.message);
}

const runOf = (data: KeyDatesData, id: string, year: number) => data.runs.find((r) => r.key_date_id === id && r.year === year);

async function need(id: string): Promise<{ data: KeyDatesData; rule: KeyDateRule }> {
  const data = await loadKeyDates();
  if (!data) throw new KeyDatesNotReady(KEY_DATES_HINT);
  const rule = data.rules.find((k) => k.id === id);
  if (!rule) throw new Error("That key date no longer exists. Refresh the page.");
  return { data, rule };
}

/** The year has to be one the key date really has. */
function checkYear(rule: KeyDateRule, year: number) {
  const last = rule.repeats ? Number(fmgToday().slice(0, 4)) + 2 : rule.first_year;
  if (!Number.isInteger(year) || year < rule.first_year || year > last) throw new Error("This key date doesn't have that year. Refresh the page.");
}

export async function setDone(id: string, year: number, done: boolean, by: string | null): Promise<void> {
  const { data, rule } = await need(id);
  checkYear(rule, year);
  await saveRun(id, year, { done_at: done ? new Date().toISOString() : null, done_by: done ? by : null });
  const taskId = runOf(data, id, year)?.task_id;
  if (taskId) {
    const { error } = await supabaseServer
      .from("tasks")
      .update(done ? { status: "done", completed: true } : { status: "todo", completed: false })
      .eq("id", taskId);
    if (error) throw new Error(error.message);
  }
}

/** The real day for one year (null goes back to the rule). */
export async function setYearDate(id: string, year: number, date: string | null): Promise<void> {
  const { rule } = await need(id);
  checkYear(rule, year);
  if (date !== null) {
    if (!isDay(date)) throw new Error("That isn't a date.");
    // Cycles are named for their year, so a date can't wander into another one.
    if (Math.abs(Number(date.slice(0, 4)) - year) > 0) throw new Error(`Choose a date in ${year}.`);
  }
  await saveRun(id, year, { date_override: date, reminded: [] });
  await syncTasks(id);
}

/* ─── Rules ─── */

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const int = (v: unknown, lo: number, hi: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
};

type Cleaned = { fields: Omit<KeyDateRule, "id" | "sort"> } | { error: string };

export function cleanRule(body: Record<string, unknown>): Cleaned {
  const name = text(body.name, 120);
  if (!name) return { error: "Give the key date a name." };
  const month = int(body.month, 1, 12);
  const day = int(body.day, 1, 31);
  if (day > new Date(Date.UTC(2028, month, 0)).getUTCDate()) return { error: "That month doesn't have that day." };
  const holiday = text(body.holiday, 60) || null;
  const firstYear = int(body.first_year, 2026, 2100);
  if (holiday && !marketingDayOn(holiday, firstYear)) return { error: "That holiday isn't on the calendar. Choose another, or set the date yourself." };
  const event = body.kind === "event";
  return {
    fields: {
      name,
      section: text(body.section, 60) || "Other",
      kind: event ? "event" : "deadline",
      month,
      day,
      holiday,
      tentative: body.tentative === true,
      repeats: body.repeats !== false,
      first_year: firstYear,
      ready_days: event ? 0 : int(body.ready_days, 0, 365),
      lead_amount: event ? 0 : int(body.lead_amount, 0, 365),
      lead_unit: LEAD_UNITS.find((u) => u === body.lead_unit) ?? "days",
      owner: text(body.owner, 60) || null,
      checklist: (Array.isArray(body.checklist) ? body.checklist : []).map((l) => text(l, 160)).filter(Boolean).slice(0, 20),
      notes: text(body.notes, 1000) || null,
    },
  };
}

export async function saveRule(id: string | null, body: Record<string, unknown>): Promise<void> {
  const cleaned = cleanRule(body);
  if ("error" in cleaned) throw new Error(cleaned.error);
  if (id) await need(id);
  const { data, error } = id
    ? await supabaseServer.from("key_dates").update({ ...cleaned.fields, updated_at: new Date().toISOString() }).eq("id", id).select("id").single()
    : await supabaseServer.from("key_dates").insert({ ...cleaned.fields, sort: 1000 }).select("id").single();
  if (missingTable(error)) throw new KeyDatesNotReady(KEY_DATES_HINT);
  if (error) throw new Error(error.message);
  await syncTasks((data as { id: string }).id);
  await ensureTasks();
}

/** Its open tasks stay on the Task List: they may hold someone's notes. */
export async function deleteRule(id: string): Promise<void> {
  const { error } = await supabaseServer.from("key_dates").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/* ─── Tasks ─── */

function taskId(keyDateId: string, year: number): string {
  const h = createHash("sha1").update(`fmg-key-date:${keyDateId}:${year}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const description = (k: KeyDateRule, o: Occurrence) =>
  [
    k.ready_days > 0 ? `Everything ready by ${dayText(o.due)}, for ${dayText(o.day)}${o.tentative ? " (date not confirmed)" : ""}.` : `Due ${dayText(o.due)}.`,
    ...k.checklist.map((l) => `- [ ] ${l}`),
    k.notes,
    "From Key Dates (app.fragrancemarketinggroup.com/key-dates). Finishing this task marks it done there.",
  ]
    .filter(Boolean)
    .join("\n");

/**
 * Put every deadline whose start-by date has arrived on the Task List, once.
 * A task deleted by hand isn't re-created; the key date stays open until it's
 * marked done. Returns the names of the tasks created.
 */
export async function ensureTasks(today = fmgToday()): Promise<string[]> {
  const data = await loadKeyDates();
  if (!data) return [];
  const created: string[] = [];
  for (const k of data.rules) {
    for (const o of openWork(k, data.runs, today)) {
      if (runOf(data, k.id, o.year)?.task_id) continue;
      const id = taskId(k.id, o.year);
      const { error } = await supabaseServer.from("tasks").insert({
        id,
        name: taskName(k, o),
        description: description(k, o),
        owner: k.owner,
        priority: "High",
        status: "todo",
        due_date: o.due,
        completed: false,
        notes: null,
      });
      // 23505 = already made by another request at the same moment.
      if (error && error.code !== "23505") throw new Error(error.message);
      await saveRun(k.id, o.year, { task_id: id });
      if (!error) created.push(taskName(k, o));
    }
  }
  return created;
}

/** After a key date is edited: its open tasks take the new name, date and owner. */
async function syncTasks(id: string): Promise<void> {
  const { data, rule } = await need(id);
  for (const r of data.runs) {
    if (r.key_date_id !== id || !r.task_id || r.done_at) continue;
    const o = occurrence(rule, r.year, r);
    const { error } = await supabaseServer
      .from("tasks")
      .update({ name: taskName(rule, o), due_date: o.due, owner: rule.owner })
      .eq("id", r.task_id);
    if (error) throw new Error(error.message);
  }
}

/** Record the reminder marks just emailed. */
export async function markReminded(keyDateId: string, year: number, marks: string[]): Promise<void> {
  await saveRun(keyDateId, year, { reminded: marks });
}

/* ─── Calendar ─── */

export type KeyDateEvent = { id: string; date: string; title: string; detail: string };

/** Start-by, due and the day itself for everything not done in [from, to], and
 *  the tasks they stand in for (so the calendar doesn't list both). */
export async function keyDateEvents(from: string, to: string): Promise<{ events: KeyDateEvent[]; taskIds: string[] }> {
  const data = await loadKeyDates();
  if (!data) return { events: [], taskIds: [] };
  const events: KeyDateEvent[] = [];
  for (const k of data.rules) {
    for (const o of occurrences(k, data.runs, Number(to.slice(0, 4)) + 1)) {
      if (o.done) continue;
      const who = k.owner ? ` · ${k.owner}` : "";
      const maybe = o.tentative ? " · date not confirmed" : "";
      const push = (what: string, date: string, title: string, detail: string) =>
        date >= from && date <= to && events.push({ id: `key:${k.id}:${o.year}:${what}`, date, title, detail: detail + maybe });
      if (k.kind === "event") {
        push("day", o.day, k.name, `Key date${who}`);
        continue;
      }
      if (o.start < o.due) push("start", o.start, `Start: ${k.name}`, `Due ${dayText(o.due)}${who}`);
      push("due", o.due, `${k.ready_days > 0 ? "Ready" : "Due"}: ${k.name}`, `Key date${who}`);
      if (k.ready_days > 0 && !k.holiday) push("day", o.day, k.name, `Key date${who}`);
    }
  }
  return { events, taskIds: data.runs.flatMap((r) => (r.task_id ? [r.task_id] : [])) };
}

/** For Sage: key dates touching [from, to], done or not. */
export async function keyDatesForPlanning(from: string, to: string) {
  const data = await loadKeyDates();
  if (!data) return [];
  return data.rules.flatMap((k) =>
    occurrences(k, data.runs, Number(to.slice(0, 4)) + 1)
      .filter((o) => o.start <= to && o.day >= addDays(from, -1))
      .map((o) => ({
        name: k.name,
        section: k.section,
        start_by: k.kind === "deadline" ? o.start : null,
        ready_by: k.kind === "deadline" ? o.due : null,
        day: o.day,
        date_confirmed: !o.tentative,
        owner: k.owner,
        checklist: k.checklist,
        notes: k.notes,
        done: o.done,
      })),
  );
}
