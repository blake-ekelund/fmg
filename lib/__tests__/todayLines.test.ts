import { describe, expect, it } from "vitest";
import { needsCount, todayLines, todaySummary, type TodayInput } from "@/lib/todayLines";

const calm: TodayInput = {
  sales: { wholesale: 820000, wholesalePrior: 760000, d2c: 420000, d2cPrior: 400000, through: "Dec 2" },
  marketing: { postsToApprove: 0, planToApprove: null },
  approvals: { shops: 0, reviews: 0, refunds: 0 },
  accounting: { commissionsDue: null, amazonDue: 0, faireDays: 0 },
  inventory: { runningLow: 0 },
  service: { waiting: 0 },
};

describe("the Today view", () => {
  it("a quiet day: six lines, all set, nothing counted", () => {
    const lines = todayLines(calm);
    expect(lines.map((l) => l.label)).toEqual(["Sales", "Marketing", "Approvals", "Accounting", "Inventory", "Customer service"]);
    expect(lines.every((l) => l.state === "ok")).toBe(true);
    expect(lines[0].text).toBe("$1.24M this year through Dec 2, up 7% on last year");
    expect(lines[0].split).toEqual([
      { label: "Wholesale", value: "$820.0K", change: 8 },
      { label: "D2C", value: "$420.0K", change: 5 },
    ]);
    expect(lines[0].link).toBeUndefined();
    expect(needsCount(lines)).toBe(0);
    expect(todaySummary(lines)).toBe("Sales are ahead of last year. Nothing else needs you today.");
  });

  it("counts each thing waiting, and says it plainly", () => {
    const lines = todayLines({
      ...calm,
      marketing: { postsToApprove: 2, planToApprove: "January" },
      approvals: { shops: 1, reviews: 3, refunds: 0 },
      accounting: { commissionsDue: "2026-12-15", amazonDue: 0, faireDays: 1 },
      service: { waiting: 1 },
    });
    expect(lines[1].text).toBe("2 posts go out soon and need your OK; January's plan is ready for your OK");
    expect(lines[2].text).toBe("1 new shop wants to carry us and 3 reviews to publish");
    expect(lines[3].text).toBe("Commissions due Tuesday, Dec 15 and 1 Faire payment to enter in QuickBooks");
    expect(lines[5].text).toBe("1 customer is waiting for a person to reply");
    expect(needsCount(lines)).toBe(7);
    expect(todaySummary(lines)).toBe("Sales are ahead of last year. Start with marketing.");
  });

  it("a channel behind is worth a look, never a to-do, and the button goes to it", () => {
    // The year is up overall, but D2C is down 15%.
    const lines = todayLines({ ...calm, sales: { ...calm.sales, d2c: 340000 } });
    expect(lines[0]).toMatchObject({ state: "watch", count: 0 });
    expect(lines[0].split?.[1]).toEqual({ label: "D2C", value: "$340.0K", change: -15 });
    expect(lines[0].link).toEqual({ href: "/sales?channel=d2c", label: "Why is D2C down?" });
    expect(todaySummary(lines)).toMatch(/^Sales are behind/);
  });

  it("the year down a little overall points at the channel furthest behind", () => {
    const lines = todayLines({ ...calm, sales: { ...calm.sales, wholesale: 600000 } });
    expect(lines[0].text).toBe("$1.02M this year through Dec 2, down 12% on last year");
    expect(lines[0].link).toEqual({ href: "/sales?channel=wholesale", label: "Why is wholesale down?" });
  });

  it("no accounting line for people who don't see accounting", () => {
    expect(todayLines({ ...calm, accounting: null }).map((l) => l.area)).not.toContain("accounting");
  });

  it("no last year to compare against says only the figure", () => {
    const lines = todayLines({ ...calm, sales: { wholesale: 5000, wholesalePrior: 0, d2c: 0, d2cPrior: 0, through: "Jan 1" } });
    expect(lines[0].text).toBe("$5,000 this year through Jan 1");
    expect(lines[0].state).toBe("ok");
    expect(lines[0].split?.[0].change).toBeNull();
  });
});
