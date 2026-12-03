import { describe, expect, it } from "vitest";
import { prebookOrderItems, prebookRef, type PrebookRequest } from "../storefrontPrebooking";
import { estimateRowsForOrder, SALES_ORDER_IMPORT_HEADER } from "../fishbowlEstimate";

const col = (name: string) => SALES_ORDER_IMPORT_HEADER.indexOf(name as never);
import { isImportedOrder, orderRef, orderSource, type StorefrontOrder } from "../storefrontOrder";

const prebook = (over: Record<string, unknown> = {}): PrebookRequest =>
  ({
    id: "3f9a12c0-1111-2222-3333-444455556666",
    created_at: "2026-12-01T15:00:00Z",
    store: "sassy",
    profile_id: null,
    business_name: "Gruene General",
    contact_name: "Pat Buyer",
    email: "pat@example.com",
    phone: null,
    notes: null,
    status: "new",
    hand_creme_cases_total: 0,
    hand_creme_units_total: 0,
    gift_sets_qty: 0,
    hand_creme_display_qty: 0,
    lip_butter_qty: 0,
    ...over,
  }) as PrebookRequest;

describe("prebookOrderItems", () => {
  it("sends Fishbowl eaches, not case packs (SO 24511 convention)", () => {
    const items = prebookOrderItems(
      prebook({ hc_ho_ho_glow: 2, gs_holly_dazed: 1, lb_sleigh_all_day: 3, hand_creme_display_qty: 1 }),
    );
    const byPart = Object.fromEntries(items.map((i) => [i.part, i]));
    expect(byPart["124-00-01"]).toMatchObject({ quantity: 12, price: 5, total: 60, form: "2 cases of 6" });
    expect(byPart["411-00-02"]).toMatchObject({ quantity: 4, price: 14, total: 56 });
    expect(byPart["224-00-07"]).toMatchObject({ quantity: 18, price: 3, total: 54 });
    expect(byPart["512-01-99"]).toMatchObject({ quantity: 1, price: 220 });
    expect(items.map((i) => i.line_no)).toEqual([1, 2, 3, 4]);
  });

  it("is empty when nothing was reserved", () => {
    expect(prebookOrderItems(prebook())).toEqual([]);
  });
});

describe("prebook orders", () => {
  const order: StorefrontOrder = {
    id: "o1",
    created_at: "2026-12-01T15:00:00Z",
    source: "prebook",
    store: "prebook",
    channel: "wholesale",
    external_ref: prebookRef("3f9a12c0-1111-2222-3333-444455556666"),
    business_name: "Gruene General",
    contact_name: "Pat Buyer",
    items: prebookOrderItems(prebook({ hc_ho_ho_glow: 1 })),
    fishbowl_customer: "GRUENE GENERAL",
  };

  it("gets a -PREBOOK ref and counts as an imported order", () => {
    expect(order.external_ref).toBe("3F9A12C0");
    expect(orderRef(order)).toBe("3F9A12C0-PREBOOK");
    expect(orderSource(order)).toBe("prebook");
    expect(isImportedOrder(order)).toBe(true);
    expect(isImportedOrder({ source: "storefront" })).toBe(false);
  });

  it("books like a marketplace order: tax None, Subtotal line, no Shipping line", () => {
    const { poNum, rows } = estimateRowsForOrder(order, "GRUENE GENERAL");
    expect(poNum).toBe("3F9A12C0-PREBOOK");
    expect(rows[1][col("TaxRateName")]).toBe("None");
    const lines = rows.slice(2);
    expect(lines.some((r) => r[col("ProductDescription")] === "Subtotal")).toBe(true);
    expect(lines.some((r) => r[col("ProductNumber")] === "Shipping")).toBe(false);
  });
});
