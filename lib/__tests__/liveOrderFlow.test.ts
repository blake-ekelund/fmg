import { describe, expect, it, vi } from "vitest";
import {
  FLOW_START, FLOW_START_AT, amazonOrderIds, classifyOrder, flowCutoff, routeFor, salesIndex, stepRows, totals,
  type FaireReceipt, type FlowItem, type PortalOrder, type SalesOrder,
} from "@/lib/liveOrderFlow";
import { GET } from "@/app/api/storefront-orders/flow/route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), load: vi.fn(), payments: vi.fn() }));
vi.mock("@/lib/email/server-auth", () => ({ requireInternalUser: mocks.auth }));
vi.mock("@/lib/liveOrderFlowServer", () => ({ loadOrderFlow: mocks.load }));
vi.mock("@/lib/amazonPaymentAccess", () => ({ canUseAmazonPayments: mocks.payments }));

const time = { now: Date.parse("2027-01-01T16:00Z"), today: "2027-01-01", fishbowlAt: "2027-01-01T12:00Z" };
const base: PortalOrder = {
  id: "test", source: "storefront", store: "ni", number: 100, channel: "d2c",
  created_at: "2026-12-27T10:00Z", status: "new", payment_status: "paid",
};
const so: SalesOrder = { id: 1, num: "1200", customerpo: "NI-100", status: "Issued", datecompleted: null };
const shipped = { tracking_code: "TEST", shipped_at: "2026-12-30T10:00Z" };
const classify = (o: Partial<PortalOrder>, sales: SalesOrder[] = [], receipt?: FaireReceipt) =>
  classifyOrder({ ...base, ...o }, salesIndex(sales), time, receipt ? new Map([[receipt.display_id, receipt]]) : new Map())!;

