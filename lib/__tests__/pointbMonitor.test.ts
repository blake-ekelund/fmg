import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/email/server-auth", () => ({ requireInternalUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/email/systemSender", () => ({ resolveSystemSenderUserId: vi.fn() }));
vi.mock("@/lib/email/tokens", () => ({ getAccessTokenForUser: vi.fn() }));
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/fishbowl", () => ({ fishbowlConfigured: () => true, withFishbowl: async () => fishbowlRows }));

// Both orders are in Fishbowl with the right freight ($10 × 1.25).
const defaultRows = () => ["SO1", "SO2"].map((num) => ({
  num, channel: "Wholesale", customerPO: "", shipLines: "12.50", tracking: "",
}));
let fishbowlRows = defaultRows();

import { GET } from "@/app/api/cron/pointb-monitor/route";
import { pointbFreightCheck } from "@/lib/pointb";

const json = (body: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), { status, headers });

const down = () => json({}, 503);
const feesOk = (id: string) =>
  json({ orderId: Number(id), totalAmount: "10", detail: [{ code: 1011, description: "X", amount: "10" }] });
const feesLogin = () => json({ token: "t" });

/** A fake Point B: the order list, then the separate charges service. */
function pointB(shipped: () => Response, fees: (orderId: string) => Response = feesOk, token = feesLogin) {
  vi.stubGlobal("fetch", async (input: string) => {
    const url = String(input);
    if (url.endsWith("/login"))
      return json({}, 200, [
        ["set-cookie", "SYNAPSE-SESSION=a; path=/"],
        ["set-cookie", "XSRF-TOKEN=b; path=/"],
      ]);
    if (url.endsWith("/orders/shipped-orders")) return shipped();
    if (url.endsWith("/api/token")) return token();
    return fees(new URL(url).searchParams.get("orderId") ?? "");
  });
}
const twoOrders = () =>
  json({ orders: [1, 2].map((n) => ({ po_number: `SO${n}`, orderid: n, date_shipped: "12/26/2026 10:00:00" })) });
const skipped = (issues: string[]) => issues.filter((i) => i.includes("checks were skipped"));
const dryRun = async () =>
  (await GET(new Request("http://localhost/api/cron/pointb-monitor?dry=1"))).json();

beforeEach(() => {
  fishbowlRows = defaultRows();
  for (const k of ["SYNAPSE_USER", "SYNAPSE_PASS", "POINTB_FEES_USER", "POINTB_FEES_PASS"]) vi.stubEnv(k, "x");
  vi.stubEnv("SYNAPSE_API_URL", "https://synapse.test");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("daily Point B email", () => {
  it.each(["NI", "SA"])("uses the %s website channel ahead of the customer's class", async (brand) => {
    pointB(twoOrders);
    Object.assign(fishbowlRows[0], { customerPO: `D2C-1042-${brand}`, shipLines: "6.95" });
    Object.assign(fishbowlRows[1], { customerPO: `B2B-1043-${brand}`, channel: "WEB" });
    expect(await dryRun()).toMatchObject({ clean: true, issues: [] });
    fishbowlRows[0].shipLines = "6.95,12.50";
    fishbowlRows[1].shipLines = "10.00";
    expect((await dryRun()).issues).toEqual([
      expect.stringContaining("SO1 has an extra shipping charge"),
      expect.stringContaining("SO2 freight mismatch — expected $12.50"),
    ]);
  });

  it("never calculates marked-up freight for D2C and allows corrected zero lines", () => {
    expect(pointbFreightCheck("D2C-1042-SA", "Wholesale", 10, [6.95, 0])).toEqual({
      trackingOnly: true, expectedFreightLine: null, freightMatch: true,
    });
    expect(pointbFreightCheck("NI-1042", "WEB", 10, [6.95]).trackingOnly).toBe(true);
    expect(pointbFreightCheck("D2C-1042-NI-MKTTIME", "Wholesale", 10, [12.5])).toEqual({
      trackingOnly: false, expectedFreightLine: 12.5, freightMatch: true,
    });
  });

  it("reports an order list that can't be read", async () => {
    pointB(down);
    const report = await dryRun();
    expect(report.clean).toBe(false);
    expect(report.issues).toEqual([expect.stringContaining("Couldn't reach Point B")]);
  });

  it("stays quiet when there were simply no shipments", async () => {
    pointB(() => json({ error: { message: "No orders found within the provided date range" } }, 400));
    expect(await dryRun()).toMatchObject({ checked: 0, issues: [], clean: true });
  });

  it("stays quiet when every order's charges were read and match", async () => {
    pointB(twoOrders);
    expect(await dryRun()).toMatchObject({ checked: 2, issues: [], drift: [], clean: true });
  });

  it("says the charge and freight checks were skipped when the charges login fails", async () => {
    pointB(twoOrders, feesOk, down);
    const report = await dryRun();
    expect(report.clean).toBe(false);
    expect(report.issues).toEqual([expect.stringMatching(/any of the 2 recent shipments.*503.*checks were skipped/)]);
  });

  it("says so when the login works but no charges come back", async () => {
    pointB(twoOrders, down);
    expect(skipped((await dryRun()).issues)).toEqual([expect.stringContaining("any of the 2 recent shipments")]);
  });

  it("names just the orders whose charges couldn't be read", async () => {
    pointB(twoOrders, (id) => (id === "2" ? down() : feesOk(id)));
    const [issue, ...rest] = (await dryRun()).issues;
    expect(rest).toEqual([]);
    expect(issue).toContain("SO2");
    expect(issue).not.toContain("SO1");
  });
});
