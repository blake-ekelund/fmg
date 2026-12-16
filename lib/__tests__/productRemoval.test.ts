import { beforeEach, describe, expect, it, vi } from "vitest";

type Rec = Record<string, unknown>;
/** A pretend MarketTime, Faire and database, recording every write. */
const w = vi.hoisted(() => ({
  calls: [] as unknown[][],
  mt: [] as Record<string, unknown>[],
  faire: [] as Record<string, unknown>[],
  stock: {} as Record<string, { onHand: number; committed: number; available: number }>,
  bundles: [] as Record<string, unknown>[],
  faireDown: false,
  faireRefuses: false,
}));

vi.mock("@/lib/supabaseServer", () => {
  const from = (table: string) => {
    let op = "select";
    const q: Rec = {};
    for (const k of ["eq", "neq", "in", "is", "contains", "limit", "order", "single", "maybeSingle"]) q[k] = () => q;
    q.select = () => q;
    for (const k of ["update", "insert", "upsert", "delete"]) q[k] = () => ((op = k), w.calls.push(["db", k, table]), q);
    q.then = (ok: (v: unknown) => void) => ok({ data: table === "storefront_bundles" ? w.bundles : table === "inventory_products" ? (op === "update" ? [{ part: "A" }] : { part: "A" }) : table === "marketplace_push_log" ? { id: "log" } : [], error: null });
    return q;
  };
  return { supabaseServer: { from } };
});
vi.mock("@/lib/marketplacePush", () => ({ startLog: async () => "log", finishLog: async (_: string, p: Rec) => w.calls.push(["log", p.status]) }));
vi.mock("@/lib/imports/newProducts", () => ({ dropProduct: async (p: string) => w.calls.push(["drop", p]) }));
vi.mock("@/lib/images/registry", () => ({ metaKey: (_: string, p: string) => p, PRODUCT_BUCKET: "media-kit" }));
vi.mock("@/lib/marketplaceImageSet", () => ({}));
vi.mock("@/lib/marketplaceImageSetMt", () => ({}));
vi.mock("@/lib/marketplaceLiveStore", () => ({}));
vi.mock("@/lib/markettime", () => ({ markettimeIdentity: () => null }));
vi.mock("@/lib/marketplaceCompare", () => ({
  forgetMarketplaceCompare: () => undefined,
  faireHitsBySku: (ps: Rec[]) => {
    const m = new Map<string, unknown[]>();
    for (const product of ps) if (product.lifecycle_state !== "DELETED") for (const variant of product.variants as Rec[]) m.set(String(variant.sku), [...(m.get(String(variant.sku)) ?? []), { product, variant }]);
    return m;
  },
}));
vi.mock("@/lib/markettimeInventory", () => ({
  markettimeInventoryConfigured: () => true,
  listAllMarketTimeItems: async () => w.mt.map((i) => ({ ...i })),
  getMarketTimeItem: async (id: number) => w.mt.find((i) => i.recordID === id) ?? null,
  putMarketTimeItem: async (item: Rec, c: Rec) => (w.calls.push(["mt", item.recordID, c]), void Object.assign(w.mt.find((i) => i.recordID === item.recordID)!, c)),
}));
vi.mock("@/lib/faireInventory", () => ({
  faireInventoryConfigured: () => true,
  listFaireProductsRaw: async () => {
    if (w.faireDown) throw new Error("503");
    return w.faire;
  },
  getFaireProductRaw: async (id: string) => w.faire.find((p) => p.id === id),
  readFaireInventoryByVariantIds: async (ids: string[]) => new Map(ids.map((i) => [i, w.stock[i]])),
  pushInventoryByVariantIds: async (l: { product_variant_id: string; on_hand_quantity: number }[]) => {
    w.calls.push(["stock", l[0].product_variant_id, l[0].on_hand_quantity]);
    const s = w.stock[l[0].product_variant_id];
    Object.assign(s, { onHand: l[0].on_hand_quantity, available: l[0].on_hand_quantity - s.committed });
  },
  deleteFaireListing: async (id: string, v?: string) => {
    w.calls.push(["faire-delete", id, v ?? null]);
    if (w.faireRefuses) throw new Error("refused");
    const p = w.faire.find((x) => x.id === id)!;
    if (v) (p.variants as Rec[]).find((x) => x.id === v)!.lifecycle_state = "DELETED";
    else p.lifecycle_state = "DELETED";
  },
}));

