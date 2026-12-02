/**
 * The dashboard's Today view: one line per area the owner looks after, always
 * in the same order, each either all set or saying what is waiting. Pure, so
 * the wording can be tested; components/dashboard/TodayView.tsx draws it.
 */

export type TodayArea = "sales" | "marketing" | "approvals" | "accounting" | "inventory" | "service";

export type TodayLine = {
  area: TodayArea;
  label: string;
  /** "needs": something waits on her. "watch": worth a look, nothing to do. */
  state: "ok" | "needs" | "watch";
  text: string;
  /** How many things it counts toward "N things need you". */
  count: number;
};

export type TodayInput = {
  sales: { mtdRevenue: number; paceRevenue: number; elapsedDays: number; priorMonthRevenue: number | null; monthName: string };
  marketing: { postsToApprove: number; planToApprove: string | null };
  approvals: { shops: number; reviews: number; refunds: number };
  /** Null for people who don't see accounting. */
  accounting: { commissionsDue: string | null; amazonDue: number; faireDays: number } | null;
  inventory: { runningLow: number };
  service: { waiting: number };
};

const money = (n: number) =>
  n >= 10000 ? `$${(n / 1000).toFixed(1)}K` : `$${Math.round(n).toLocaleString("en-US")}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const list = (parts: string[]) =>
  parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/** "Monday, Dec 15" from yyyy-mm-dd. */
export function dayText(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

export function todayLines(i: TodayInput): TodayLine[] {
  const lines: TodayLine[] = [];

  // Sales: never a to-do, only a read.
  const s = i.sales;
  const share = s.priorMonthRevenue && s.elapsedDays > 0 ? Math.round((s.paceRevenue / s.priorMonthRevenue) * 100) : null;
  lines.push({
    area: "sales",
    label: "Sales",
    state: share != null && share < 85 ? "watch" : "ok",
    count: 0,
    text:
      s.elapsedDays === 0
        ? `A new month: last ${s.monthName} brought in ${s.priorMonthRevenue ? money(s.priorMonthRevenue) : "nothing yet"}`
        : `${money(s.mtdRevenue)} so far this month${share != null ? `, ${share}% of last ${s.monthName}'s pace` : ""}`,
  });

  const m = i.marketing;
  const mParts = [
    m.postsToApprove ? `${plural(m.postsToApprove, "post goes", "posts go")} out soon and ${m.postsToApprove === 1 ? "needs" : "need"} your OK` : "",
    m.planToApprove ? `${m.planToApprove}'s plan is ready for your OK` : "",
  ].filter(Boolean);
  lines.push({
    area: "marketing",
    label: "Marketing",
    state: mParts.length ? "needs" : "ok",
    count: (m.postsToApprove ? 1 : 0) + (m.planToApprove ? 1 : 0),
    text: mParts.length ? mParts.join("; ") : "Nothing to approve before the next posts go out",
  });

  const a = i.approvals;
  const aParts = [
    a.shops ? `${plural(a.shops, "new shop wants", "new shops want")} to carry us` : "",
    a.reviews ? plural(a.reviews, "review to publish", "reviews to publish") : "",
    a.refunds ? plural(a.refunds, "customer refund or credit", "customer refunds or credits") : "",
  ].filter(Boolean);
  lines.push({
    area: "approvals",
    label: "Approvals",
    state: aParts.length ? "needs" : "ok",
    count: aParts.length,
    text: aParts.length ? list(aParts) : "Nothing waiting for your approval",
  });

  if (i.accounting) {
    const c = i.accounting;
    const cParts = [
      c.commissionsDue ? `Commissions due ${dayText(c.commissionsDue)}` : "",
      c.amazonDue ? plural(c.amazonDue, "Amazon payout to enter", "Amazon payouts to enter") : "",
      c.faireDays ? plural(c.faireDays, "Faire payout day to enter in QuickBooks", "Faire payout days to enter in QuickBooks") : "",
    ].filter(Boolean);
    lines.push({
      area: "accounting",
      label: "Accounting",
      state: cParts.length ? "needs" : "ok",
      count: cParts.length,
      text: cParts.length ? list(cParts).replace(/^./, (x) => x.toUpperCase()) : "Nothing due",
    });
  }

  lines.push({
    area: "inventory",
    label: "Inventory",
    state: i.inventory.runningLow ? "needs" : "ok",
    count: i.inventory.runningLow ? 1 : 0,
    text: i.inventory.runningLow
      ? `${plural(i.inventory.runningLow, "product is", "products are")} running low (under 6 weeks of stock)`
      : "Nothing running low",
  });

  lines.push({
    area: "service",
    label: "Customer service",
    state: i.service.waiting ? "needs" : "ok",
    count: i.service.waiting ? 1 : 0,
    text: i.service.waiting
      ? `${plural(i.service.waiting, "customer is", "customers are")} waiting for a person to reply`
      : "Nobody waiting on a reply",
  });

  return lines;
}

/** One or two sentences at the top: the sales read, then where to start. The
 *  lines below say the rest; repeating them here only adds reading. */
export function todaySummary(lines: TodayLine[]): string {
  const sales = lines.find((l) => l.area === "sales");
  const rest = lines.filter((l) => l.state === "needs");
  const lead =
    sales?.state === "watch"
      ? "Sales are behind last year's pace this month."
      : sales && /\d+%/.test(sales.text)
        ? "Sales are on pace."
        : "";
  if (!rest.length) return `${lead} Nothing else needs you today.`.trim();
  return `${lead} Start with ${rest[0].label.toLowerCase()}.`.trim();
}

export const needsCount = (lines: TodayLine[]) => lines.reduce((n, l) => n + l.count, 0);
