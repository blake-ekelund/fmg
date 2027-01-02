import { afterEach, expect, it, vi } from "vitest";
import { pushOrderEstimate } from "../fishbowlEstimatePush";

vi.mock("@/lib/productUpc", () => ({ upcsForParts: async () => ({}) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// Simulate a successful Fishbowl import followed by a failed portal stamp.
// The next sweep must recover the SO, even across the change of PO format.
it.each([
  ["ni", "1042-NI", "NI-1042"],
  ["sassy", "1042-SA", "SASSY-1042"],
])("reuses earlier %s orders and imports the new PO only once", async (store, po, legacy) => {
  vi.stubEnv("FISHBOWL_API_URL", "https://fishbowl.invalid");
  vi.stubEnv("FISHBOWL_USER", "test");
  vi.stubEnv("FISHBOWL_PASS", "test");
  vi.stubEnv("SYNAPSE_API_URL", "");
  let existing: { num: string; customerPO: string } | null = { num: "12345", customerPO: legacy };
  const imports: string[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === "/api/login") return Response.json({ token: "test" });
    if (url.pathname === "/api/import/SalesOrderDetails") {
      const [header, row] = JSON.parse(String(init.body)) as string[][];
      existing = { num: row[header.indexOf("SONum")], customerPO: row[header.indexOf("PONum")] };
      imports.push(existing.customerPO);
    }
    const sql = url.searchParams.get("query") ?? "";
    if (sql.includes("FROM customer c")) return Response.json([{ id: 1, accountId: 1 }]);
    if (sql.includes("MAX(CAST")) return Response.json([{ maxNum: 12345 }]);
    if (sql.includes("FROM so") && existing &&
      (sql.includes(`customerPO = '${existing.customerPO}'`) || sql.includes(`num = '${existing.num}'`))) {
      return Response.json([{ id: 2, ...existing }]);
    }
    return Response.json([]);
  });
  const admin = { from: () => ({ update: () => ({ eq: async () => ({ error: null }) }) }) };
  const push = () => pushOrderEstimate(admin as unknown as Parameters<typeof pushOrderEstimate>[0], {
    id: "test", created_at: "2027-01-01T12:00:00Z", source: "storefront", store, number: 1042,
    channel: "d2c", items: [{ part: "TEST", price: 1, quantity: 1 }],
    ship_to: { line1: "1 Main", city: "Minneapolis", state: "MN", postal_code: "55401" },
  }, "Test", "Test");

  expect(await push()).toMatchObject({ created: false, soNum: "12345" });
  existing = { num: "12345", customerPO: po };
  expect(await push()).toMatchObject({ created: false, soNum: "12345" });
  existing = { num: legacy, customerPO: "" };
  expect(await push()).toMatchObject({ created: false, soNum: legacy });
  expect(imports).toEqual([]);
  existing = null;
  expect(await push()).toMatchObject({ created: true, soNum: "12346" });
  expect(await push()).toMatchObject({ created: false, soNum: "12346" });
  expect(imports).toEqual(["D2C-" + po]);
});
