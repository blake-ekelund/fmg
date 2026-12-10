import { describe, expect, it } from "vitest";
import { buildCommissionMonths, commissionableTotal } from "../commissions";

const line = (totalprice: number, typename: string, productnum = "312-00-02", description = "Lotion") => ({ totalprice, typename, productnum, description });

describe("commissionableTotal", () => {
  it("leaves out shipping, tax and subtotal lines; credits reduce it", () => {
    expect(
      commissionableTotal([
        line(300, "Sale"),
        line(48, "Kit"),
        line(-25, "Credit Return"),
        line(22.5, "Shipping", "SHIPPING", "Shipping"),
        line(323, "Subtotal", "SUBTOTAL", "Subtotal"),
        line(9.1, "Tax"),
      ]),
    ).toBe(323);
  });
});

describe("buildCommissionMonths", () => {
  const o = (num: string, completed: string, sales: number) => ({ num, customerid: "C1", customer: "Shop", completed, sales });
  const months = buildCommissionMonths(
    [o("1", "2026-10-03", 1000), o("2", "2026-10-28", 500), o("3", "2026-11-12", 200), o("4", "2026-12-02", 100), o("5", "2025-12-30", 999)],
    { year: 2026, ratePct: 15, today: "2026-12-09", paidMonths: new Set(["2026-10"]) },
  );
  it("groups by the month completed, newest first, within the year", () => {
    expect(months.map((m) => m.month)).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(months[2]).toMatchObject({ sales: 1500, commission: 225 });
  });
  it("is paid by the 15th of the next month, or the Friday before", () => {
    expect(months[2].payBy).toBe("2026-11-13"); // Nov 15 2026 is a Sunday
    expect(months[0].payBy).toBe("2027-01-15");
  });
  it("tells earning, due and paid apart", () => {
    expect(months.map((m) => m.status)).toEqual(["earning", "due", "paid"]);
  });
  it("shows no commission without a rate", () => {
    expect(buildCommissionMonths([o("1", "2026-10-03", 1000)], { year: 2026, ratePct: null, today: "2026-12-09", paidMonths: new Set() })[0].commission).toBeNull();
  });
});
