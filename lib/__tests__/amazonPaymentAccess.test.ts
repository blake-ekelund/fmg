import { describe, expect, it, beforeEach, vi } from "vitest";
import { canUseAmazonPayments, allPaymentRecipientsAllowed } from "../amazonPaymentAccess";
import { canOpenPath, getAllowedPaths, getNavForRole } from "@/components/navConfig";
import { canEditCatalog } from "../catalogAccess";
import { GET, POST, PATCH, DELETE } from "@/app/api/accounting/amazon-settlements/route";
import { GET as activity } from "@/app/api/activity/route";
import { datasetsForRole, catalogForRole, runQuery } from "../assistant/dataCatalog";
import { runWidget } from "../reports/run";
import { buildExport } from "../assistant/reportExport";
import { GET as manualTask } from "@/app/api/cron/amazon-settlement-tasks/route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), list: vi.fn(), from: vi.fn(), task: vi.fn() }));
vi.mock("../email/server-auth", () => ({ requireInternalUser: mocks.auth }));
vi.mock("../supabaseServer", () => ({ supabaseServer: { from: mocks.from } }));
vi.mock("../amazonSettlementStore", () => ({
  listSettlements: mocks.list,
  ensureSettlementTasks: mocks.task,
}));

const blake = {
  id: "6ac302b8-72e2-4595-a960-8b3d429c5266",
  access: "owner",
  email: "ops@example.com",
} as const;
const julie = {
  id: "9cd4e0ad-ae24-451b-9bbf-332b4e4dfad5",
  access: "admin",
  email: "accounts@example.com",
} as const;
const catalog = { id: "catalog-user", access: "admin", email: "creative@example.com" } as const;
const path = "/accounting/amazon-payments";
const req = () => new Request("https://fmg.example/api/accounting/amazon-settlements");
const spec = { dataset: "amazon_settlements", columns: ["total"] };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.list.mockResolvedValue({ entries: [] });
  mocks.auth.mockResolvedValue(catalog);
});
describe("Amazon Payments authorization", () => {
  it.each([blake, julie])("permits an approved $access after authenticated staff sign-in", async (p) => {
    mocks.auth.mockResolvedValue(p);
    expect(canUseAmazonPayments(p.id, p.access)).toBe(true);
    expect((await GET(req())).status).toBe(200);
    expect(mocks.list).toHaveBeenCalledOnce();
    expect(datasetsForRole(p.access, p.id)).toContain(spec.dataset);
    expect(canOpenPath(p.access, path + "/test", true)).toBe(true);
    expect(
      getNavForRole(p.access, true)
        .flatMap((s) => s.items)
        .some((i) => i.href === path),
    ).toBe(true);
  });
  it("does not preserve access after a change of role or grant it for a name or a new owner", () => {
    expect(canUseAmazonPayments(blake.id, "operations")).toBe(false);
    expect(canUseAmazonPayments(julie.id, null)).toBe(false);
    expect(canUseAmazonPayments("Julie", "admin")).toBe(false);
    expect(canUseAmazonPayments("new-id", "owner")).toBe(false);
    expect(canUseAmazonPayments(undefined, "owner")).toBe(false);
  });
  it("leaves unrelated admin and catalog tools available", () => {
    expect(canEditCatalog(catalog.access)).toBe(true);
    expect(canOpenPath("admin", "/products")).toBe(true);
    expect(canOpenPath("admin", "/accounting/faire-payouts")).toBe(true);
    expect(canOpenPath("admin", "/amazon-payments")).toBe(false);
    expect(canOpenPath("admin", path + "/123")).toBe(false);
    expect(canOpenPath("operations", path, true)).toBe(false);
    expect(getAllowedPaths("admin")).not.toContain(path);
    expect(
      getNavForRole("admin")
        .flatMap((s) => s.items)
        .some((i) => i.href === path),
    ).toBe(false);
  });
  it("rejects files, live requests, changes and manual settlement reminders before store access", async () => {
    for (const suffix of ["", "?file=1", "?settlement=1", "?investigate=1", "?parts=1"]) {
      expect((await GET(new Request(req().url + suffix))).status).toBe(403);
    }
    for (const method of [POST, PATCH, DELETE, manualTask]) expect((await method(req())).status).toBe(403);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.task).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("applies the same permission to reports, exports and Sage queries", async () => {
    expect(catalogForRole("admin", catalog.id).some((d) => d.name === spec.dataset)).toBe(false);
    expect(datasetsForRole("owner")).not.toContain(spec.dataset);
    await expect(runQuery(spec, "admin", { maxRows: 1, viewerId: catalog.id })).rejects.toThrow(/access/);
    await expect(
      buildExport(
        { title: "Test", format: "csv", sheets: [{ name: "Sheet", query: spec }] },
        "admin",
        catalog.id,
      ),
    ).rejects.toThrow(/access/);
    const w = { id: "1", title: "Settlement", type: "table", query: spec } as const;
    expect(await runWidget(w, "admin", 1, catalog.id)).toMatchObject({ ok: false });
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("does not expose activity snapshots or counts to a catalog admin", async () => {
    const q = {
      select: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      data: [],
      count: 0,
    };
    mocks.from.mockReturnValue(q);
    await activity(new Request("https://fmg.example/api/activity?table=amazon_settlements"));
    expect(q.neq).toHaveBeenCalledWith("table_name", spec.dataset);
  });
  it("checks all settlement report recipients including mixed delivery lists", () => {
    const profiles = [blake, julie, catalog];
    expect(allPaymentRecipientsAllowed([julie.email, blake.email], profiles)).toBe(true);
    expect(allPaymentRecipientsAllowed([julie.email, catalog.email], profiles)).toBe(false);
    expect(allPaymentRecipientsAllowed([julie.email], [{ ...julie, access: "user" }])).toBe(false);
    expect(allPaymentRecipientsAllowed([], profiles)).toBe(false);
  });
});
