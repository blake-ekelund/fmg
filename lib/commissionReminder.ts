/**
 * Monthly commission reminder — the date rules, kept pure so they can be
 * checked without a database.
 *
 * Commissions for a month are paid the following month, by the 15th. The
 * reminder starts on the first business day of the paying month and is due on
 * the 15th, or the business day before it when the 15th is a weekend.
 * "Business day" means Monday–Friday; bank holidays are not considered.
 */

const iso = (y: number, m: number, d: number): string =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

const weekday = (y: number, m: number, d: number): number => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** First Monday–Friday of a month (month is 1–12). */
export function firstBusinessDay(year: number, month: number): string {
  let d = 1;
  while ([0, 6].includes(weekday(year, month, d))) d += 1;
  return iso(year, month, d);
}

/** The 15th, or the Friday before it when the 15th is a Saturday or Sunday. */
export function commissionDueDate(year: number, month: number): string {
  let d = 15;
  while ([0, 6].includes(weekday(year, month, d))) d -= 1;
  return iso(year, month, d);
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const COMMISSION_TASK_PREFIX = "Pay commissions for ";

export type CommissionCycle = {
  /** The month the commissions were earned in, e.g. "November 2026". */
  periodLabel: string;
  /** First business day of the paying month — when the reminder starts. */
  startsOn: string;
  dueDate: string;
  taskName: string;
};

/** The cycle being paid in the month that contains `today` (yyyy-mm-dd). */
export function commissionCycleFor(today: string): CommissionCycle {
  const [y, m] = today.split("-").map(Number);
  const earnedYear = m === 1 ? y - 1 : y;
  const earnedMonth = m === 1 ? 12 : m - 1;
  const periodLabel = `${MONTHS[earnedMonth - 1]} ${earnedYear}`;
  return {
    periodLabel,
    startsOn: firstBusinessDay(y, m),
    dueDate: commissionDueDate(y, m),
    taskName: `${COMMISSION_TASK_PREFIX}${periodLabel}`,
  };
}

/** "November 2026" from a task name made by commissionCycleFor. */
export function commissionPeriodFromTask(name: string): string {
  return name.startsWith(COMMISSION_TASK_PREFIX) ? name.slice(COMMISSION_TASK_PREFIX.length) : name;
}
