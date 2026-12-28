import { describe, expect, it } from "vitest";
import {
  faireBody,
  faireState,
  listingProblems,
  listingWarnings,
  markettimeBody,
  markettimeState,
  markettimeSwitch,
  nameProblem,
  similarListings,
  type ListingSource,
} from "../marketplaceListingRules";

const product = (over: Partial<ListingSource> = {}): ListingSource => ({
  sku: "102-00-02",
  name: "Hand + Face Wash 12oz - Lavender Ylang",
  description: "<p>One.</p><p>Two.</p>",
  short: "Soft.",
  wholesale: 11,
  retail: 24,
  casePack: 6,
  upc: "816141014444",
  photos: 3,
  stock: 40,
  ...over,
});

describe("what counts as live", () => {
  it("MarketTime: available and shown; isPublic is not the switch", () => {
    expect(markettimeState({ isAvailable: true, showOnWebsite: true, isPublic: false })).toBe("live");
    expect(markettimeState({ isAvailable: false, showOnWebsite: true })).toBe("hidden");
    expect(markettimeState({ isAvailable: true, showOnWebsite: false })).toBe("hidden");
    expect(markettimeState({ isAvailable: true, discontinued: true })).toBe("ended");
    for (const recordDeleted of [true, "true", 1, "1"]) expect(markettimeState({ recordDeleted })).toBe("deleted");
    expect(markettimeState(null)).toBe("none");
  });
  it("Faire: published only", () => {
    expect(faireState({ lifecycle_state: "PUBLISHED" })).toBe("live");
    expect(faireState({ lifecycle_state: "DRAFT" })).toBe("hidden");
    expect(faireState({ lifecycle_state: "UNPUBLISHED" })).toBe("hidden");
    expect(faireState({ lifecycle_state: "DELETED" })).toBe("none");
  });
  it("switching on leaves the team's own isPublic alone, unless we hid the item", () => {
    expect(markettimeSwitch({ isAvailable: false, showOnWebsite: true, isPublic: false }, true)).toEqual({ isAvailable: true, showOnWebsite: true });
    expect(markettimeSwitch({ isAvailable: false, showOnWebsite: false, isPublic: false }, true)).toMatchObject({ isPublic: true });
    expect(markettimeState(markettimeSwitch({}, false))).toBe("hidden");
    expect(markettimeState(markettimeSwitch({}, true))).toBe("live");
  });
});

describe("a new listing", () => {
  it("passes a finished product", () => {
    expect(listingProblems("markettime", product())).toEqual([]);
    expect(listingProblems("faire", product())).toEqual([]);
  });
  it("names everything missing at once", () => {
    const out = listingProblems("faire", product({ description: " ", wholesale: null, retail: 0, casePack: null, photos: 0, upc: "816141014445" }));
    expect(out).toHaveLength(6);
  });
  it("refuses a wholesale price at or above retail, and text over the cap", () => {
    expect(listingProblems("faire", product({ wholesale: 24 }))[0]).toContain("below");
    expect(listingProblems("markettime", product({ description: "a".repeat(1001) }))[0]).toContain("1,000");
    expect(listingProblems("faire", product({ description: "a".repeat(1001) }))).toEqual([]);
  });
  it("caps the name on MarketTime only", () => {
    expect(nameProblem("markettime", "a".repeat(50))).toBeNull();
    expect(nameProblem("markettime", "a".repeat(51))).toContain("50");
    expect(nameProblem("faire", "a".repeat(51))).toBeNull();
    expect(nameProblem("faire", "  ")).toBeTruthy();
  });
  it("warns about an older listing, no UPC and no stock count", () => {
    expect(listingWarnings("faire", product({ upc: null, stock: null }), { sku: "100-00-02", title: "Lavender" })).toHaveLength(3);
    expect(listingWarnings("faire", product(), null)).toEqual([]);
  });
  it("is hidden on both sites as sent", () => {
    const mt = markettimeBody(product(), { name: " Wash " }, "M1", "2026-12-16");
    expect(markettimeState(mt)).toBe("hidden");
    expect(mt).toMatchObject({ itemNumber: "102-00-02", name: "Wash", description: "One. Two.", unitPrice: 11, retailPrice: 24, minimumQuantity: 6, quantityIncrement: 6, upc1: "816141014444", qtyAvailable: 40 });
    for (const k of ["recordID", "dateAdded", "dateModified", "userAdded", "userModified", "recordDeleted"]) expect(mt).not.toHaveProperty(k);
    const f = faireBody(product(), { name: "Wash", typeId: "tt_1" }, { sku: "100-00-02", tariffCode: "340130", madeIn: "USA" }, "t");
    expect(faireState(f)).toBe("hidden");
    expect(f).toMatchObject({ unit_multiplier: 6, taxonomy_type: { id: "tt_1" }, made_in_country: "USA", short_description: "Soft." });
    expect((f.variants as unknown[])[0]).toMatchObject({ sku: "102-00-02", gtin: "816141014444", tariff_code: "340130", prices: [{ wholesale_price: { amount_minor: 1100, currency: "USD" } }] });
  });
  it("never sends a made-up stock number", () => {
    expect(markettimeBody(product({ stock: null }), { name: "x" }, "M1", "d")).not.toHaveProperty("qtyAvailable");
    expect((faireBody(product({ stock: null }), { name: "x" }, null, "t").variants as object[])[0]).not.toHaveProperty("available_quantity");
  });
});

describe("finding a similar listing", () => {
  const listed = [
    { sku: "102-00-05", name: "Hand + Face Wash 12oz - Sea Salt", title: "Sea Salt" },
    { sku: "100-00-02", name: "Hand + Face Wash 12oz - Lavender Ylang", title: "Lavender Wash" },
  ];
  it("takes the same product under an older code first", () => {
    expect(similarListings(product(), listed)).toEqual({ older: { sku: "100-00-02", title: "Lavender Wash" }, like: "100-00-02" });
  });
  it("else one of the same family, and never itself", () => {
    expect(similarListings(product({ name: "New" }), listed)).toEqual({ older: null, like: "102-00-05" });
    expect(similarListings({ sku: "900-00-01", name: "New" }, listed)).toEqual({ older: null, like: null });
  });
});
