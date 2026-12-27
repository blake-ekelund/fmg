import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/email/server-auth", () => ({ requireInternalUser: async () => ({ id: "u1" }) }));

import { GET } from "@/app/api/pointb/field-check/route";
import { getRecentShippedOrders } from "@/lib/pointb";

const json = (body: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), { status, headers });

/** A fake Point B: `shipped` answers shipped-orders, `fees` answers order/fees. */
function pointB(shipped: () => Response, fees: (orderId: string) => Response) {
  vi.stubGlobal("fetch", async (input: string) => {
    const url = String(input);
    if (url.endsWith("/login"))
      return json({}, 200, [
        ["set-cookie", "SYNAPSE-SESSION=a; path=/"],
        ["set-cookie", "XSRF-TOKEN=b; path=/"],
      ]);
    if (url.endsWith("/orders/shipped-orders")) return shipped();
    if (url.endsWith("/api/token")) return json({ token: "t" });
    return fees(new URL(url).searchParams.get("orderId") ?? "");
  });
}
const noOrders = () => json({ error: { message: "No orders found within the provided date range" } }, 400);
const down = () => json({}, 503);
const feesWith = (code: number) => (id: string) =>
  json({ orderId: Number(id), totalAmount: "1", detail: [{ code, description: "X", amount: "1" }] });
// Oldest shipment first, the way Synapse can return them.
const orders = (n: number) =>
  json({
    orders: Array.from({ length: n }, (_, i) => ({
      po_number: `SO${i + 1}`,
      orderid: i + 1,
      date_shipped: `12/01/2026 ${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00`,
    })),
  });
const check = async () => {
  const res = await GET(new Request("http://localhost/api/pointb/field-check"));
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  vi.stubEnv("SYNAPSE_API_URL", "https://synapse.test");
  vi.stubEnv("SYNAPSE_USER", "u");
  vi.stubEnv("SYNAPSE_PASS", "p");
  vi.stubEnv("POINTB_FEES_USER", "u");
  vi.stubEnv("POINTB_FEES_PASS", "p");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Point B charge check", () => {
  it("checks the 50 newest shipments, not the first ones listed", async () => {
    pointB(() => orders(70), (id) => feesWith(id === "70" ? 9999 : 1011)(id));
    const { body } = await check();
    expect(body).toMatchObject({ requested: 50, sampled: 50, unknownCount: 1 });
    expect(body.feeCodes.find((c: { code: number }) => c.code === 9999).orders).toEqual(["SO70"]);
    expect(body.feeCodes.find((c: { code: number }) => c.code === 1011).orders).not.toContain("SO20");
  });

  it("reports a failure when the order list or the charges can't be read", async () => {
    pointB(down, feesWith(1011));
    expect((await check()).status).toBe(502);
    pointB(() => orders(3), down);
    expect((await check()).status).toBe(502);
  });

  it("treats Point B's 'no orders found' as a quiet month, not a failure", async () => {
    pointB(noOrders, feesWith(1011));
    expect(await check()).toMatchObject({ status: 200, body: { requested: 0, sampled: 0 } });
  });

  it("still gives other callers an empty list when Point B is down", async () => {
    pointB(down, down);
    expect(await getRecentShippedOrders(3)).toEqual([]);
  });
});
