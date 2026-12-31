import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planListings, setListing } from "../marketplaceListing";
import { createClaim } from "../marketplaceListingAttempts";

type Row = Record<string, unknown>;
const w = vi.hoisted(() => ({
  logs: [] as Row[], mt: [] as Row[], faire: [] as Row[], stock: 12 as number | null, archived: false,
  getFaire: vi.fn(), createFaire: vi.fn(), createMt: vi.fn(), putMt: vi.fn(),
  fairePhotos: vi.fn(), mtPhotos: vi.fn(), unavailable: false,
}));

vi.mock("@/lib/supabaseServer", () => ({
  supabaseServer: { from: () => {
    let site: string;
    const q = {
      select: () => q, eq: (_k: string, v: string) => { site = v; return q; },
      order: () => q, contains: () => q,
      range: async () => w.unavailable ? { error: {} } : { data: w.logs.filter((r) => r.site === site && r.claim).reverse() },
    };
    return q;
  } },
}));
vi.mock("@/lib/marketplacePush", () => ({
  startLog: async (row: Row) => {
    if (row.id && w.logs.some((r) => r.id === row.id)) throw new Error("Duplicate claim");
    const id = row.id || String(w.logs.length);
    w.logs.push({ status: "started", ...row, id, claim: !!row.id });
    return id;
  },
  finishLog: async (id: string, patch: Row) => Object.assign(w.logs.find((r) => r.id === id)!, patch),
}));
vi.mock("@/lib/marketplaceLiveStore", () => ({ markSent: async () => undefined }));
vi.mock("@/lib/marketplaceCompare", async importOriginal => ({
  listingDescription: (await importOriginal<typeof import("@/lib/marketplaceCompare")>()).listingDescription,
  forgetMarketplaceCompare: vi.fn(), plainText: (v: string) => v || "", faireHitsBySku: () => new Map(),
  loadFmg: async () => new Map([["A", { part: "A", name: "Soap", long: "Wash", wholesale: 12, msrp: 25, casePack: 6,
    upc: "816141018862", photos: 1, archived: w.archived }]]),
}));
vi.mock("@/lib/marketplacePhotos", () => ({
  loadFmgPhotos: async () => [{ id: "img", url: "https://example.com/image.jpg" }], MARKETTIME_EXTRA_IMAGES: 6,
}));
vi.mock("@/lib/marketplaceImageSet", () => ({ setFairePhotos: w.fairePhotos }));
vi.mock("@/lib/marketplaceImageSetMt", () => ({ setMarketTimePhotos: w.mtPhotos }));
vi.mock("@/lib/markettime", () => ({ markettimeIdentity: () => ({ who: "M1" }) }));
vi.mock("@/lib/markettimeInventory", () => ({
  markettimeInventoryConfigured: () => true,
  listAllMarketTimeItems: async () => w.mt,
  getMarketTimeItem: async (id: number) => w.mt.find((i) => i.recordID === id),
  createMarketTimeItem: w.createMt, putMarketTimeItem: w.putMt,
}));
vi.mock("@/lib/faireInventory", () => ({
  faireInventoryConfigured: () => true, listFaireProductsRaw: async () => w.faire,
  getFaireProductRaw: w.getFaire, createFaireProduct: w.createFaire, loadPointBStock: async () => null,
  levelsForSkus: async () => ({ levels: w.stock === null ? [] : [{ sku: "A", on_hand_quantity: w.stock }] }),
}));

const user = { id: "staff", name: "Staff" };
const mt = { site: "markettime", sku: "A", seen: "deleted", target: "15", live: true, user } as const;
const fa = { site: "faire", sku: "A", seen: "none", choice: { name: "Soap", typeId: "type" }, live: true, user } as const;
const recover = { ...fa, seen: "hidden", target: "p_1/v1" } as const;
const item = () => ({ recordID: 15, itemNumber: "A", name: "Soap", recordDeleted: true, isAvailable: false,
  showOnWebsite: false, description: "Wash", unitPrice: 12, retailPrice: 25, upc1: "816141018862" });
const draft = () => ({ id: "p_1", lifecycle_state: "DRAFT", name: "Soap", description: "Wash", images: [],
  variants: [{ id: "v1", sku: "A", prices: [{ wholesale_price: { amount_minor: 1200 }, retail_price: { amount_minor: 2500 } }] }] });

