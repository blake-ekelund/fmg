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
  /** Sales only: each channel's figure and its change on last year. */
  split?: SalesSplit[];
  /** Where the line's button goes, when it isn't the area's usual page. */
  link?: { href: string; label: string };
};

export type SalesSplit = { label: string; value: string; change: number | null };

/** Year to date per channel, with last year to the same day. */
export type SalesYtd = {
  wholesale: number;
  wholesalePrior: number;
  d2c: number;
  d2cPrior: number;
  /** "Dec 2": the day the year-to-date runs through. */
  through: string;
};

export type TodayInput = {
  sales: SalesYtd;
  marketing: { postsToApprove: number; planToApprove: string | null };
  approvals: { shops: number; reviews: number; refunds: number };
  /** Null for people who don't see accounting. */
  accounting: { commissionsDue: string | null; amazonDue: number; faireDays: number } | null;
  inventory: { runningLow: number };
  service: { waiting: number };
};

const money = (n: number) =>
  n >= 1_000_000
    ? `$${(n / 1_000_000).toFixed(2)}M`
    : n >= 10000
      ? `$${(n / 1000).toFixed(1)}K`
      : `$${Math.round(n).toLocaleString("en-US")}`;

/** Whole-percent change on last year, or null when there's nothing to compare. */
export function yoy(now: number, prior: number): number | null {
  return prior > 0 ? Math.round(((now - prior) / prior) * 100) : null;
}
const changeText = (c: number | null) => (c == null ? "" : c === 0 ? "level with last year" : `${c > 0 ? "up" : "down"} ${Math.abs(c)}% on last year`);

/** Behind enough to be worth a look: the year down 5%, or a channel down 10%. */
const BEHIND_TOTAL = -5;
const BEHIND_CHANNEL = -10;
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

  // Sales: never a to-do, only a read. The year so far, then each channel,
  // each against last year to the same day. The button goes to whichever
  // channel is furthest behind, since that's where the question is.
  const s = i.sales;
  const total = s.wholesale + s.d2c;
  const totalChange = yoy(total, s.wholesalePrior + s.d2cPrior);
  const channels = [
    { label: "Wholesale", value: s.wholesale, change: yoy(s.wholesale, s.wholesalePrior), href: "/sales?channel=wholesale" },
    { label: "D2C", value: s.d2c, change: yoy(s.d2c, s.d2cPrior), href: "/sales?channel=d2c" },
  ];
  const worst = channels
    .filter((c) => c.change != null && c.change <= BEHIND_CHANNEL)
    .sort((a, b) => (a.change ?? 0) - (b.change ?? 0))[0];
  const behind = (totalChange != null && totalChange <= BEHIND_TOTAL) || !!worst;
  lines.push({
    area: "sales",
    label: "Sales",
    state: behind ? "watch" : "ok",
    count: 0,
    text: `${money(total)} this year through ${s.through}${totalChange != null ? `, ${changeText(totalChange)}` : ""}`,
    split: channels.map((c) => ({ label: c.label, value: money(c.value), change: c.change })),
    link: worst ? { href: worst.href, label: `Why is ${worst.label === "D2C" ? "D2C" : "wholesale"} down?` } : undefined,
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
      c.faireDays ? plural(c.faireDays, "Faire payment to enter in QuickBooks", "Faire payments to enter in QuickBooks") : "",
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
      ? "Sales are behind last year."
      : sales && / up \d+%/.test(sales.text)
        ? "Sales are ahead of last year."
        : sales && /level with/.test(sales.text)
          ? "Sales are level with last year."
          : "";
  if (!rest.length) return `${lead} Nothing else needs you today.`.trim();
  return `${lead} Start with ${rest[0].label.toLowerCase()}.`.trim();
}

export const needsCount = (lines: TodayLine[]) => lines.reduce((n, l) => n + l.count, 0);
