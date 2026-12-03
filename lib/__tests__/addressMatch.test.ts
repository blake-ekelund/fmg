import { describe, expect, it } from "vitest";
import { sameStreet, streetKey, zip5 } from "../addressMatch";

describe("streetKey", () => {
  it("folds directions and suffixes and drops unit designators", () => {
    expect(streetKey("21044 East Aquarius Ct, Suite 4")).toEqual({ number: "21044", words: ["E", "AQUARIUS", "CT"] });
    expect(streetKey("PO Box 12")).toBeNull();
    expect(streetKey("")).toBeNull();
  });
});

describe("sameStreet", () => {
  it("matches the same door written differently", () => {
    expect(sameStreet("21044 EAST AQUARIUS", "21044 E Aquarius")).toBe(true);
    expect(sameStreet("21044 E. Aquarius Ct.", "21044 EAST AQUARIUS")).toBe(true);
    expect(sameStreet("100 Main Street Ste 2", "100 MAIN ST")).toBe(true);
  });
  it("does not match a different number or street", () => {
    expect(sameStreet("21045 E Aquarius", "21044 E Aquarius")).toBe(false);
    expect(sameStreet("100 Main St", "100 Maine St")).toBe(false);
    expect(sameStreet("100 N", "100 S")).toBe(false);
  });
});

describe("zip5", () => {
  it("keeps the first five digits", () => {
    expect(zip5("85142-1234")).toBe("85142");
    expect(zip5(null)).toBe("");
  });
});
