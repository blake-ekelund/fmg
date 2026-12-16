import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: {} }));

import { sheetColumns } from "../imports/productSheet";
import { NEW_PRODUCT_FIELDS } from "../imports/newProductRules";
import { adapterFor } from "../imports/adapters";
import { autoMap } from "../imports/engine";

describe("the product details sheet", () => {
  const labels = sheetColumns().map((c) => c.label);
  it("has all the shop text", () => {
    for (const l of ["Short description", "Long description", "Benefits", "Ingredients", "How to use"]) expect(labels).toContain(l);
    expect(labels.some((l) => l.startsWith("Retailer notes"))).toBe(true);
  });
  it("has every field the new product template has, except the ones about copying", () => {
    const keys = new Set(sheetColumns().map((c) => c.key));
    expect(NEW_PRODUCT_FIELDS.filter((f) => !/copy/i.test(f.key) && !keys.has(f.key)).map((f) => f.key)).toEqual([]);
  });
  it("is read back by the products import, one field per column", () => {
    const { mapping } = autoMap(labels, adapterFor("products")!.fields);
    const got = Object.values(mapping).filter(Boolean);
    expect(new Set(got).size).toBe(got.length);
    for (const k of ["part", "barcode", "short_description", "long_description", "benefits", "ingredients_text", "how_to_use"]) expect(got).toContain(k);
  });
});