describe("live order flow", () => {
  it("starts at midnight Central on December 1 for both stores and both marketplaces", () => {
    expect(FLOW_START_AT).toBe("2026-12-01T06:00:00.000Z");
    for (const spec of [{ store: "ni" }, { store: "sassy" }, { source: "faire" }, { source: "markettime" }]) {
      expect(classify({ ...spec, created_at: "2026-12-01T05:59:59.999Z" })).toBeNull();
      expect(classify({ ...spec, created_at: FLOW_START_AT }).date).toBe("2026-12-01");
      expect(classify({ ...spec, created_at: "2026-12-02T04:15:00Z" }).date).toBe("2026-12-01");
    }
  });
  it("keeps the fixed start across years and clamps every rolling window to that start", () => {
    expect(flowCutoff("2028-03-05T17:00Z", 0)).toBe("2026-12-01");
    expect(flowCutoff("2027-01-01T17:00Z", 90)).toBe("2026-12-01");
    expect(flowCutoff("2027-01-01T17:00Z", 30)).toBe("2026-12-03");
    expect(flowCutoff("2027-01-01T03:00Z", 7)).toBe("2026-12-25");
  });
  it("counts only December onward in the first Amazon report while preserving the full file", () => {
    const report = "transaction-type\torder-id\tposted-date\nOrder\tA-11\t2026-11-30\nOrder\tA-12\t2026-12-01\nOrder\tA-12\t2026-12-02\nOrder\tA-13\t2026-12-03";
    expect(amazonOrderIds(report, FLOW_START)).toEqual(["A-12", "A-13"]);
    expect(amazonOrderIds(report)).toEqual(["A-11", "A-12", "A-13"]);
    expect(amazonOrderIds("transaction-type\torder-id\nOrder\tA-11", FLOW_START)).toBeNull();
  });
  it("excludes carts, prebooks, archival and cancellations, retaining unpaid wholesale and imported business", () => {
    for (const spec of [{ payment_status: "unpaid" }, { source: "prebook" }, { status: "cancelled" },
      { cancelled_at: base.created_at }, { archived_at: base.created_at }, { source: "unrelated" }]) {
      expect(routeFor({ ...base, ...spec })).toBeNull();
    }
    expect(classify({ store: "sassy", channel: "wholesale", payment_status: "unpaid" }).path).toBe("wholesale");
    expect(classify({ source: "faire" }).channel).toBe("faire");
  });
  it("uses explicit SO links first and blocks ambiguous exact PO matches", () => {
    const other = { ...so, id: 2, num: "2200", status: "Estimate" };
    expect(classify({}, [so, other]).reason).toContain("Conflicting");
    expect(classify({ fishbowl_estimate_num: "2200" }, [so, other]).step).toBe("issue");
    expect(classify({ fishbowl_entered_by: "Reconciled from Fishbowl SO 1200" }, [so, other]).step).toBe("dispatch");
    expect(classify({ source: "markettime", external_ref: "record1", external_po: "54802" },
      [{ ...so, customerpo: "54802-MKTTIME" }]).step).toBe("dispatch");
    expect(classify({ source: "markettime", external_ref: "record1" }, [{ ...so, customerpo: "record11" }]).step).toBe("checks");
  });
  it.each([["ni", "NI-100", "100-NI"], ["sassy", "SASSY-100", "100-SA"]])(
    "matches current and earlier POs on %s and shows the actual Fishbowl PO", (store, ref, po) => {
      for (const customerpo of [ref, po, "D2C-" + po]) {
        expect(classify({ store }, [{ ...so, customerpo }])).toMatchObject({
          step: "dispatch", ref, po: customerpo, so: so.num,
        });
      }
      expect(classify({ store, channel: "wholesale" }, [{ ...so, customerpo: "B2B-" + po }]).so).toBe(so.num);
      expect(classify({ store }, [{ ...so, customerpo: "B2B-" + po }]).so).toBeUndefined();
    },
  );
  it("waits for the next sync, highlights old unmatched entries and ignores stale holds after entry", () => {
    expect(classify({ fishbowl_stock_hold: "hold" }).reason).toContain("Stock");
    expect(classify({ fishbowl_stock_hold: "hold" }, [so]).step).toBe("dispatch");
    expect(classify({ fishbowl_entered_at: "2027-01-01T15:50Z" }).state).toBe("waiting");
    expect(classify({ fishbowl_entered_at: base.created_at }).state).toBe("attention");
    expect(classify({ created_at: "2027-01-01T15:50Z" }).state).toBe("waiting");
  });
  it("separates a held estimate, warehouse progress, a label, a shipment and missing tracking", () => {
    expect(classify({}, [{ ...so, status: "Estimate" }])).toMatchObject({ state: "attention", step: "issue" });
    expect(classify({}, [{ ...so, status: "In Progress" }])).toMatchObject({ state: "waiting", step: "pack" });
    expect(classify({ scheduled_ship_date: "2026-12-31" }, [so]).state).toBe("attention");
    expect(classify({}, [{ ...so, label: true }]).step).toBe("finalize");
    expect(classify({}, [{ ...so, label: true, shipped: true }]).step).toBe("tracking");
    expect(classify({}, [{ ...so, status: "Fulfilled" }]).state).toBe("attention");
    expect(classify(shipped, [{ ...so, status: "Cancelled" }]).step).toBe("checks");
  });
  it("never accepts a marketplace paid flag as proof of collection", () => {
    const mt = classify({ ...shipped, source: "markettime" });
    expect(mt).toMatchObject({ step: "confirmMT", check: "mtCash", state: "verify" });
    expect(stepRows([mt], "mtCash")).toEqual([mt]);
    expect(stepRows([mt], "markettime")).toEqual([mt]);
    const faire = { ...shipped, source: "faire", external_ref: "abc" };
    const paid = { display_id: "abc", paid_at: "2026-12-31", qbo_entered_at: null };
    expect(classify(faire).step).toBe("confirmFaire");
    expect(classify(faire, [], paid)).toMatchObject({ step: "faireCash", payout: "/accounting/faire-payouts/abc" });
    expect(classify(faire, [], { ...paid, qbo_entered_at: "2027-01-01" })).toMatchObject({ step: "bank", state: "verify" });
  });
  it("separates D2C notifications, future terms and overdue wholesale invoices", () => {
    const wholesale = { ...shipped, channel: "wholesale", payment_status: "unpaid" };
    expect(classify(shipped).step).toBe("notify");
    expect(classify({ ...shipped, shipped_email_at: base.created_at }).step).toBe("stripe");
    expect(classify(wholesale)).toMatchObject({ step: "bill", state: "attention" });
    expect(classify({ ...wholesale, invoice_due_at: "2027-01-31" }).state).toBe("waiting");
    expect(classify({ ...wholesale, invoice_due_at: "2026-12-31" }).state).toBe("attention");
    expect(classify({ ...wholesale, charged_at: "2027-01-01" }).step).toBe("stripe");
  });
  it("counts distinct Amazon sales, excludes adjustments and keeps missing periods separate", () => {
    const file = "transaction-type\torder-id\nOrder\tA-11\nOrder\tA-11\nRefund\tA-12\nFee\tA-13\nOrder\tA-14";
    expect(amazonOrderIds(file)).toEqual(["A-11", "A-14"]);
    expect(amazonOrderIds("missing headers")).toBeNull();
    expect(amazonOrderIds(file + "\nOrder\t")).toBeNull();
    const period: FlowItem = { ...classify({}), path: "amazon", channel: "amazon", step: "book", orderIds: amazonOrderIds(file) };
    const rows: FlowItem[] = [period, { ...period, id: "other", orderIds: ["A-11"] },
      { ...period, id: "due", step: "upload", orderIds: null }, classify({})];
    expect(totals(rows)).toEqual({ orders: 3, periods: 1 });
    expect(stepRows(rows, "report")).toHaveLength(2);
    expect(stepRows(rows, "upload")).toHaveLength(1);
  });
});

describe("order flow endpoint", () => {
  const request = new Request("https://example.test/api/storefront-orders/flow?amazon=true");
  it("denies unauthenticated and non-Orders users before any read", async () => {
    for (const [user, status] of [[null, 401], [{ access: "investor" }, 403], [{ access: "rep" }, 403]] as const) {
      mocks.auth.mockResolvedValueOnce(user);
      expect((await GET(request)).status).toBe(status);
    }
    expect(mocks.load).not.toHaveBeenCalled();
  });
  it("guards payment records on the server independently and prevents shared caching", async () => {
    for (const [role, amazon, faire] of [["operations", false, false], ["admin", false, true], ["owner", true, true]] as const) {
      mocks.auth.mockResolvedValueOnce({ id: "user", access: role });
      mocks.payments.mockReturnValueOnce(amazon);
      mocks.load.mockResolvedValueOnce({ items: [] });
      const res = await GET(request);
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(mocks.load).toHaveBeenLastCalledWith({ amazon, faire });
    }
  });
  it("does not substitute zero counts or leak errors on a failed query", async () => {
    mocks.auth.mockResolvedValueOnce({ id: "user", access: "operations" });
    mocks.load.mockRejectedValueOnce(new Error("private"));
    const res = await GET(request);
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("private");
  });
});
