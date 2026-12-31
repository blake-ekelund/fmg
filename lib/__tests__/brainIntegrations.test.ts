import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/brain/integrations/route";
import { services, businessUses, integrationTopicsFor, type StatusReport } from "@/lib/assistant/integrationCatalog";
import { topics } from "@/lib/assistant/brainTopics";
import { canOpenPath } from "@/components/navConfig";

const { auth, from, amazon, fishbowl, select, eq, slots } = vi.hoisted(() => ({
  auth: vi.fn(), from: vi.fn(), amazon: vi.fn(), fishbowl: vi.fn(), select: vi.fn(), eq: vi.fn(), slots: vi.fn(),
}));
vi.mock("@/lib/email/server-auth", () => ({requireInternalUser: auth}));
vi.mock("@/lib/supabaseServer", () => ({supabaseServer: {from}}));
vi.mock("@/lib/amazonSpApi", () => ({amazonMissingEnv: amazon}));
vi.mock("@/lib/fishbowl", () => ({fishbowlConfigured: fishbowl}));
vi.mock("@/lib/images/higgsfieldProvider", () => ({vaultReady: () => true}));
vi.mock("@/lib/pointb", () => ({synapseConfigured: () => true, feesConfigured: () => false}));
vi.mock("@/lib/email/sender", () => ({resendConfigured: () => false}));
vi.mock("@/lib/email/resend", () => ({resendApiConfigured: () => true}));
vi.mock("@/lib/carrierTracking", () => ({configuredCarriers: () => ["ups","fedex"]}));
vi.mock("@/lib/stripe", () => ({stripeConfigured: () => true}));
vi.mock("@/lib/markettime", () => ({markettimeConfigured: () => true}));
vi.mock("@/lib/faire", () => ({faireConfigured: () => true}));

