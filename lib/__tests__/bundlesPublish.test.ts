import { beforeEach, describe, expect, it, vi } from "vitest";

/* A tiny in-memory stand-in for the Supabase calls the bundle API makes. */
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ t: {} as Record<string, Record<string, unknown>[]>, failOn: null as string | null, n: 0 }));
vi.mock("@/lib/email/server-auth", () => ({
  requireInternalUser: async () => ({ id: "me", access: "owner" }),
  requireCatalogEditor: async () => ({ profile: { id: "me", access: "owner" }, denied: null }),
}));
vi.mock("@/lib/supabaseServer", () => ({
  supabaseServer: {
    storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: p } }) }) },
    from(table: string) {
      const rows = (db.t[table] ??= []);
      let hit: Row[] = rows;
      let patch: Row | null = null;
      let inserted: Row | null = null;
      let one = false;
      const run = () => {
        if (inserted) return { data: { ...inserted }, error: null };
        if (patch && db.failOn && hit.some((r) => r.id === db.failOn)) return { data: null, error: { message: "boom" } };
        if (patch) hit.forEach((r) => Object.assign(r, JSON.parse(JSON.stringify(patch))));
        const data = JSON.parse(JSON.stringify(hit));
        return { data: one ? (data[0] ?? null) : data, error: null };
      };
      const q = {
        select: () => q,
        order: () => q,
        in: (c: string, v: unknown[]) => ((hit = hit.filter((r) => v.includes(r[c]))), q),
        eq: (c: string, v: unknown) => ((hit = hit.filter((r) => r[c] === v)), q),
        update: (p: Row) => ((patch = p), q),
        insert: (p: Row) => {
          inserted = { id: `00000000-0000-0000-0000-${String(++db.n).padStart(12, "0")}`, draft: null, overrides: [], moments: [], ...p };
          rows.push(inserted);
          return q;
        },
        single: () => ((one = true), q),
        maybeSingle: () => ((one = true), q),
        then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no),
      };
      return q;
    },
  },
}));

import { PATCH } from "@/app/api/bundles/route";
import { POST as MAKE } from "@/app/api/bundles/sets/route";

const id = (n: number) => `11111111-1111-1111-1111-00000000000${n}`;
const SET = "22222222-2222-2222-2222-222222222222";
const row = (n: number, over: Row = {}): Row => ({
  id: id(n), brand: "NI", slug: `sink-${n}`, name: `S${n}`, short_description: "s", long_description: "l", benefits: "A – b",
  images: [], moments: [], slots: [{ kind: "product", part: `W${n}`, name: "Wash", quantity: 1 }, { kind: "product", part: `L${n}`, name: "Lotion", quantity: 1 }],
  same_scent: false, sell_short: false, percent_off: 10, status: "live", is_gift: true, coming_label: null, remind: false,
  sort_order: n, set_id: SET, scent_label: `S${n}`, overrides: [], draft: null, story_heading: null, benefits_rows: null, moments_layout: null, ...over,
});
const call = async (body: unknown) => {
  const r = await PATCH(new Request("http://x/api/bundles", { method: "PATCH", body: JSON.stringify(body) }));
  return { status: r.status, body: await r.json() };
};
const at = (n: number) => db.t.storefront_bundles.find((r) => r.id === id(n))!;

beforeEach(() => {
  db.failOn = null;
  db.t = {
    storefront_bundles: [row(1), row(2), row(3, { overrides: ["percent_off", "benefits_rows"], percent_off: 20 })],
    storefront_bundle_sets: [{ id: SET, brand: "NI", slug: "sink", name: "Sink", short_name: "Sink Set", shared: { percent_off: 10 }, sort_order: 1 }],
    storefront_products: [
      { part: "W9", brand: "NI", display_name: "Wash", fragrance: "Agave Pear", msrp: 20, assets: [], storefront_channel: "d2c" },
      { part: "L9", brand: "NI", display_name: "Lotion", fragrance: "Agave Pear", msrp: 25, assets: [], storefront_channel: "d2c" },
      ...[1, 2, 3].flatMap((n) => [
        { part: `W${n}`, brand: "NI", display_name: "Wash", fragrance: `F${n}`, msrp: 20, assets: [], storefront_channel: "d2c" },
        { part: `L${n}`, brand: "NI", display_name: "Lotion", fragrance: `F${n}`, msrp: 25, assets: [], storefront_channel: "d2c" },
      ]),
    ],
  };
});