beforeEach(() => {
  vi.resetAllMocks();
  w.logs = [];
  w.unavailable = w.archived = false;
  w.stock = 12;
  w.mt = [item()];
  w.faire = [{ id: "other", taxonomy_type: { id: "type", name: "Hand wash" }, variants: [{ sku: "B" }] }];
  w.getFaire.mockResolvedValue(draft());
  w.createFaire.mockResolvedValue({ id: "p_1" });
  w.putMt.mockImplementation(async (i: Row, patch: Row) => { Object.assign(i, patch); });
  w.fairePhotos.mockResolvedValue({ status: "ok" });
  w.mtPhotos.mockResolvedValue({ status: "ok" });
});
afterEach(() => { vi.useRealTimers(); });

describe("MarketTime recovery", () => {
  it("restores only the reviewed record hidden, then refuses a stale repeat", async () => {
    const [row] = await planListings("markettime", ["A"]);
    expect(row).toMatchObject({ state: "deleted", target: "15", plan: null });
    expect((await setListing(mt)).state).toBe("hidden");
    expect(w.putMt).toHaveBeenCalledTimes(1);
    expect(w.putMt).toHaveBeenCalledWith(expect.anything(), { recordDeleted: false, isAvailable: false, showOnWebsite: false });
    expect(w.mtPhotos).toHaveBeenCalledWith(expect.objectContaining({ emptyRecord: 15 }));
    await expect(setListing(mt)).rejects.toThrow(/changed/);
    expect(w.createMt).not.toHaveBeenCalled();
  });
  it("does not touch a changed ID, discontinued item, barcode mismatch or archived product", async () => {
    await expect(setListing({ ...mt, target: "16" })).rejects.toThrow(/changed/);
    w.mt = [{ ...item(), discontinued: true }];
    await expect(setListing(mt)).rejects.toThrow(/discontinued/);
    w.mt = [{ ...item(), upc1: "999" }];
    await expect(setListing(mt)).rejects.toThrow(/barcode/);
    w.archived = true;
    await expect(setListing(mt)).rejects.toThrow(/current/);
    expect(w.putMt).not.toHaveBeenCalled();
    expect(w.createMt).not.toHaveBeenCalled();
  });
  it("prefers the current item, preserves photos and requires a decision on untracked stock", async () => {
    w.stock = null;
    w.mt.push({ ...item(), recordID: 22, recordDeleted: false, primaryImageUrl: "original" });
    const request = { ...mt, seen: "hidden", target: "22" } as const;
    expect((await setListing(request)).state).toBe("hidden");
    expect(w.putMt).not.toHaveBeenCalled();
    expect((await setListing({ ...request, allowUntracked: true })).state).toBe("live");
    expect(w.mtPhotos).not.toHaveBeenCalled();
    expect(w.mt[0].recordDeleted).toBe(true);
  });
  it("reconciles a duplicate response without repeating the POST", async () => {
    w.mt = [];
    w.createMt.mockImplementation(async () => {
      w.mt = [item()];
      throw new Error("MarketTime POST /items failed (400): Duplicate entry");
    });
    expect((await setListing({ ...fa, site: "markettime" })).state).toBe("pending");
    expect(w.logs[0]).toMatchObject({ status: "check", listing_ref: { recordID: 15 } });
    await setListing(mt);
    expect(w.createMt).toHaveBeenCalledTimes(1);
  });
});

