import { describe, it, expect } from "vitest";
import { buildJournalEntry, depositSheet, jeTotals, journalLines } from "../faireJournal";
import type { FairePayout } from "../fairePayouts";

const payout = (date: string, cols: Partial<FairePayout["columns"]>, net: number, orders = 1): FairePayout => ({
  date,
  // All of the day's sales sit on its first order; the rest are zero.
  orders: Array.from({ length: orders }, (_, i) => ({
    displayId: `${date}-${i}`,
    retailer: `Shop ${date}-${i}`,
    columns: { grossSales: i === 0 ? (cols.grossSales ?? 0) : 0 },
  })) as FairePayout["orders"],
  columns: {
    grossSales: 0,
    brandDiscounts: 0,
    commission: 0,
    processingFees: 0,
    shippingReimbursed: 0,
    shippingSubsidy: 0,
    other: 0,
    ...cols,
  },
  net,
  units: 0,
});

describe("Faire journal entry", () => {
  it("debits the bank and fees, credits sales and shipping reimbursed, and balances", () => {
    const lines = journalLines(
      { grossSales: 162.17, brandDiscounts: 0, commission: -24.33, processingFees: -4.19, shippingReimbursed: 20.76, shippingSubsidy: 0, other: 0 },
      154.41,
    );
    expect(lines.map((l) => [l.account.number, l.debit, l.credit])).toEqual([
      ["12000", 154.41, 0],
      ["40000", 0, 162.17],
      ["60030", 24.33, 0],
      ["65210", 4.19, 0],
      ["40300", 0, 20.76],
    ]);
    expect(jeTotals(lines)).toEqual({ debit: 182.93, credit: 182.93 });
  });

  it("puts a positive Other on the credit side and a negative one on the debit side", () => {
    const pos = journalLines({ grossSales: 100, brandDiscounts: 0, commission: 0, processingFees: 0, shippingReimbursed: 0, shippingSubsidy: 0, other: 2 }, 102);
    const neg = journalLines({ grossSales: 100, brandDiscounts: 0, commission: 0, processingFees: 0, shippingReimbursed: 0, shippingSubsidy: 0, other: -2 }, 98);
    expect(pos.find((l) => l.key === "other")).toMatchObject({ debit: 0, credit: 2 });
    expect(neg.find((l) => l.key === "other")).toMatchObject({ debit: 2, credit: 0 });
  });

  it("combines several payouts into one balanced entry dated on the latest", () => {
    const je = buildJournalEntry([
      payout("2026-11-06", { grossSales: 1454.22, brandDiscounts: -10.65, commission: -133.35, processingFees: -36.45, shippingReimbursed: 145.36, shippingSubsidy: -63.13 }, 1356.0, 6),
      payout("2026-11-10", { grossSales: 472, processingFees: -12.22, shippingReimbursed: 92.63, shippingSubsidy: -31.98 }, 520.43, 3),
    ]);
    expect(je.date).toBe("2026-11-10");
    expect(je.payoutDates).toEqual(["2026-11-06", "2026-11-10"]);
    expect(je.net).toBe(1876.43);
    expect(je.memo).toBe("Faire deposit 2026-11-06 to 2026-11-10 — 9 customer payments");
    const t = jeTotals(je.lines);
    expect(t.debit).toBe(t.credit);
  });

  it("credits each customer's Accounts Receivable instead of Gross Sales", () => {
    const je = buildJournalEntry([
      payout("2026-11-06", { grossSales: 100, commission: -15 }, 85),
      payout("2026-11-10", { grossSales: 200, commission: -30 }, 170),
    ]);
    expect(je.lines.some((l) => /Gross Sales/.test(l.account.name))).toBe(false);
    expect(je.lines.filter((l) => l.account.name === "Accounts Receivable").map((l) => [l.name, l.order, l.credit])).toEqual([
      ["Shop 2026-11-06-0", "2026-11-06-0", 100],
      ["Shop 2026-11-10-0", "2026-11-10-0", 200],
    ]);
    const t = jeTotals(je.lines);
    expect(t).toEqual({ debit: 300, credit: 300 });
  });

  it("credits A/R for the Fishbowl invoice total and books the freight difference", () => {
    const cols = { brandDiscounts: 0, processingFees: 0, shippingSubsidy: 0, other: 0 };
    const lines = journalLines({ grossSales: 400, shippingReimbursed: 40, commission: -60, ...cols }, 380, [
      // Invoice has $10.45 freight, Faire reimbursed $24.45.
      {
        displayId: "A",
        retailer: "Faire name",
        columns: { grossSales: 250, shippingReimbursed: 24.45, commission: -37.5, ...cols },
        invoice: { total: 260.45, soNums: ["24192"], customer: "LITTLE EGG HARBOR SOAP" },
      },
      // Never reached Fishbowl: Faire's own figures are used.
      { displayId: "B", retailer: "Shop B", columns: { grossSales: 150, shippingReimbursed: 15.55, commission: -22.5, ...cols }, invoice: null },
    ]);
    expect(lines.map((l) => [l.account.name, l.name ?? "", l.debit, l.credit])).toEqual([
      ["Undeposited Funds", "", 380, 0],
      ["Accounts Receivable", "LITTLE EGG HARBOR SOAP", 0, 260.45],
      ["Accounts Receivable", "Shop B", 0, 165.55],
      ["Gross Sales:Freight Revenue", "", 0, 14],
      ["Commissions:Faire Commissions", "", 60, 0],
    ]);
    expect(lines[1].description).toBe("Faire order A · SO 24192");
    expect(lines[2].description).toMatch(/no Fishbowl invoice found/);
    expect(jeTotals(lines)).toEqual({ debit: 440, credit: 440 });
  });

  it("lays an entry out as payments to receive plus a deposit that equals what Faire sent", () => {
    const cols = { brandDiscounts: 0, processingFees: 0, shippingSubsidy: 0, other: 0 };
    const order = (displayId: string, retailer: string, grossSales: number, ship: number, invoice: unknown) =>
      ({ displayId, retailer, payoutDate: "2026-12-04", columns: { grossSales, shippingReimbursed: ship, commission: 0, ...cols }, invoice }) as never;
    const sheet = depositSheet({
      columns: { grossSales: 400, shippingReimbursed: 40, commission: -60, processingFees: -11.6, brandDiscounts: 0, shippingSubsidy: 0, other: 0 },
      net: 368.4,
      payouts: [
        {
          date: "2026-12-04",
          orders: [
            order("A", "Faire name", 250, 24.45, { total: 260.45, soNums: ["24192"], customer: "LITTLE EGG HARBOR SOAP" }),
            order("B", "Shop B", 150, 15.55, null),
          ],
        } as never,
      ],
    });
    expect(sheet.receipts.map((r) => [r.customer, r.soNums.join(), r.amount, r.invoiceFound])).toEqual([
      ["LITTLE EGG HARBOR SOAP", "24192", 260.45, true],
      ["Shop B", "", 165.55, false],
    ]);
    expect(sheet.received).toBe(426);
    expect(sheet.lines.map((l) => [l.account.number, l.amount])).toEqual([
      ["40300", 14],
      ["60030", -60],
      ["65210", -11.6],
    ]);
    expect(sheet.deposit).toBe(368.4);
  });

  it("refuses an empty selection", () => {
    expect(() => buildJournalEntry([])).toThrow(/at least one/);
  });
});