import { removeProducts } from "../productRemoval";

const me = { id: "u", name: "Test" };
const has = (...c: unknown[]) => w.calls.some((x) => JSON.stringify(x.slice(0, c.length)) === JSON.stringify(c));

beforeEach(() => {
  w.calls.length = 0;
  w.bundles = [];
  w.faireDown = w.faireRefuses = false;
  w.mt = [
    { recordID: 1, itemNumber: "A", name: "A", isAvailable: true, showOnWebsite: true, isPublic: true },
    { recordID: 2, itemNumber: "B", name: "B", isAvailable: true, showOnWebsite: true },
  ];
  w.faire = [
    { id: "p1", name: "A", lifecycle_state: "PUBLISHED", variants: [{ id: "v1", sku: "A" }] },
    { id: "p2", name: "Set", lifecycle_state: "PUBLISHED", variants: [{ id: "v2", sku: "A" }, { id: "v3", sku: "B" }] },
  ];
  w.stock = { v1: { onHand: 50, committed: 4, available: 46 }, v2: { onHand: 10, committed: 0, available: 10 }, v3: { onHand: 9, committed: 0, available: 9 } };
});

describe("archiving", () => {
  it("turns off both sites, deletes nothing and leaves other products alone", async () => {
    expect(await removeProducts("archive", ["A"], me)).toEqual([{ part: "A", ok: true, notes: [] }]);
    expect(has("mt", 1, { isAvailable: false, showOnWebsite: false })).toBe(true);
    // Units already promised to Faire orders are kept; none are left to sell.
    expect(has("stock", "v1", 4)).toBe(true);
    expect(has("stock", "v2", 0)).toBe(true);
    expect(w.calls.some((c) => c[0] === "faire-delete" || c[0] === "drop")).toBe(false);
    expect(w.stock.v3.available).toBe(9);
    expect(w.mt[1].isAvailable).toBe(true);
  });
  it("still archives when a site can't be read, and says so", async () => {
    w.faireDown = true;
    const [r] = await removeProducts("archive", ["A"], me);
    expect(r.ok).toBe(true);
    expect(r.notes.join()).toContain("Faire couldn't be read");
    expect(w.mt[0].isAvailable).toBe(false);
  });
});

describe("deleting", () => {
  it("deletes every listing, then the product; a shared listing only loses its own piece", async () => {
    expect((await removeProducts("delete", ["A"], me))[0]).toEqual({ part: "A", ok: true, notes: [] });
    expect(w.mt[0].recordDeleted).toBe(true);
    expect(has("faire-delete", "p1", null)).toBe(true);
    expect(has("faire-delete", "p2", "v2")).toBe(true);
    expect(w.faire[1].lifecycle_state).toBe("PUBLISHED");
    expect(w.calls.findIndex((c) => c[0] === "drop")).toBeGreaterThan(w.calls.findLastIndex((c) => c[0] === "faire-delete"));
  });
  it("keeps the product when a listing won't go", async () => {
    w.faireRefuses = true;
    const [r] = await removeProducts("delete", ["A"], me);
    expect(r.ok).toBe(false);
    expect(r.notes.join()).toContain("still in Products");
    expect(has("drop")).toBe(false);
  });
  it("touches nothing when a site can't be read or a bundle uses it", async () => {
    w.faireDown = true;
    expect((await removeProducts("delete", ["A"], me))[0].ok).toBe(false);
    w.faireDown = false;
    w.bundles = [{ name: "Spa Set", scent_label: "Lavender", slots: [{ part: "A" }], draft: null }];
    expect((await removeProducts("delete", ["A"], me))[0].notes[0]).toContain("Spa Set, Lavender");
    expect(w.calls.filter((c) => c[0] === "mt" || c[0] === "faire-delete" || c[0] === "drop")).toEqual([]);
  });
});
