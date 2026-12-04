import { describe, it, expect } from "vitest";
import { parseSettlementReport } from "../amazonSettlement";
import { amazonEstimateLines, amazonEstimateNote, amazonEstimateRows, amazonPoNum } from "../amazonFishbowlEstimate";
import { SALES_ORDER_IMPORT_HEADER } from "../fishbowlEstimate";

const HEADER =
  "settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tmerchant-order-id\tadjustment-id\tshipment-id\tmarketplace-name\tamount-type\tamount-description\tamount\tfulfillment-id\tposted-date\tposted-date-time\torder-item-code\tmerchant-order-item-id\tmerchant-adjustment-item-id\tsku\tquantity-purchased\tpromotion-id";
const SUMMARY = (total: string) =>
  `27726243701\t2026-10-08 12:40:36 UTC\t2026-10-22 12:40:35 UTC\t2026-10-24 12:40:35 UTC\t${total}\tUSD` + "\t".repeat(18);
const line = (tt: string, at: string, ad: string, amount: string, sku: string, qty: string) =>
  ["27726243701", "", "", "", "", "", tt, "113-1", "113-1", "", "S1", "Amazon.com", at, ad, amount, "AFN", "2026-10-09", "", "", "", "", sku, qty, ""].join("\t");

// 110-00-01: 2 at $24 + 1 at $22 (a price change mid-period); 357000 BL HC Set kit ×1 at $32.
const FILE = [
  HEADER,
  SUMMARY("79.20"),
  line("Order", "ItemPrice", "Principal", "48.00", "110-00-01", "2"),
  line("Order", "ItemFees", "Commission", "-7.20", "110-00-01", "2"),
  line("Order", "ItemPrice", "Principal", "22.00", "110-00-01", "1"),
  line("Order", "ItemPrice", "Principal", "32.00", "357000 BL HC Set", "1"),
  line("Order", "ItemFees", "Commission", "-4.80", "357000 BL HC Set", "1"),
  line("Refund", "ItemPrice", "Principal", "-12.00", "120-00-02", ""),
  line("ServiceFee", "Cost of Advertising", "TransactionTotalAmount", "1.20", "", ""),
].join("\n");

describe("Amazon → Fishbowl estimate", () => {
  const je = parseSettlementReport(FILE);
  const lines = amazonEstimateLines(FILE);

  it("makes one line per SKU and unit price, from the file's order lines only", () => {
    expect(lines).toEqual([
      { sku: "110-00-01", quantity: 2, unitPrice: 24, total: 48 },
      { sku: "110-00-01", quantity: 1, unitPrice: 22, total: 22 },
      { sku: "357000 BL HC Set", quantity: 1, unitPrice: 32, total: 32 },
    ]);
  });

  it("builds an ESTIMATE for AMAZON - CUSTOMER with the agreed fields, totalling Sales", () => {
    const { poNum, rows } = amazonEstimateRows(je, lines, "11/11/2026");
    expect(poNum).toBe("10/08-10/22/2026");
    expect(rows[0]).toEqual([...SALES_ORDER_IMPORT_HEADER]);
    const get = (r: string[], c: string) => r[rows[0].indexOf(c)];
    for (const r of rows.slice(1)) {
      expect(get(r, "Status")).toBe("10");
      expect(get(r, "CustomerName")).toBe("AMAZON - CUSTOMER");
      expect(get(r, "PONum")).toBe("10/08-10/22/2026");
      expect(get(r, "LocationGroupName")).toBe("Amazon Warehouse");
      expect(get(r, "CF-Order Agency")).toBe("NI HOUSE");
      expect(get(r, "CF-Order Rep")).toBe("NOT REP ASSIGNED");
      expect(get(r, "CF-Order Source")).toBe("AMAZON");
      expect(get(r, "CF-Order Agency Code")).toBe("100");
      expect(get(r, "SOItemTypeID")).toBe("10");
    }
    const total = rows.slice(1).reduce((s, r) => s + Number(get(r, "ProductQuantity")) * Number(get(r, "ProductPrice")), 0);
    expect(total).toBe(je.columns.sales);
  });

  it("puts the rest of the journal entry in the note", () => {
    const note = amazonEstimateNote(je);
    expect(note.split("\n")[0]).toBe("AMAZON SETTLEMENT 10/08/2026 to 10/22/2026");
    expect(note).toMatch(/^AMAZON FEES: \(\$12\.00\)$/m);
    expect(note).not.toMatch(/AMAZON AMAZON/);
    expect(note).toMatch(/AMAZON REFUNDED SALES: \(\$12\.00\)/);
    expect(note).toMatch(/AMAZON NET: \$79\.20$/);
    expect(note).not.toMatch(/SALES: \$102/);
  });

  it("refuses lines that don't add up to Sales", () => {
    expect(() => amazonEstimateRows(je, lines.slice(1), "11/11/2026")).toThrow(/not pushing/);
  });

  it("formats the PO the same way the hand-keyed orders do", () => {
    expect(amazonPoNum({ startDate: "2025-12-18", endDate: "2026-01-01" })).toBe("12/18-01/01/2026");
  });
});

