/**
 * Date arithmetic for the Sales pages' period and comparison pickers.
 * Dates are yyyy-mm-dd strings in the viewer's own calendar; nothing here
 * goes through UTC, so a date never slips a day.
 */
import type { Compare, DateRange } from "./engine";

export type CompareKind = "year" | "prev" | "custom";
export const COMPARE_LABEL: Record<CompareKind, string> = { year: "Same dates last year", prev: "The period before", custom: "Other dates" };

/** The most months one period may cover. */
export const MAX_MONTHS = 24;

const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s: string) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
export const isDate = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(parse(s)) === s;

export function addDays(s: string, by: number): string {
  const d = parse(s);
  d.setDate(d.getDate() + by);
  return iso(d);
}

/** The same day a number of months away, or that month's last day if it has no such day. */
export function addMonthsToDate(s: string, by: number): string {
  const d = parse(s);
  const last = new Date(d.getFullYear(), d.getMonth() + by + 1, 0);
  return iso(new Date(last.getFullYear(), last.getMonth(), Math.min(d.getDate(), last.getDate())));
}

export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);
const firstOfMonth = (s: string) => `${s.slice(0, 8)}01`;
const lastOfMonth = (s: string) => iso(new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)), 0));
/** Whole months from one date's month to another's. */
export const monthsApart = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

/** First-of-month keys covering a range, oldest first. */
export function monthKeys(r: DateRange): string[] {
  const out: string[] = [];
  for (let m = firstOfMonth(r.from); m <= r.to; m = addMonthsToDate(m, 1)) out.push(m);
  return out;
}

/** The month windows the server is asked for: whole months, twelve at most each. */
export function monthWindows(r: DateRange): { from: string; until: string }[] {
  const end = addMonthsToDate(firstOfMonth(r.to), 1);
  const out: { from: string; until: string }[] = [];
  for (let from = firstOfMonth(r.from); from < end; ) {
    const next = addMonthsToDate(from, 12);
    const until = next < end ? next : end;
    out.push({ from, until });
    from = until;
  }
  return out;
}

/** Whole months ending at (year, month): 1, 3 or 12 of them, or the year so far. */
export function presetRange(kind: "1" | "3" | "12" | "ytd", year: number, month: number): DateRange {
  const end = `${year}-${pad(month)}-01`;
  const from = kind === "ytd" ? `${year}-01-01` : addMonthsToDate(end, -(Number(kind) - 1));
  return { from, to: lastOfMonth(end) };
}

/**
 * The period a range is compared with.
 *
 * A range that runs past today is compared only up to the matching day, or a
 * part-finished period would always look like a fall.
 *  - "year": the same dates a year earlier.
 *  - "prev": the stretch of the same length just before. Whole months are
 *    compared with whole months (December with November, not with 31 days).
 */
export function comparisonFor(range: DateRange, kind: "year" | "prev", today: string): DateRange {
  const to = range.to > today && range.from <= today ? today : range.to;
  if (kind === "year") return { from: addMonthsToDate(range.from, -12), to: addMonthsToDate(to, -12) };
  const wholeMonths = range.from === firstOfMonth(range.from) && range.to === lastOfMonth(range.to);
  if (wholeMonths) {
    const from = addMonthsToDate(range.from, -(monthsApart(range.from, range.to) + 1));
    return { from, to: to === range.to ? addDays(range.from, -1) : addDays(from, daysBetween(range.from, to)) };
  }
  const end = addDays(range.from, -1);
  return { from: addDays(end, -daysBetween(range.from, to)), to: end };
}

/** "Mar 1 – Apr 30, 2026", "Dec 15, 2025 – Jan 14, 2026", "Dec 10, 2026". */
export function rangeLabel(r: DateRange): string {
  const a = parse(r.from);
  const b = parse(r.to);
  const md = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (r.from === r.to) return `${md(a)}, ${a.getFullYear()}`;
  return a.getFullYear() === b.getFullYear() ? `${md(a)} – ${md(b)}, ${b.getFullYear()}` : `${md(a)}, ${a.getFullYear()} – ${md(b)}, ${b.getFullYear()}`;
}

export function compareWording(kind: CompareKind, compare: DateRange): Compare {
  if (kind === "year") return { short: "last year", span: "in the same dates last year" };
  if (kind === "prev") return { short: "the period before", span: "in the period before" };
  return { short: rangeLabel(compare), span: `in ${rangeLabel(compare)}` };
}