it("provides one versioned guide per service across five business uses and existing FMG pages", () => {
  expect(new Set(services.map(s => s.key)).size).toBe(15);
  expect(topics.filter(t=>t.integration)).toHaveLength(15);
  expect(integrationTopicsFor([{role:"user",content:"Shopify and Slack"}],"/chat")).toEqual([]);
  expect(new Set(services.flatMap(s => [...s.uses]))).toEqual(new Set(Object.keys(businessUses)));
  for (const service of services) {
    const guides = topics.filter(t => t.integration === service.key);
    expect(guides).toHaveLength(1);
    expect(guides[0].id).toMatch(/^[a-z][a-z-]{0,48}$/);
    expect(guides[0].section).toBe("Integrations");
    expect(guides[0].builtIn!.length).toBeLessThanOrEqual(1800);
    for (const [, path] of service.controls) expect(canOpenPath("owner",path.split(/[?#]/)[0],true)).toBe(true);
  }
});

it("routes by service, task and page without pulling unrelated conversation into Sage", () => {
  const ask = (content:string) => integrationTopicsFor([{role:"user",content}],"/chat");
  expect(ask("Compare Synapse / Pint B and Fishbowl")).toEqual(["integration-fishbowl","integration-point-b"]);
  expect(ask("MarketTime and Faire orders")).toEqual(["integration-markettime","integration-faire"]);
  expect(ask("QuickBooks Online")).toEqual(["integration-quickbooks-online"]);
  expect(ask("QuickBooks Desktop")).toEqual(["integration-quickbooks-desktop"]);
  expect(ask("How do I track a shipment?")).toEqual(["integration-tracking"]);
  expect(ask("Resend my email draft")).toEqual([]);
  expect(ask("Sage, create a holiday email")).toEqual([]);
  expect(integrationTopicsFor([{role:"assistant",content:"Amazon"}],"/accounting/stripe-payouts?tab=latest")).toEqual(["integration-stripe"]);
  expect(integrationTopicsFor([{role:"user",content:"Amazon"},{role:"user",content:"check again"}],"/chat")).toEqual(["integration-amazon"]);
  expect(integrationTopicsFor([{role:"user",content:"Amazon"},{role:"user",content:"Write an email"}],"/chat")).toEqual([]);
});

describe("Brain integration status", () => {
  const request = () => GET(new Request("https://example.invalid/api/brain/integrations"));
  beforeEach(() => {
    vi.clearAllMocks();
    auth.mockResolvedValue({access:"owner",id:"private-id"});
    amazon.mockReturnValue([]);
    fishbowl.mockReturnValue(true);
    from.mockImplementation((table: string) => {
      const result = table === "higgsfield_connections" ? {data:[{slot:"private-id"}]} :
        table === "user_email_accounts" ? {data:{status:"connected",email:"private-email"}} :
        table === "sales_uploads" ? {data:{status:"failed",created_at:"2026-12-01T00:00:00Z",error_text:"private-error"}} :
        table === "inventory_uploads" ? {error:{message:"private-error"}} : {data:null};
      return {
        ...result, select: select.mockReturnThis(), eq: eq.mockReturnThis(), in: slots.mockReturnThis(),
        not: vi.fn().mockReturnThis(), neq: vi.fn().mockReturnThis(), ilike: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), abortSignal: vi.fn().mockReturnThis(),
        maybeSingle: () => result,
      };
    });
  });
  it("denies non-staff before reading any setup information",async()=>{
    auth.mockResolvedValueOnce(null).mockResolvedValueOnce({access:"rep"});
    expect((await request()).status).toBe(403);
    expect((await request()).status).toBe(403);
    expect(from).not.toHaveBeenCalled();
    expect(amazon).not.toHaveBeenCalled();
  });
  it("distinguishes local setup, failed sync, transition and the caller’s own account",async()=>{
    const response=await request();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const report:StatusReport=await response.json();
    expect(Object.keys(report.services)).toHaveLength(services.length);
    expect(JSON.stringify(report)).not.toMatch(/private-|token|secret|api.key/i);
    expect(eq).toHaveBeenCalledWith("user_id","private-id");
    expect(slots).toHaveBeenCalledWith("slot",["team","private-id"]);
    expect(select.mock.calls.flat().join(" ")).not.toMatch(/\*|error|value|email|token/);
    expect(report.services.outlook.state).toBe("Connected");
    expect(report.services.higgsfield.state).toBe("Configured");
    expect(report.services.amazon.state).toBe("Configured");
    expect(report.services.fishbowl.state).toBe("Needs review");
    expect(report.services.fishbowl.detail).toContain("Inventory · unavailable");
    expect(report.services.tracking.detail).toContain("UPS, FedEx");
    expect(report.services["point-b"].state).toBe("Partial setup");
    expect(report.services["quickbooks-online"].state).toBe("Transition plan");
    expect(report.services["quickbooks-desktop"].state).toBe("Via Fishbowl");
    expect(report.services.resend.state).toBe("Partial setup");
    expect(report.services).not.toHaveProperty("slack");
    expect(report.services).not.toHaveProperty("shopify");
    expect(from).not.toHaveBeenCalledWith("app_settings");
    expect(from).not.toHaveBeenCalledWith("slack_events");
  });
  it("names only missing Amazon settings for the owner and separates listing access from settlements",async()=>{
    amazon.mockReturnValueOnce(["AMAZON_SP_CLIENT_ID","AMAZON_SP_CLIENT_SECRET","AMAZON_SP_REFRESH_TOKEN","AMAZON_SELLER_ID"]);
    const report:StatusReport=await (await request()).json();
    const status=report.services.amazon;
    expect(status.state).toBe("Setup needed");
    expect(status.detail).toContain("client ID, client secret, refresh token, and seller ID");
    expect(status.detail).toContain("Settlement reports are imported separately");
    expect(status.detail).not.toContain("AMAZON_");
    amazon.mockReturnValueOnce(["AMAZON_SP_REFRESH_TOKEN"]);
    const partial:StatusReport=await (await request()).json();
    expect(partial.services.amazon.detail).toContain("Missing settings include refresh token.");
    expect(partial.services.amazon.detail).not.toMatch(/client|seller ID/);
  });
  it("keeps Amazon owner-only and isolates individual failures",async()=>{
    auth.mockResolvedValueOnce({id:"staff",access:"marketing"});
    fishbowl.mockImplementationOnce(()=>{throw new Error("private-error");});
    const report:StatusReport=await (await request()).json();
    expect(amazon).not.toHaveBeenCalled();
    expect(report.services.amazon.state).toBe("Owner only");
    expect(report.services.fishbowl.state).toBe("Unavailable");
    expect(report.services.stripe.state).toBe("Configured");
    expect(JSON.stringify(report)).not.toContain("private-error");
  });
});
