import { describe, expect, it } from "vitest";
import { AREAS, OTHER_AREA, areaOf, changeSummary, changedFields, fieldName, headline, showValue, tablesIn } from "../activityLabels";

describe("activity log wording", () => {
  it("names the area and the record", () => {
    expect(areaOf("inventory_products")).toBe("Products");
    expect(areaOf("some_new_table")).toBe(OTHER_AREA);
    expect(headline({ action: "update", table_name: "inventory_products" })).toBe("Edited product");
    expect(headline({ action: "delete", table_name: "some_new_table" })).toBe("Deleted some new table");
  });

  it("lists an area's tables, and leaves the known ones out of the rest", () => {
    expect(tablesIn("Orders").only).toContain("orders");
    expect(tablesIn(OTHER_AREA).except).toContain("orders");
    expect(AREAS[AREAS.length - 1]).toBe(OTHER_AREA);
  });

  it("puts field names and values in plain words", () => {
    expect(fieldName("case_pack")).toBe("Case pack");
    expect(fieldName("msrp")).toBe("Retail price (MSRP)");
    expect(showValue("msrp", 12)).toBe("$12.00");
    expect(showValue("case_pack", 12)).toBe("12");
    expect(showValue("price_cents", 1200)).toBe("1,200");
    expect(showValue("active", false)).toBe("No");
    expect(showValue("notes", null)).toBe("empty");
    expect(showValue("long_description", "<p>Soft &amp; calm.</p>")).toBe("Soft & calm.");
    expect(showValue("notes", "abcdefghij", 5)).toBe("abcd…");
  });

  it("summarises an edit with its first field and a count of the rest", () => {
    const r = { action: "update" as const, before: { msrp: 12, case_pack: 6 }, after: { msrp: 13, case_pack: 12 } };
    expect(changeSummary(r)).toBe("Retail price (MSRP): $12.00 → $13.00, and 1 more");
    expect(changedFields(r)).toEqual([
      ["msrp", 12, 13],
      ["case_pack", 6, 12],
    ]);
  });

  it("shows only the filled-in fields of an added or deleted record", () => {
    const added = { action: "insert" as const, before: null, after: { id: 4, title: "Call Faire", notes: null, created_at: "2026-12-04T10:00:00Z" } };
    expect(changedFields(added)).toEqual([["title", undefined, "Call Faire"]]);
    expect(changeSummary(added)).toBe("1 field");
    const gone = { action: "delete" as const, before: { id: 4, title: "Call Faire" }, after: null };
    expect(changedFields(gone)).toEqual([["title", "Call Faire", undefined]]);
  });
});
