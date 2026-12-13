import { describe, expect, it } from "vitest";
import { arNameKey, parseArAging, pastDue, sumBuckets } from "../arAging";

// The shape QuickBooks' A/R Aging Summary exports: blank spacer columns
// between the figures, the name in the second column, a TOTAL line at the foot.
const SHEET: unknown[][] = [
  [null, null, "Current", null, "1 - 30", null, "31 - 60", null, "61 - 90", null, "> 90", null, "TOTAL"],
  [null, "ADAM'S DRUG STORE", 0, null, 0, null, -741.4, null, 0, null, 0, null, -741.4],
  [null, "CENTRAL MARKET/HEB", 6560.11, null, 157.5, null, -667.7, null, 0, null, -1114.16, null, 4935.75],
  [null, "Chickadees", 248.1, null, 0, null, 161.89, null, 0, null, 0, null, 409.99],
  ["TOTAL", null, 6808.21, null, 157.5, null, -1247.21, null, 0, null, -1114.16, null, 4604.34],
  [null, null, null, null, null, null, null, null, null, null, null, null, null],
];

describe("parseArAging", () => {
  it("reads each customer line and the report's own total", () => {
    const { rows, reportTotal } = parseArAging(SHEET);
    expect(rows.map((r) => r.name)).toEqual(["ADAM'S DRUG STORE", "CENTRAL MARKET/HEB", "Chickadees"]);
    expect(rows[1]).toMatchObject({ current: 6560.11, d1_30: 157.5, d31_60: -667.7, d61_90: 0, d90_plus: -1114.16, total: 4935.75 });
    expect(reportTotal).toBe(4604.34);
    expect(sumBuckets(rows).total).toBe(4604.34);
  });
  it("counts everything but Current as past due", () => {
    expect(pastDue(parseArAging(SHEET).rows[2])).toBe(161.89);
  });
  it("refuses a file that isn't the aging summary", () => {
    expect(() => parseArAging([["Date", "Num", "Amount"], ["1/1/2026", "100", 5]])).toThrow(/A\/R Aging Summary/);
  });
});

describe("a spreadsheet attached to Sage", () => {
  it("reads the report from the text the chat makes of it", async () => {
    const { parseDelimited } = await import("@/lib/imports/engine");
    const csv = [
      ",Current,1 - 30,31 - 60,61 - 90,> 90,TOTAL",
      '"BRICK ALLEY, THE","1,250.00",0.00,0.00,0.00,0.00,"1,250.00"',
      "HONEYCOMB LOFT,0.00,310.50,0.00,0.00,(25.00),285.50",
      'TOTAL,"1,250.00",310.50,0.00,0.00,(25.00),"1,535.50"',
    ].join("\n");
    const { rows, reportTotal } = parseArAging(parseDelimited(csv));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: "BRICK ALLEY, THE", current: 1250, total: 1250 });
    expect(rows[1]).toMatchObject({ d1_30: 310.5, d90_plus: -25, total: 285.5 });
    expect(reportTotal).toBe(1535.5);
  });
});

describe("arNameKey", () => {
  it("ignores case, punctuation and a stray THE", () => {
    expect(arNameKey("BRICK ALLEY, THE")).toBe(arNameKey("The Brick Alley"));
    expect(arNameKey("ANGELA'S FLOWERS & GIFTS")).toBe(arNameKey("Angelas Flowers and Gifts"));
  });
});