describe("bundle edits", () => {
  it("wait unpublished, touching nothing shoppers see", async () => {
    await call({ id: id(1), mode: "draft", percent_off: 15, short_description: "<p>New <b>words</b></p>" });
    await call({ id: id(1), mode: "draft", name: "Renamed" });
    expect(at(1)).toMatchObject({ percent_off: 10, name: "S1", draft: { percent_off: 15, name: "Renamed", short_description: "<p>New <strong>words</strong></p>" } });
    expect(at(2).percent_off).toBe(10);
  });

  it("publish reaches the set and the scents that follow it", async () => {
    await call({ id: id(1), mode: "draft", percent_off: 15 });
    expect((await call({ id: id(1), mode: "publish" })).status).toBe(200);
    expect([at(1), at(2), at(3)].map((r) => r.percent_off)).toEqual([15, 15, 20]);
    expect(at(1).draft).toBeNull();
    expect(db.t.storefront_bundle_sets[0].shared).toEqual({ percent_off: 15 });
  });

  it("its own value stays its own", async () => {
    await call({ id: id(1), mode: "publish", percent_off: 25, overrides: ["percent_off"] });
    expect([at(1), at(2)].map((r) => r.percent_off)).toEqual([25, 10]);
  });

  it("use on every scent clears their own values", async () => {
    await call({ id: id(1), mode: "draft", benefits_rows: [{ title: "Soft", text: "Very" }], share_all: ["benefits_rows"] });
    await call({ id: id(1), mode: "publish" });
    expect(at(3)).toMatchObject({ benefits: "Soft – Very", overrides: ["percent_off"] });
    expect(at(1).draft).toBeNull();
    expect(Object.keys(at(1))).not.toContain("share_all");
  });

  it("a failure part-way keeps the edit, to try again", async () => {
    await call({ id: id(1), mode: "draft", percent_off: 15 });
    db.failOn = id(2);
    const r = await call({ id: id(1), mode: "publish" });
    expect(r.status).toBe(409);
    expect(at(1)).toMatchObject({ percent_off: 10, draft: { percent_off: 15 } });
    db.failOn = null;
    await call({ id: id(1), mode: "publish" });
    expect(at(2).percent_off).toBe(15);
  });

  it("refuses what can't go on sale, and discards", async () => {
    expect((await call({ id: id(1), mode: "publish", slots: [] })).status).toBe(400);
    await call({ id: id(1), mode: "draft", name: "X" });
    await call({ id: id(1), mode: "discard" });
    expect(at(1)).toMatchObject({ name: "S1", draft: null });
  });

  it("moment titles travel; photos don't", async () => {
    const url = "https://vxisjubwezhxfxocoawk.supabase.co/storage/v1/object/public/media-kit/a.jpg";
    await call({ id: id(1), mode: "publish", moments: [{ id: "m1", title: "At the sink", image: url, pieces: ["W1"] }] });
    expect(at(2).moments).toEqual([{ id: "m1", title: "At the sink", image: "", pieces: ["W2"] }]);
  });
});

describe("the table and new scents", () => {
  it("some rows get their own; the whole set changes together", async () => {
    await call({ ids: [id(1)], patch: { percent_off: 30 } });
    expect(at(1)).toMatchObject({ percent_off: 30, overrides: ["percent_off"] });
    await call({ ids: [id(1), id(2), id(3)], patch: { percent_off: 12 } });
    expect([at(1), at(2), at(3)].map((r) => r.percent_off)).toEqual([12, 12, 12]);
    expect(at(3).overrides).toEqual(["benefits_rows"]);
    expect(db.t.storefront_bundle_sets[0].shared).toEqual({ percent_off: 12 });
  });

  it("one that can't go on sale stops the rest", async () => {
    at(2).slots = [];
    at(2).status = at(1).status = "draft";
    const r = await call({ ids: [id(1), id(2)], patch: { status: "live" } });
    expect(r.status).toBe(400);
    expect(at(1).status).toBe("draft");
  });

  it("adds a scent from the set's products and shared settings", async () => {
    const r = await MAKE(new Request("http://x", { method: "POST", body: JSON.stringify({ set_id: SET, scents: ["Agave Pear"] }) }));
    expect(r.status).toBe(200);
    expect(db.t.storefront_bundles.at(-1)).toMatchObject({
      name: "Agave Pear Sink Set", slug: "sink-agave-pear", status: "draft", percent_off: 10, set_id: SET,
      slots: [{ part: "W9", name: "Wash" }, { part: "L9", name: "Lotion" }],
    });
  });

  it("makes a set with a draft per scent, by the names bundles already use", async () => {
    const r = await MAKE(
      new Request("http://x", {
        method: "POST",
        body: JSON.stringify({ brand: "NI", name: "Shower Duo", types: ["Wash", "Lotion"], quantities: [1, 2], scents: ["F1", "F2"], percent_off: "15" }),
      }),
    );
    expect(r.status).toBe(200);
    const made = db.t.storefront_bundles.slice(-2);
    expect(made.map((b) => b.slug)).toEqual(["shower-duo-s1", "shower-duo-s2"]);
    expect(made[0]).toMatchObject({ percent_off: 15, status: "draft", is_gift: true });
  });
});
