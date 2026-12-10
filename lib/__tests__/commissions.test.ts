import { describe, expect, it } from "vitest";
import { buildCommissionMonths, commissionRatePct, netSales } from "../commissions";

const line = (totalprice: number, typename: string) => ({ totalprice, typename });

describe("netSales", () => {
  it("is the Sale and discount lines only, as the sales report workbook has it", () => {
    expect(
      netSales([
        line(300, "Sale"),
        line(-30, "Discount Percentage"),
        line(-10, "Discount Amount"),
        line(48, "Kit"),
        line(-25, "Credit Return"),
        line(22.5, "Shipping"),
        line(260, "Subtotal"),
        line(9.1, "Tax"),
      ]),
    ).toBe(260);
  });
});

describe("commissionRatePct", () => {
  it("is 15%, and 10% for 111-C", () => {
    expect(commissionRatePct("101")).toBe(15);
    expect(commissionRatePct("111-C")).toBe(10);
  });
});

describe("buildCommissionMonths", () => {
  const o = (num: string, completed: string, sales: number) => ({ num, customerid: "C1", customer: "Shop", po: null, completed, netSales: sales });
  const months = buildCommissionMonths(
    [o("1", "2026-10-03", 1000), o("2", "2026-10-28", 500), o("3", "2026-11-12", 200), o("4", "2026-12-02", 100), o("5", "2025-12-30", 999)],
    { year: 2026, ratePct: 15, today: "2026-12-09" },
  );
  it("groups by the month completed, newest first, within the year", () => {
    expect(months.map((m) => m.month)).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(months[2]).toMatchObject({ netSales: 1500, commission: 225 });
  });
  it("puts the statement on the 15th of the next month, or the Friday before", () => {
    expect(months[2].statementBy).toBe("2026-11-13"); // Nov 15 2026 is a Sunday
    expect(months[0].statementBy).toBe("2027-01-15");
  });
  it("marks only the running month as open", () => {
    expect(months.map((m) => m.open)).toEqual([true, false, false]);
  });
});