describe("Faire recovery", () => {
  it("records the ID before retrying only the read after a 404", async () => {
    vi.useFakeTimers();
    w.getFaire.mockImplementationOnce(async () => {
      expect(w.logs[0].listing_ref).toEqual({ productId: "p_1", variantId: "" });
      throw new Error("Faire GET /products/{id} failed (404)");
    });
    const result = setListing(fa);
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({ state: "hidden" });
    expect(w.getFaire).toHaveBeenCalledTimes(2);
    expect(w.createFaire).toHaveBeenCalledTimes(1);
    expect(w.createFaire.mock.calls[0][0]).toMatchObject({ lifecycle_state: "DRAFT", idempotence_token: "fmg-" + createClaim("faire", " a ") });
    expect(w.fairePhotos).toHaveBeenCalledWith(expect.objectContaining({ emptyDraft: { productId: "p_1", variantId: "v1" } }));
  });
  it("resumes by saved ID across days even if the list endpoint lags", async () => {
    vi.useFakeTimers();
    w.getFaire.mockRejectedValue(new Error("404"));
    const result = setListing(fa);
    await vi.runAllTimersAsync();
    expect((await result).state).toBe("pending");
    expect(w.logs[0]).toMatchObject({ status: "check", listing_ref: { productId: "p_1" } });
    vi.setSystemTime(Date.now() + 86400000);
    await expect(setListing(fa)).rejects.toThrow(/earlier/);
    w.getFaire.mockResolvedValue(draft());
    expect((await planListings("faire", ["A"]))[0]).toMatchObject({ target: "p_1/v1", state: "hidden", plan: null });
    expect((await setListing(recover)).notes.join()).toMatch(/finish publishing/);
    expect(w.createFaire).toHaveBeenCalledTimes(1);
    expect(w.fairePhotos).toHaveBeenCalledTimes(1);
  });
  it("recovers the ID from a legacy failed read without replacing existing images", async () => {
    w.logs.push({ claim: true, site: "faire", sku: "a", listing_ref: {}, status: "failed", detail: 'GET (404): {"entity_token":"p_1"}' });
    w.getFaire.mockResolvedValue({ ...draft(), images: [{ id: "original" }] });
    await setListing(recover);
    expect(w.getFaire).toHaveBeenCalledWith("p_1");
    expect(w.createFaire).not.toHaveBeenCalled();
    expect(w.fairePhotos).not.toHaveBeenCalled();
  });
  it("refuses an ambiguous SKU, shared listing or stale variant", async () => {
    w.faire = [draft(), { ...draft(), id: "p_2" }];
    await expect(setListing(recover)).rejects.toThrow(/Several/);
    w.faire = [{ ...draft(), variants: [...draft().variants, { id: "other", sku: "C" }] }];
    await expect(setListing(recover)).rejects.toThrow(/shares/);
    w.faire = [draft()];
    w.getFaire.mockResolvedValue({ ...draft(), variants: [{ id: "changed", sku: "A" }] });
    await expect(setListing(recover)).rejects.toThrow(/changed/);
    expect(w.fairePhotos).not.toHaveBeenCalled();
    expect(w.createFaire).not.toHaveBeenCalled();
  });
  it("uses a single claim across overlapping requests and fails closed if history is down", async () => {
    w.unavailable = true;
    await expect(setListing(fa)).rejects.toThrow(/previous/);
    w.unavailable = false;
    const outcomes = await Promise.allSettled([setListing(fa), setListing(fa)]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    expect(w.createFaire).toHaveBeenCalledTimes(1);
  });
  it("allows corrected data after a refusal, but holds an uncertain POST", async () => {
    w.createFaire.mockRejectedValueOnce(new Error("Faire POST /products failed (422): choose a type"))
      .mockRejectedValueOnce(new Error("timeout"));
    await expect(setListing(fa)).rejects.toThrow(/422/);
    expect((await setListing(fa)).state).toBe("pending");
    await expect(setListing(fa)).rejects.toThrow(/earlier/);
    expect(w.createFaire).toHaveBeenCalledTimes(2);
    expect(w.logs[0].id).not.toEqual(w.logs[1].id);
  });
  it("only permits immediate publication on a reviewed, stocked new product", async () => {
    w.stock = null;
    const request = { ...fa, publishOnCreate: true };
    await expect(setListing(request)).rejects.toThrow(/stock/);
    w.stock = 8;
    w.getFaire.mockResolvedValue({ ...draft(), lifecycle_state: "PUBLISHED", images: [{ id: "photo" }] });
    expect((await setListing(request)).state).toBe("live");
    expect(w.createFaire.mock.calls[0][0].lifecycle_state).toBeUndefined();
    expect(w.createFaire.mock.calls[0][0].images[0].url).toMatch(/^https:/);
    expect(w.fairePhotos).not.toHaveBeenCalled();
  });
});
