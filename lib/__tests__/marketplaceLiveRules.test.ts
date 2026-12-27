import { describe, expect, it } from "vitest";
import { decideLive } from "../marketplaceLiveRules";
import { planLines, type FmgValues, type SiteValues } from "../marketplacePushRules";

const site = (over: Partial<SiteValues> = {}): SiteValues => ({
  description: "Old text.",
  wholesale: 6,
  retail: 12,
  upc: "816141017384",
  sharedBy: 1,
  priceRegions: 1,
  currency: "USD",
  ...over,
});
const fmg = (over: Partial<FmgValues> = {}): FmgValues => ({ description: "Old text.", wholesale: 6, retail: 12, upc: "816141017384", ...over });
const lines = (f: Partial<FmgValues> = {}, s: Partial<SiteValues> = {}) => planLines("markettime", fmg(f), site(s));

describe("live updates", () => {
  it("sends nothing for a field nobody has pushed by hand", () => {
    const d = decideLive("MarketTime", lines({ description: "New text.", retail: 13 }), []);
    expect(d).toEqual({ send: [], holds: [], settled: [] });
  });

  it("sends a live field that changed in FMG, and only that one", () => {
    const d = decideLive("MarketTime", lines({ description: "New text.", retail: 13 }), [{ field: "description", lastValue: "Old text." }]);
    expect(d.send).toEqual(["description"]);
    expect(d.holds).toEqual([]);
  });

  it("leaves a live field alone when it already matches", () => {
    const d = decideLive("MarketTime", lines(), [{ field: "description", lastValue: "Old text." }, { field: "retail", lastValue: 12 }]);
    expect(d.send).toEqual([]);
    expect(d.settled).toEqual(["description", "retail"]);
  });

  it("holds instead of overwriting an edit made on the site", () => {
    const d = decideLive("MarketTime", lines({ description: "New text." }, { description: "Edited on the site." }), [{ field: "description", lastValue: "Old text." }]);
    expect(d.send).toEqual([]);
    expect(d.holds[0].field).toBe("description");
    expect(d.holds[0].reason).toMatch(/changed this on MarketTime/);
  });

  it("holds a big price jump for a person", () => {
    const d = decideLive("MarketTime", lines({ retail: 24 }), [{ field: "retail", lastValue: 12 }]);
    expect(d.send).toEqual([]);
    expect(d.holds.map((h) => h.field)).toEqual(["retail"]);
  });

  it("sends a small price change", () => {
    const d = decideLive("MarketTime", lines({ retail: 13 }), [{ field: "retail", lastValue: 12 }]);
    expect(d.send).toEqual(["retail"]);
  });

  it("holds what the push rules block, with their reason", () => {
    const d = decideLive("MarketTime", lines({ description: "x".repeat(1001) }), [{ field: "description", lastValue: "Old text." }]);
    expect(d.send).toEqual([]);
    expect(d.holds[0].reason).toMatch(/1,000/);
    const bad = decideLive("MarketTime", lines({ upc: "12-34" }), [{ field: "upc", lastValue: "816141017384" }]);
    expect(bad.holds.map((h) => h.field)).toEqual(["upc"]);
  });

  it("holds prices that would leave wholesale at or above retail, but still sends the description", () => {
    const d = decideLive("MarketTime", lines({ description: "New text.", wholesale: 7.5, retail: 12 }, { retail: 7 }), [
      { field: "description", lastValue: "Old text." },
      { field: "wholesale", lastValue: 6 },
    ]);
    expect(d.send).toEqual(["description"]);
    expect(d.holds.map((h) => h.field)).toEqual(["wholesale"]);
    expect(d.holds[0].reason).toMatch(/below retail/);
  });

  it("ignores a live field the site has no line for", () => {
    const noUpc = lines({ upc: "816141018732" }).filter((l) => l.field !== "upc");
    expect(decideLive("MarketTime", noUpc, [{ field: "upc", lastValue: "816141017384" }])).toEqual({ send: [], holds: [], settled: [] });
  });
});