describe("Amazon SKU corrections", () => {
  it("books a listing SKU as its Fishbowl part and merges it into an existing line at the same price", async () => {
    const { remapEstimateLines } = await import("../amazonFishbowlEstimate");
    const lines = [
      { sku: "131-00-02", quantity: 2, unitPrice: 15, total: 30 },
      { sku: "BobBut mini LavYan", quantity: 1, unitPrice: 15, total: 15 },
      { sku: "BobBut mini LavYan", quantity: 1, unitPrice: 12, total: 12 },
    ];
    expect(remapEstimateLines(lines, { "BobBut mini LavYan": "131-00-02" })).toEqual([
      { sku: "131-00-02", quantity: 3, unitPrice: 15, total: 45 },
      { sku: "131-00-02", quantity: 1, unitPrice: 12, total: 12 },
    ]);
    expect(remapEstimateLines(lines, {})).toBe(lines);
  });

  const g = (sku: string, at: string, ad: string, cents: number, units?: number) => ({
    column: (ad === "Principal" ? "sales" : "amazonFees") as "sales" | "amazonFees",
    sku,
    transactionType: "Order",
    amountType: at,
    amountDescription: ad,
    count: 1,
    cents,
    ...(units ? { units } : {}),
  });
  // A kit sold twice at $32: $64.00 of sales and $9.61 of fees.
  const GROUPS = [
    g("357000 BL HC Set", "ItemPrice", "Principal", 6400, 2),
    g("357000 BL HC Set", "ItemFees", "Commission", -961),
    g("110-00-01", "ItemPrice", "Principal", 4800, 2),
  ];
  const KIT = [
    { part: "110-00-01", quantity: 2, unitPrice: 20 },
    { part: "120-00-02", quantity: 2, unitPrice: 12 },
  ];

  it("renames a SKU, and puts it back", async () => {
    const { setSkuFix, applySkuMap, cleanSkuMap } = await import("../amazonSettlement");
    const map = setSkuFix(GROUPS, {}, "357000 BL HC Set", "357-00-00");
    expect(map).toEqual({ "357000 BL HC Set": "357-00-00" });
    expect(applySkuMap(GROUPS, map).map((x) => x.sku)).toEqual(["357-00-00", "357-00-00", "110-00-01"]);
    expect(setSkuFix(GROUPS, map, "357000 BL HC Set", null)).toEqual({});
    expect(() => setSkuFix(GROUPS, {}, "not-a-sku", "x")).toThrow(/isn't a SKU/);
    expect(cleanSkuMap({ a: "a", b: " ", c: 3, d: " x ", e: [{ part: "p", quantity: 1.5, unitPrice: 1 }] })).toEqual({ d: "x" });
  });

  it("breaks a kit into lines only when they add up to its Sales", async () => {
    const { setSkuFix } = await import("../amazonSettlement");
    expect(() => setSkuFix(GROUPS, {}, "357000 BL HC Set", [{ part: "110-00-01", quantity: 2, unitPrice: 20 }])).toThrow(
      /add up to \$40\.00 but Amazon's Sales for 357000 BL HC Set is \$64\.00 — \$24\.00 short/,
    );
    expect(() => setSkuFix(GROUPS, {}, "357000 BL HC Set", [{ part: "", quantity: 2, unitPrice: 32 }])).toThrow(/Each line needs/);
    expect(setSkuFix(GROUPS, {}, "357000 BL HC Set", KIT)).toEqual({ "357000 BL HC Set": KIT });
  });

  it("keeps every column tied after a break-up, sharing fees by each line's share of Sales", async () => {
    const { applySkuMap, summarizeBySku } = await import("../amazonSettlement");
    const before = summarizeBySku(GROUPS);
    const after = summarizeBySku(applySkuMap(GROUPS, { "357000 BL HC Set": KIT }));
    const tot = (r: typeof before) => r.rows.reduce((s, x) => s + Math.round(x.total * 100), 0);
    expect(tot(after)).toBe(tot(before));
    const row = (sku: string) => after.rows.find((r) => r.sku === sku)!;
    // 110-00-01: its own 2 units / $48 plus the kit's 2 units / $40; fees 40/64 of -$9.61 = -$6.01 (odd cent to the larger share).
    expect(row("110-00-01").units).toBe(4);
    expect(row("110-00-01").columns.sales).toBe(88);
    expect(row("110-00-01").columns.amazonFees).toBe(-6.01);
    expect(row("120-00-02").columns.sales).toBe(24);
    expect(row("120-00-02").columns.amazonFees).toBe(-3.6);
    expect(after.rows.some((r) => r.sku === "357000 BL HC Set")).toBe(false);
  });

  it("drops a break-up that no longer ties (the file was uploaded again) and leaves the SKU as Amazon sent it", async () => {
    const { applySkuMap, liveSkuMap } = await import("../amazonSettlement");
    const changed = [g("357000 BL HC Set", "ItemPrice", "Principal", 9600, 3), GROUPS[2]];
    expect(liveSkuMap(changed, { "357000 BL HC Set": KIT, gone: "x" })).toEqual({});
    expect(applySkuMap(changed, { "357000 BL HC Set": KIT })).toBe(changed);
  });

  it("puts the break-up's lines on the estimate, total unchanged", async () => {
    const { remapEstimateLines } = await import("../amazonFishbowlEstimate");
    const lines = [
      { sku: "110-00-01", quantity: 2, unitPrice: 24, total: 48 },
      { sku: "357000 BL HC Set", quantity: 2, unitPrice: 32, total: 64 },
    ];
    const out = remapEstimateLines(lines, { "357000 BL HC Set": KIT });
    expect(out).toEqual([
      { sku: "110-00-01", quantity: 2, unitPrice: 24, total: 48 },
      { sku: "110-00-01", quantity: 2, unitPrice: 20, total: 40 },
      { sku: "120-00-02", quantity: 2, unitPrice: 12, total: 24 },
    ]);
    expect(out.reduce((s, l) => s + l.total, 0)).toBe(112);
    // A break-up that doesn't tie to the file is ignored.
    expect(remapEstimateLines(lines, { "357000 BL HC Set": [{ part: "x", quantity: 1, unitPrice: 5 }] })).toEqual(lines);
  });
});
