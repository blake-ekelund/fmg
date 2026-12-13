/**
 * Repeating tasks: the date rules, kept pure so they can be checked without a
 * database. A rule (table recurring_tasks) says when a task comes round; the
 * daily job (/api/cron/recurring-tasks, lib/recurringTasksStore.ts) adds one
 * task to the Task List on each of those days.
 *
 * "Business day" means Monday to Friday; bank holidays are not considered
 * (the same rule as lib/commissionReminder.ts).
 */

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
  /** Due on this day of the month the task appears in, moved back to Friday when it is a weekend. */
  due_day: number | null;
};

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const utc = (s: string) => new Date(s + "T00:00:00Z");
const fmt = (d: Date) => d.toISOString().slice(0, 10);
const weekdayOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const isWeekend = (y: number, m: number, d: number) => [0, 6].includes(weekdayOf(y, m, d));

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
    while (isWeekend(y, m, d)) d -= 1;
    return iso(y, m, d);
  }
  const n = Number(dayRule);
  if (Number.isInteger(n) && n >= 1 && n <= 31) return iso(y, m, Math.min(n, last));
  // first_business, and anything unreadable
  let d = 1;
  while (isWeekend(y, m, d)) d += 1;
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
    while (isWeekend(y, m, d) && d > 1) d -= 1;
    const due = iso(y, m, d);
    return due < occurrence ? occurrence : due;
  }
  return addDays(occurrence, Math.max(0, rule.due_days ?? 0));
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
