import { describe, expect, it } from "vitest";
import { needsCount, todayLines, todaySummary, type TodayInput } from "@/lib/todayLines";

const calm: TodayInput = {
  sales: { mtdRevenue: 41200, paceRevenue: 98000, elapsedDays: 12, priorMonthRevenue: 102000, monthName: "December" },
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
    expect(lines[0].text).toBe("$41.2K so far this month, 96% of last December's pace");
    expect(needsCount(lines)).toBe(0);
    expect(todaySummary(lines)).toBe("Sales are on pace. Nothing else needs you today.");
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
    expect(lines[3].text).toBe("Commissions due Tuesday, Dec 15 and 1 Faire payout day to enter in QuickBooks");
    expect(lines[5].text).toBe("1 customer is waiting for a person to reply");
    expect(needsCount(lines)).toBe(7);
    expect(todaySummary(lines)).toBe("Sales are on pace. Start with marketing.");
  });

  it("sales behind pace is worth a look, never a to-do", () => {
    const lines = todayLines({ ...calm, sales: { ...calm.sales, paceRevenue: 60000 } });
    expect(lines[0]).toMatchObject({ state: "watch", count: 0 });
    expect(todaySummary(lines)).toMatch(/^Sales are behind/);
  });

  it("no accounting line for people who don't see accounting", () => {
    expect(todayLines({ ...calm, accounting: null }).map((l) => l.area)).not.toContain("accounting");
  });

  it("the first of the month has no pace yet", () => {
    expect(todayLines({ ...calm, sales: { ...calm.sales, elapsedDays: 0, mtdRevenue: 0 } })[0].text).toBe(
      "A new month: last December brought in $102.0K",
    );
  });
});
