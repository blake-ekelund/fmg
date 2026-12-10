import { describe, expect, it } from "vitest";
import { comparisonFor, monthKeys, monthWindows, presetRange, rangeLabel } from "../../components/sales/cube/periods";

describe("presetRange", () => {
  it("covers whole months ending at the chosen month", () => {
    expect(presetRange("1", 2026, 12)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetRange("3", 2026, 1)).toEqual({ from: "2025-11-01", to: "2026-01-31" });
    expect(presetRange("ytd", 2026, 2)).toEqual({ from: "2026-01-01", to: "2026-02-28" });
  });
});

describe("comparisonFor", () => {
  it("year: the same dates a year earlier", () => {
    expect(comparisonFor({ from: "2026-03-15", to: "2026-04-20" }, "year", "2026-12-10")).toEqual({ from: "2025-03-15", to: "2025-04-20" });
  });
  it("prev: a whole month is compared with the whole month before", () => {
    expect(comparisonFor({ from: "2026-11-01", to: "2026-11-30" }, "prev", "2026-12-10")).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(comparisonFor({ from: "2026-07-01", to: "2026-09-30" }, "prev", "2026-12-10")).toEqual({ from: "2026-04-01", to: "2026-06-30" });
  });
  it("prev: other dates are compared with the same number of days before", () => {
    expect(comparisonFor({ from: "2026-03-15", to: "2026-03-24" }, "prev", "2026-12-10")).toEqual({ from: "2026-03-05", to: "2026-03-14" });
  });
  it("a period still running is compared only up to the matching day", () => {
    expect(comparisonFor({ from: "2026-12-01", to: "2026-12-31" }, "prev", "2026-12-10")).toEqual({ from: "2026-11-01", to: "2026-11-10" });
    expect(comparisonFor({ from: "2026-12-01", to: "2026-12-31" }, "year", "2026-12-10")).toEqual({ from: "2025-12-01", to: "2025-12-10" });
  });
});

describe("month windows", () => {
  it("lists the months a range touches", () => {
    expect(monthKeys({ from: "2026-01-15", to: "2026-03-02" })).toEqual(["2026-01-01", "2026-02-01", "2026-03-01"]);
  });
  it("asks the server for whole months, twelve at most at a time", () => {
    expect(monthWindows({ from: "2026-01-15", to: "2026-03-02" })).toEqual([{ from: "2026-01-01", until: "2026-04-01" }]);
    expect(monthWindows({ from: "2025-01-01", to: "2026-06-30" })).toEqual([
      { from: "2025-01-01", until: "2026-01-01" },
      { from: "2026-01-01", until: "2026-07-01" },
    ]);
  });
});

describe("rangeLabel", () => {
  it("names the year once when both ends share it", () => {
    expect(rangeLabel({ from: "2026-03-01", to: "2026-04-30" })).toBe("Mar 1 – Apr 30, 2026");
    expect(rangeLabel({ from: "2025-12-15", to: "2026-01-14" })).toBe("Dec 15, 2025 – Jan 14, 2026");
  });
});
