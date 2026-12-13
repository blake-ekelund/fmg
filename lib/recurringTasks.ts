/**
 * Repeating tasks: the date rules, kept pure so they can be checked without a
 * database. A rule (table recurring_tasks) says when a task comes round; the
 * daily job (/api/cron/recurring-tasks, lib/recurringTasksStore.ts) adds one
 * task to the Task List on each of those days.
 *
 * "Business day" means Monday to Friday, skipping US federal holidays
 * (lib/usHolidays.ts; the same rule as lib/commissionReminder.ts).
 */

import { isBusinessDay } from "@/lib/usHolidays";

export const FREQUENCIES = ["weekly", "monthly", "quarterly", "yearly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];

/** Which day of the month: a named day, or "1" to "28". */
export const NAMED_DAYS = ["first_business", "last_business", "last"] as const;

export type RecurringRule = {
  frequency: Frequency;
  /** weekly: 0 Sunday … 6 Saturday. */
  weekday: number | null;
  /** monthly / quarterly / yearly: "first_business", "last_business", "last" or "1"…"28". */
  day_rule: string | null;
  /** yearly: 1–12. Quarterly runs in January, April, July and October. */
  month: number | null;
  /** Due this many days after the task appears (0 = the same day). Ignored when due_day is set. */
  due_days: number | null;
  /** Due on this day of the month the task appears in, moved back to the business day before when it is a weekend or holiday. */
  due_day: number | null;
};

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const utc = (s: string) => new Date(s + "T00:00:00Z");
const fmt = (d: Date) => d.toISOString().slice(0, 10);
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const dayOff = (y: number, m: number, d: number) => !isBusinessDay(y, m, d);

export function addDays(date: string, n: number): string {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

/** The day a rule lands on in one month (month 1–12). */
export function dayInMonth(dayRule: string | null, y: number, m: number): string {
  const last = daysIn(y, m);
  if (dayRule === "last") return iso(y, m, last);
  if (dayRule === "last_business") {
    let d = last;
    while (dayOff(y, m, d) && d > 1) d -= 1;
    return iso(y, m, d);
  }
  const n = Number(dayRule);
  if (Number.isInteger(n) && n >= 1 && n <= 31) return iso(y, m, Math.min(n, last));
  // first_business, and anything unreadable
  let d = 1;
  while (dayOff(y, m, d) && d < last) d += 1;
  return iso(y, m, d);
}

const QUARTER_MONTHS = [1, 4, 7, 10];

function monthsOf(rule: RecurringRule): number[] | null {
  if (rule.frequency === "quarterly") return QUARTER_MONTHS;
  if (rule.frequency === "yearly") return [rule.month && rule.month >= 1 && rule.month <= 12 ? rule.month : 1];
  return null; // every month
}

/** The most recent day the rule lands on, on or before `today` (yyyy-mm-dd). */
export function latestOccurrence(rule: RecurringRule, today: string): string {
  if (rule.frequency === "weekly") {
    const want = rule.weekday ?? 1;
    const back = (utc(today).getUTCDay() - want + 7) % 7;
    return addDays(today, -back);
  }
  const months = monthsOf(rule);
  let [y, m] = today.split("-").map(Number);
  for (let i = 0; i < 30; i++) {
    if (!months || months.includes(m)) {
      const day = dayInMonth(rule.day_rule, y, m);
      if (day <= today) return day;
    }
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return today;
}

/** The first day the rule lands on after `today`. */
export function nextOccurrence(rule: RecurringRule, today: string): string {
  if (rule.frequency === "weekly") {
    const want = rule.weekday ?? 1;
    const ahead = (want - utc(today).getUTCDay() + 7) % 7 || 7;
    return addDays(today, ahead);
  }
  const months = monthsOf(rule);
  let [y, m] = today.split("-").map(Number);
  for (let i = 0; i < 30; i++) {
    if (!months || months.includes(m)) {
      const day = dayInMonth(rule.day_rule, y, m);
      if (day > today) return day;
    }
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }
  return today;
}

/** When the task for an occurrence is due. */
export function dueDateFor(rule: RecurringRule, occurrence: string): string {
  if (rule.due_day && rule.due_day >= 1 && rule.due_day <= 31) {
    const [y, m] = occurrence.split("-").map(Number);
    let d = Math.min(rule.due_day, daysIn(y, m));
    while (dayOff(y, m, d) && d > 1) d -= 1;
    const due = iso(y, m, d);
    return due < occurrence ? occurrence : due;
  }
  return addDays(occurrence, Math.max(0, rule.due_days ?? 0));
}

/**
 * A repeating task can be made of steps, each done by its own person by its
 * own day (commissions: Julie uploads A/R, Blake builds the report, Julie
 * pays, Julie enters it in QuickBooks). Every step becomes its own task, all
 * added on the day the rule lands on.
 *
 * `due` is one of:
 *   "bd:3"   the 3rd business day of that month
 *   "day:15" the 15th, or the business day before when that is a day off
 *   "eom"    the last business day of that month
 *   "plus:2" two days after the tasks appear ("plus:0" = the same day)
 */
export type RuleStep = { name: string; owner: string | null; due: string; description?: string | null };

/** The steps as saved, cleaned: anything without a name is dropped. */
export function parseSteps(raw: unknown): RuleStep[] {
  if (!Array.isArray(raw)) return [];
  const out: RuleStep[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name.trim() : "";
    if (!name) continue;
    const due = typeof o.due === "string" && /^(bd:\d+|day:\d+|plus:\d+|eom)$/.test(o.due) ? o.due : "plus:0";
    const owner = typeof o.owner === "string" && o.owner.trim() ? o.owner.trim() : null;
    const description = typeof o.description === "string" && o.description.trim() ? o.description.trim() : null;
    out.push({ name, owner, due, description });
  }
  return out;
}

/** The nth business day of a month (month 1–12); the last one when the month has fewer. */
export function businessDayOfMonth(y: number, m: number, n: number): string {
  const last = daysIn(y, m);
  let seen = 0;
  let found = 1;
  for (let d = 1; d <= last; d++) {
    if (dayOff(y, m, d)) continue;
    seen += 1;
    found = d;
    if (seen >= n) break;
  }
  return iso(y, m, found);
}

/** When one step is due, for the day its rule landed on. Never before that day. */
export function stepDueDate(due: string, occurrence: string): string {
  const [y, m] = occurrence.split("-").map(Number);
  const [kind, raw] = due.split(":");
  const n = Math.max(0, Number(raw) || 0);
  let day: string;
  if (kind === "bd") day = businessDayOfMonth(y, m, Math.max(1, n));
  else if (kind === "eom") day = dayInMonth("last_business", y, m);
  else if (kind === "day") {
    let d = Math.min(Math.max(1, n), daysIn(y, m));
    while (dayOff(y, m, d) && d > 1) d -= 1;
    day = iso(y, m, d);
  } else day = addDays(occurrence, n);
  return day < occurrence ? occurrence : day;
}

/** "by business day 3", "by the 15th", "by the end of the month", "the same day". */
export function describeStepDue(due: string): string {
  const [kind, raw] = due.split(":");
  const n = Number(raw) || 0;
  if (kind === "bd") return `by business day ${Math.max(1, n)}`;
  if (kind === "eom") return "by the end of the month";
  if (kind === "day") return `by the ${ordinal(Math.max(1, n))}`;
  return n <= 0 ? "the same day" : `${n} day${n === 1 ? "" : "s"} later`;
}

export type StepTask = { step: number; of: number; name: string; owner: string | null; due_date: string; description: string };

const shortDate = (d: string) => {
  const [, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1].slice(0, 3)} ${day}`;
};

/**
 * The tasks one occurrence of a stepped rule adds: one per step, named by the
 * step, each saying where it sits in the whole job and what comes before it.
 */
export function stepTasks(ruleName: string, ruleDescription: string | null, steps: RuleStep[], occurrence: string): StepTask[] {
  const job = fillName(ruleName, occurrence);
  const made = steps.map((s) => ({ name: fillName(s.name, occurrence), owner: s.owner, due_date: stepDueDate(s.due, occurrence) }));
  return steps.map((s, i) => {
    const lines = [`Step ${i + 1} of ${steps.length}: ${job}.`];
    if (i > 0) {
      const prev = made[i - 1];
      lines.push(`Comes after step ${i}: ${prev.name} (${prev.owner ?? "no owner"}, due ${shortDate(prev.due_date)}).`);
    }
    if (i < steps.length - 1) {
      const next = made[i + 1];
      lines.push(`Next is step ${i + 2}: ${next.name} (${next.owner ?? "no owner"}, due ${shortDate(next.due_date)}).`);
    }
    const own = s.description ? fillName(s.description, occurrence) : ruleDescription ? fillName(ruleDescription, occurrence) : "";
    if (own) lines.push("", own);
    return { step: i + 1, of: steps.length, ...made[i], description: lines.join("\n") };
  });
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * A task name for one occurrence. {month} becomes that month ("December 2026"),
 * {last_month} the month before, {date} the day ("Dec 1, 2026"), {year} the year.
 */
export function fillName(template: string, occurrence: string): string {
  const [y, m, d] = occurrence.split("-").map(Number);
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  return template
    .replace(/\{month\}/gi, `${MONTHS[m - 1]} ${y}`)
    .replace(/\{last_month\}/gi, `${MONTHS[prevM - 1]} ${prevY}`)
    .replace(/\{date\}/gi, `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`)
    .replace(/\{year\}/gi, String(y));
}

/** True when each occurrence gets its own name, so a name can tell them apart. */
export const namesEachOccurrence = (template: string) => /\{(month|last_month|date|year)\}/i.test(template);

const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
};

function dayWords(dayRule: string | null): string {
  if (dayRule === "last") return "the last day";
  if (dayRule === "last_business") return "the last business day";
  const n = Number(dayRule);
  if (Number.isInteger(n) && n >= 1) return `the ${ordinal(n)}`;
  return "the first business day";
}

/** "Every month on the first business day". */
export function describeRule(rule: RecurringRule): string {
  if (rule.frequency === "weekly") return `Every ${WEEKDAYS[rule.weekday ?? 1]}`;
  if (rule.frequency === "monthly") return `Every month on ${dayWords(rule.day_rule)}`;
  if (rule.frequency === "quarterly") return `Every quarter on ${dayWords(rule.day_rule)}`;
  return `Every year in ${MONTHS[(rule.month ?? 1) - 1]} on ${dayWords(rule.day_rule)}`;
}

/** "due the same day", "due 3 days later", "due by the 15th". */
export function describeDue(rule: RecurringRule): string {
  if (rule.due_day) return `due by the ${ordinal(rule.due_day)}`;
  const n = rule.due_days ?? 0;
  return n <= 0 ? "due the same day" : `due ${n} day${n === 1 ? "" : "s"} later`;
}

/**
 * Which occurrence the daily job should add a task for today, or null.
 * It is the latest one on or before today, unless it was already done, or it
 * falls before the rule started. A missed day is caught up on the next run.
 */
export function occurrenceToRun(
  rule: RecurringRule & { starts_on: string; last_run_on: string | null },
  today: string,
): string | null {
  const occ = latestOccurrence(rule, today);
  if (occ < rule.starts_on) return null;
  if (rule.last_run_on && occ <= rule.last_run_on) return null;
  return occ;
}
