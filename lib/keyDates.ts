import { marketingDayOn } from "@/lib/marketingDays";

/**
 * Key Dates — the deadlines that can't be missed (/key-dates): shows,
 * catalogs, new products, ecommerce campaigns. Dates are rules, worked out per
 * year: the day itself → ready-by (due) → start-by. Pure; the storage, tasks
 * and reminders are in lib/keyDatesStore.ts.
 */

export const KEY_DATE_SECTIONS = ["Winter Shows", "Summer Shows", "Ecommerce", "Other"] as const;
export const LEAD_UNITS = ["days", "weeks", "months"] as const;
export type LeadUnit = (typeof LEAD_UNITS)[number];

export type KeyDateRule = {
  id: string;
  name: string;
  section: string;
  /** deadline: work with a start and a due date. event: a day to know about. */
  kind: "deadline" | "event";
  month: number;
  day: number;
  /** A moving holiday from lib/marketingDays. */
  holiday: string | null;
  tentative: boolean;
  repeats: boolean;
  first_year: number;
  ready_days: number;
  lead_amount: number;
  lead_unit: LeadUnit;
  owner: string | null;
  checklist: string[];
  notes: string | null;
  sort: number;
};

export type KeyDateRun = {
  key_date_id: string;
  year: number;
  date_override: string | null;
  task_id: string | null;
  done_at: string | null;
  done_by: string | null;
  reminded: string[];
};

/** One year of one key date. */
export type Occurrence = {
  year: number;
  /** The day itself, yyyy-mm-dd. */
  day: string;
  /** When everything has to be ready; the day itself when there's no gap. */
  due: string;
  start: string;
  /** The day is still a placeholder. */
  tentative: boolean;
  done: boolean;
  doneBy: string | null;
};

export type OccurrenceState = "done" | "overdue" | "due_soon" | "in_progress" | "upcoming";

/** A key date as the page and the dashboard read it. */
export type KeyDateView = KeyDateRule & {
  current: Occurrence | null;
  next: Occurrence | null;
  /** The last one marked done, so it can be undone. */
  lastDone: Occurrence | null;
  state: OccurrenceState | null;
};

export const DUE_SOON_DAYS = 14;
/** Days before the due date the owner is emailed. */
export const REMIND_DAYS = [30, 14, 7, 3, 1, 0] as const;

/* ─── Dates ─── */

const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v)) return false;
  const t = new Date(`${v}T00:00:00Z`);
  // Feb 30 rolls over instead of failing.
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === v;
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Back whole months, keeping the day (or the month's last day). */
export function minusMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 - n, 1));
  const ty = t.getUTCFullYear();
  const tm = t.getUTCMonth() + 1;
  return `${ty}-${pad(tm)}-${pad(Math.min(d, daysIn(ty, tm)))}`;
}

export const daysUntil = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Today in US Central, FMG's day. */
export const fmgToday = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

/** "Dec 1" or, for another year, "Dec 1, 2027". */
export function dayText(day: string, thisYear?: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    ...(thisYear && day.slice(0, 4) === thisYear.slice(0, 4) ? {} : { year: "numeric" }),
  });
}

/* ─── Occurrences ─── */

export function occurrence(k: KeyDateRule, year: number, run?: KeyDateRun): Occurrence {
  const byRule = (k.holiday && marketingDayOn(k.holiday, year)) || `${year}-${pad(k.month)}-${pad(Math.min(k.day, daysIn(year, k.month)))}`;
  const day = run?.date_override ?? byRule;
  const due = addDays(day, -k.ready_days);
  const start =
    k.lead_unit === "months" ? minusMonths(due, k.lead_amount) : addDays(due, -k.lead_amount * (k.lead_unit === "weeks" ? 7 : 1));
  return {
    year,
    day,
    due,
    start,
    tentative: k.tentative && !run?.date_override,
    done: !!run?.done_at,
    doneBy: run?.done_by ?? null,
  };
}

/** Every year of a key date from its first through `lastYear`. */
export function occurrences(k: KeyDateRule, runs: KeyDateRun[], lastYear: number): Occurrence[] {
  const mine = new Map(runs.filter((r) => r.key_date_id === k.id).map((r) => [r.year, r]));
  const out: Occurrence[] = [];
  const end = k.repeats ? Math.max(lastYear, k.first_year) : k.first_year;
  for (let y = k.first_year; y <= end; y++) out.push(occurrence(k, y, mine.get(y)));
  return out;
}

/** Nothing left to do: marked done, or an event whose day has passed. */
const isPast = (k: KeyDateRule, o: Occurrence, today: string) => o.done || (k.kind === "event" && o.day < today);

export function stateOf(k: KeyDateRule, o: Occurrence, today: string): OccurrenceState {
  if (o.done) return "done";
  if (k.kind === "event") return daysUntil(today, o.day) <= DUE_SOON_DAYS ? "due_soon" : "upcoming";
  if (o.due < today) return "overdue";
  if (daysUntil(today, o.due) <= DUE_SOON_DAYS) return "due_soon";
  return o.start <= today ? "in_progress" : "upcoming";
}

export function viewOf(k: KeyDateRule, runs: KeyDateRun[], today: string): KeyDateView {
  const all = occurrences(k, runs, Number(today.slice(0, 4)) + 2);
  const open = all.filter((o) => !isPast(k, o, today));
  const current = open[0] ?? null;
  return {
    ...k,
    current,
    next: open[1] ?? null,
    lastDone: all.filter((o) => o.done).at(-1) ?? null,
    state: current ? stateOf(k, current, today) : null,
  };
}

/* ─── Tasks and reminders ─── */

export const taskName = (k: KeyDateRule, o: Occurrence) => `${k.name} ${o.year}`;

/** Deadlines whose work should have started and isn't done. */
export const openWork = (k: KeyDateRule, runs: KeyDateRun[], today: string): Occurrence[] =>
  k.kind === "deadline"
    ? occurrences(k, runs, Number(today.slice(0, 4)) + 2).filter((o) => !o.done && o.start <= today)
    : [];

/**
 * The reminder marks an open deadline has reached. The email goes when one of
 * them hasn't been sent; they're all then recorded, so a missed morning sends
 * one catch-up instead of several.
 */
export function reminderMarks(o: Occurrence, today: string): string[] {
  const left = daysUntil(today, o.due);
  return [...(o.start <= today ? ["start"] : []), ...REMIND_DAYS.filter((d) => left <= d).map(String), ...(left < 0 ? [`late:${today}`] : [])];
}
