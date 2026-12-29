import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn<typeof fetch>();
const login = "https://api.amazon.com/auth/o2/token";
const listing = "https://sellingpartnerapi-na.amazon.com/listings/2021-08-01/items/FMGSELLER";
const marketplaceId = "ATVPDKIKX0DER";
const auth = () => Response.json({ access_token: "temporary", expires_in: 3600 });

beforeEach(() => {
  vi.resetModules();
  send.mockReset();
  vi.stubGlobal("fetch", send);
  vi.stubEnv("AMAZON_SP_CLIENT_ID", "local-test");
  vi.stubEnv("AMAZON_SP_CLIENT_SECRET", "test-only");
  vi.stubEnv("AMAZON_SP_REFRESH_TOKEN", "refresh");
  vi.stubEnv("AMAZON_SELLER_ID", "FMGSELLER");
  vi.stubEnv("AMAZON_MARKETPLACE_ID", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("FMG Amazon connection", () => {
  it("exposes only configuration checks and the listing reader", async () => {
    const client = await import("../amazonSpApi");
    expect(Object.keys(client).sort()).toEqual(["amazonConfigured", "amazonMissingEnv", "listAmazonListings"]);
  });

  it("requests only summaries and drops extra data, including nested fields and other markets", async () => {
    const { listAmazonListings } = await import("../amazonSpApi");
    const summary = { marketplaceId, asin: "ASIN", itemName: "Cedar", productType: "CANDLE", mainImage: { link: "https://example.com/1" } };
    const raw = {
      sku: "FMG1",
      offers: [{ price: 25 }],
      fulfillmentAvailability: [{ quantity: 9 }],
      attributes: { fulfillment_availability: [{ quantity: 9 }] },
      issues: [{ message: "extra" }],
      summaries: [
        { ...summary, status: ["BUYABLE"], mainImage: { ...summary.mainImage, other: "hidden" } },
        { ...summary, marketplaceId: "OTHER" },
      ],
    };
    send.mockResolvedValueOnce(auth()).mockResolvedValueOnce(Response.json({
      items: [raw, raw], pagination: { nextToken: "unused" }, numberOfResults: 42,
    }));
    expect(await listAmazonListings({ max: 1 })).toEqual({ items: [{ sku: "FMG1", summaries: [summary] }], reported: 42 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenNthCalledWith(1, login, expect.objectContaining({ method: "POST", redirect: "error", cache: "no-store" }));
    const [url, request] = send.mock.calls[1];
    expect(String(url)).toBe(listing + "?marketplaceIds=" + marketplaceId + "&includedData=summaries&pageSize=1");
    expect(request).toMatchObject({ method: "GET", redirect: "error", cache: "no-store", headers: { "x-amz-access-token": "temporary" } });
    expect(request?.body).toBeUndefined();
  });

  it("keeps pagination on the same listing endpoint and limits the total sample", async () => {
    const { listAmazonListings } = await import("../amazonSpApi");
    const nextToken = "p&includedData=offers";
    send.mockResolvedValueOnce(auth())
      .mockResolvedValueOnce(Response.json({ items: [{ sku: "A" }], pagination: { nextToken } }))
      .mockResolvedValueOnce(Response.json({ items: [{ sku: "B" }, { sku: "C" }] }));
    const { items } = await listAmazonListings({ max: 2 });
    expect(items.map((item) => item.sku)).toEqual(["A", "B"]);
    expect(send).toHaveBeenCalledTimes(3);
    expect(String(send.mock.calls[2][0])).toBe(listing + "?marketplaceIds=" + marketplaceId + "&includedData=summaries&pageSize=2&pageToken=" + encodeURIComponent(nextToken));
  });

  it("fails closed on missing config, bad IDs and invalid limits before login", async () => {
    const { listAmazonListings, amazonConfigured } = await import("../amazonSpApi");
    for (const max of [0, -1, 2.5, NaN, Infinity]) await expect(listAmazonListings({ max })).rejects.toThrow("positive integer");
    vi.stubEnv("AMAZON_SELLER_ID", "invalid/value");
    await expect(listAmazonListings()).rejects.toThrow("IDs");
    vi.stubEnv("AMAZON_SP_CLIENT_SECRET", "");
    expect(amazonConfigured()).toBe(false);
    await expect(listAmazonListings()).rejects.toThrow("Missing");
    expect(send).not.toHaveBeenCalled();
  });

  it("stops on denied access without printing Amazon payloads or falling back to other roles", async () => {
    const { listAmazonListings } = await import("../amazonSpApi");
    send.mockResolvedValueOnce(auth()).mockResolvedValueOnce(new Response("private details", { status: 403 }));
    await expect(listAmazonListings()).rejects.toThrow(/^Amazon listing lookup failed \(403\)\. Check the Product Listing role and seller authorization\.$/);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
