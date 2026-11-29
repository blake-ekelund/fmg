/**
 * The date n months on, clamping the day to the length of the target month.
 * Plain setMonth() rolls over instead: Nov 29 + 3 months is "Feb 29", which
 * in a non-leap year becomes Mar 1. Late in a month that made the forecast
 * headers skip February and show March twice.
 */
export function addMonths(date: Date, n: number) {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

export function daysRemainingInMonth(date: Date) {
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return end.getDate() - date.getDate();
}

export function daysInMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}
