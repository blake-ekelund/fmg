import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/email/server-auth", () => ({ requireInternalUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/email/systemSender", () => ({ resolveSystemSenderUserId: vi.fn() }));
vi.mock("@/lib/email/tokens", () => ({ getAccessTokenForUser: vi.fn() }));
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/fishbowl", () => ({ fishbowlConfigured: () => true, withFishbowl: async () => [] }));

import { GET } from "@/app/api/cron/pointb-monitor/route";

const json = (body: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), { status, headers });

/** Log in fine, then answer the order list with `shipped`. */
function orderList(shipped: () => Response) {
  vi.stubGlobal("fetch", async (input: string) =>
    String(input).endsWith("/login")
      ? json({}, 200, [
          ["set-cookie", "SYNAPSE-SESSION=a; path=/"],
          ["set-cookie", "XSRF-TOKEN=b; path=/"],
        ])
      : shipped(),
  );
}
const dryRun = async () =>
  (await GET(new Request("http://localhost/api/cron/pointb-monitor?dry=1"))).json();

beforeEach(() => {
  for (const k of ["SYNAPSE_USER", "SYNAPSE_PASS", "POINTB_FEES_USER", "POINTB_FEES_PASS"]) vi.stubEnv(k, "x");
  vi.stubEnv("SYNAPSE_API_URL", "https://synapse.test");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("daily Point B email", () => {
  it("reports an order list that can't be read", async () => {
    orderList(() => json({}, 503));
    const report = await dryRun();
    expect(report.clean).toBe(false);
    expect(report.issues).toEqual([expect.stringContaining("Couldn't reach Point B")]);
  });

  it("stays quiet when there were simply no shipments", async () => {
    orderList(() => json({ error: { message: "No orders found within the provided date range" } }, 400));
    expect(await dryRun()).toMatchObject({ checked: 0, issues: [], clean: true });
  });
});
