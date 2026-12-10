/**
 * Rep commissions, as an estimate a rep can follow month by month.
 *
 * The rules this encodes (shared by the browser and the server):
 *  - An order earns commission in the month it is completed (shipped).
 *  - Commission is the agency's rate on merchandise: every order line except
 *    shipping, tax and subtotal lines. Credits and discounts reduce it.
 *  - A month is paid by the 15th of the next month (lib/commissionReminder).
 * These are estimates: accounting's statement is the final word.
 */
import { commissionDueDate } from "@/lib/commissionReminder";

export type CommissionLine = {
  totalprice: number | null;
  typename: string | null;
  productnum: string | null;
  description: string | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Shipping, tax and subtotal lines earn nothing. */
export function isCommissionable(l: CommissionLine): boolean {
  const type = (l.typename ?? "").trim().toLowerCase();
  if (type === "shipping" || type === "subtotal" || type.startsWith("tax") || type === "note") return false;
  const tag = (s: string | null) => (s ?? "").trim().toUpperCase();
  return !["SHIPPING", "SUBTOTAL"].includes(tag(l.productnum)) && !["SHIPPING", "SUBTOTAL"].includes(tag(l.description));
}

export function commissionableTotal(lines: CommissionLine[]): number {
  return r2(lines.reduce((s, l) => (isCommissionable(l) ? s + (l.totalprice ?? 0) : s), 0));
}

export type CommissionOrder = {
  num: string | null;
  customerid: string | null;
  customer: string;
  /** yyyy-mm-dd the order was completed. */
  completed: string;
  /** Merchandise total the rate applies to. */
  sales: number;
};

export type CommissionMonth = {
  /** yyyy-mm */
  month: string;
  orders: CommissionOrder[];
  sales: number;
  /** Null when the agency has no rate on file. */
  commission: number | null;
  /** yyyy-mm-dd it is paid by. */
  payBy: string;
  /** "paid" once accounting marks the month's commissions paid. */
  status: "earning" | "due" | "paid";
};

export type CommissionStatement = {
  year: number;
  /** Percent, e.g. 15 for 15%. Null = no rate on file for this agency. */
  ratePct: number | null;
  months: CommissionMonth[];
};

/** Group completed orders into the year's months, newest month first. */
export function buildCommissionMonths(
  orders: CommissionOrder[],
  opts: { year: number; ratePct: number | null; today: string; paidMonths: Set<string> },
): CommissionMonth[] {
  const by = new Map<string, CommissionOrder[]>();
  for (const o of orders) {
    const m = o.completed.slice(0, 7);
    if (!m.startsWith(`${opts.year}-`)) continue;
    (by.get(m) ?? by.set(m, []).get(m)!).push(o);
  }
  const thisMonth = opts.today.slice(0, 7);
  return [...by.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([month, list]) => {
      const [y, mo] = month.split("-").map(Number);
      const sales = r2(list.reduce((s, o) => s + o.sales, 0));
      return {
        month,
        orders: list.sort((a, b) => b.completed.localeCompare(a.completed) || String(b.num).localeCompare(String(a.num))),
        sales,
        commission: opts.ratePct == null ? null : r2((sales * opts.ratePct) / 100),
        payBy: mo === 12 ? commissionDueDate(y + 1, 1) : commissionDueDate(y, mo + 1),
        status: opts.paidMonths.has(month) ? "paid" : month >= thisMonth ? "earning" : "due",
      };
    });
}
