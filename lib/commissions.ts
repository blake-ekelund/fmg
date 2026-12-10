/**
 * Rep commissions — the same rules as the "NI - Sales Report" workbook's
 * commissionData page, which feeds the monthly commission statement. Checked
 * against the November 2026 workbook: all 120 rows reproduce to the cent.
 *
 *  - Who gets paid: the ORDER's "Order Agency Code" custom field, not the
 *    customer's territory. An order coded 100 (house) from a rep's customer
 *    belongs to the house.
 *  - Which orders: status Fulfilled, counted in the month completed.
 *  - Net sales: the order's Sale, Discount Amount and Discount Percentage
 *    lines. Shipping, tax, subtotal, kit and credit-return lines are not in it.
 *  - Rate: 15%, except group 111-C at 10%.
 *
 * What this does NOT know: whether an invoice has been paid. Commission on an
 * invoice is released once the customer pays it; that is tracked by hand on
 * the commission statement (Paid / Overdue), not in Fishbowl.
 */
import { commissionDueDate } from "@/lib/commissionReminder";

export type CommissionLine = { totalprice: number | null; typename: string | null };

const r2 = (n: number) => Math.round(n * 100) / 100;

const NET_SALES_TYPES = new Set(["sale", "discount amount", "discount percentage"]);

export function isCommissionable(l: CommissionLine): boolean {
  return NET_SALES_TYPES.has((l.typename ?? "").trim().toLowerCase());
}

export function netSales(lines: CommissionLine[]): number {
  return r2(lines.reduce((s, l) => (isCommissionable(l) ? s + (l.totalprice ?? 0) : s), 0));
}

/** Percent paid to a rep group, e.g. 15 for 15%. */
export function commissionRatePct(group: string): number {
  return group.trim().toUpperCase() === "111-C" ? 10 : 15;
}

export type CommissionOrder = {
  num: string | null;
  customerid: string | null;
  /** Ship-to name, as the statement lists it. */
  customer: string;
  po: string | null;
  /** yyyy-mm-dd the order was completed. */
  completed: string;
  netSales: number;
};

export type CommissionMonth = {
  /** yyyy-mm */
  month: string;
  orders: CommissionOrder[];
  netSales: number;
  commission: number;
  /** yyyy-mm-dd the month's statement is due by. */
  statementBy: string;
  /** The month is still running, so its figures will grow. */
  open: boolean;
};

export type CommissionStatement = { year: number; ratePct: number; months: CommissionMonth[] };

/** Group fulfilled orders into the year's months, newest month first. */
export function buildCommissionMonths(
  orders: CommissionOrder[],
  opts: { year: number; ratePct: number; today: string },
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
      const total = r2(list.reduce((s, o) => s + o.netSales, 0));
      return {
        month,
        orders: list.sort((a, b) => b.completed.localeCompare(a.completed) || String(b.num).localeCompare(String(a.num))),
        netSales: total,
        commission: r2((total * opts.ratePct) / 100),
        statementBy: mo === 12 ? commissionDueDate(y + 1, 1) : commissionDueDate(y, mo + 1),
        open: month >= thisMonth,
      };
    });
}
