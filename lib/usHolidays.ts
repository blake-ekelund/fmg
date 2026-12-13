/**
 * US federal holidays, for "business day" rules (repeating tasks, the
 * commission reminder). These are the days banks and the post office close.
 * A holiday on a Saturday is observed the Friday before; on a Sunday, the
 * Monday after. Pure: worked out from the calendar, no list to keep up.
 */

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const weekdayOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The nth (1-based) given weekday of a month; n = -1 is the last one. */
function nthWeekday(y: number, m: number, weekday: number, n: number): number {
  if (n < 0) {
    let d = daysIn(y, m);
    while (weekdayOf(y, m, d) !== weekday) d -= 1;
    return d;
  }
  let d = 1;
  while (weekdayOf(y, m, d) !== weekday) d += 1;
  return d + (n - 1) * 7;
}

/** A fixed-date holiday moved to the weekday it is observed on. */
function observed(y: number, m: number, d: number): string {
  const date = new Date(Date.UTC(y, m - 1, d));
  const w = date.getUTCDay();
  if (w === 6) date.setUTCDate(date.getUTCDate() - 1);
  if (w === 0) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

const cache = new Map<number, Map<string, string>>();

/** The days off in a year: date (yyyy-mm-dd, as observed) → name. */
export function usHolidays(year: number): Map<string, string> {
  const hit = cache.get(year);
  if (hit) return hit;
  const days = new Map<string, string>([
    [observed(year, 1, 1), "New Year's Day"],
    [iso(year, 1, nthWeekday(year, 1, 1, 3)), "Martin Luther King Jr. Day"],
    [iso(year, 2, nthWeekday(year, 2, 1, 3)), "Presidents' Day"],
    [iso(year, 5, nthWeekday(year, 5, 1, -1)), "Memorial Day"],
    [observed(year, 6, 19), "Juneteenth"],
    [observed(year, 7, 4), "Independence Day"],
    [iso(year, 9, nthWeekday(year, 9, 1, 1)), "Labor Day"],
    [iso(year, 10, nthWeekday(year, 10, 1, 2)), "Columbus Day"],
    [observed(year, 11, 11), "Veterans Day"],
    [iso(year, 11, nthWeekday(year, 11, 4, 4)), "Thanksgiving"],
    [observed(year, 12, 25), "Christmas Day"],
  ]);
  // New Year's Day on a Saturday is observed on December 31 of this year.
  const nextNewYear = observed(year + 1, 1, 1);
  if (nextNewYear.startsWith(String(year))) days.set(nextNewYear, "New Year's Day");
  cache.set(year, days);
  return days;
}

/** The holiday a date is, or null. */
export const usHolidayName = (date: string): string | null => usHolidays(Number(date.slice(0, 4))).get(date) ?? null;

/** Monday to Friday and not a US federal holiday. */
export function isBusinessDay(y: number, m: number, d: number): boolean {
  const w = weekdayOf(y, m, d);
  return w !== 0 && w !== 6 && !usHolidays(y).has(iso(y, m, d));
}
