import { supabaseServer as db } from "@/lib/supabaseServer";
import { getSettlementFile, listSettlements } from "@/lib/amazonSettlementStore";
import { compareWithFishbowl, findMissingPeriods } from "@/lib/amazonSettlement";
import { stageOf } from "@/lib/orderStage";
import { fmtYmd, zonedYmd } from "@/lib/reports/dates";
import { orderRef } from "@/lib/storefrontOrder";
import {
  FLOW_START, FLOW_START_AT, amazonOrderIds, classifyOrder, poKeys, routeFor, salesIndex, salesNumber,
  type FaireReceipt, type FlowItem, type FlowSnapshot, type PortalOrder, type SalesOrder,
} from "@/lib/liveOrderFlow";

// Read the portal's synced tables only. Opening the chart must never take a
// Fishbowl seat, trigger marketplace sync, send a notification or collect funds.
const columns = [
  "id", "created_at", "number", "source", "store", "channel", "status", "payment_status",
  "shipped_at", "tracking_code", "shipped_email_at", "scheduled_ship_date", "external_ref", "external_po",
  "fishbowl_entered_at", "fishbowl_entered_by", "fishbowl_estimate_num", "fishbowl_estimate_at",
  "fishbowl_stock_hold", "fishbowl_customer", "fishbowl_customer_id", "charged_at", "invoice_sent_at", "invoice_due_at",
].join(",");

async function portalOrders() {
  const orders: PortalOrder[] = [];
  let after: string | undefined;
  for (;;) {
    let q = db.from("orders").select(columns).is("archived_at", null).is("cancelled_at", null)
      .gte("created_at", FLOW_START_AT)
      .order("id").limit(500);
    if (after) q = q.gt("id", after);
    const { data, error } = await q;
    if (error || !data) throw new Error("Order data unavailable");
    const page = data as unknown as PortalOrder[];
    orders.push(...page.filter(routeFor));
    if (page.length < 500) return orders;
    after = page[page.length - 1].id;
  }
}

// Bound query lengths and concurrency. Fail a truncated join instead of
// inventing missing orders. Only identifiers go into PostgREST filters.
async function batches<T, K extends string | number>(keys: K[], read: (batch: K[]) => Promise<T[]>) {
  const unique = [...new Set(keys)];
  const result: T[] = [];
  for (let i = 0; i < unique.length; i += 300) {
    const pages: Promise<T[]>[] = [];
    for (let j = i; j < Math.min(i + 300, unique.length); j += 75) {
      pages.push(read(unique.slice(j, j + 75)));
    }
    for (const data of await Promise.all(pages)) {
      if (data.length >= 1000) throw new Error("Incomplete order lookup");
      result.push(...data);
    }
  }
  return result;
}

async function fishbowl(orders: PortalOrder[]) {
  const lookup = (by: "num" | "customerpo", keys: string[]) =>
    batches(keys.filter((key) => /^[\w./-]{1,60}$/.test(key)), async (ids) => {
      const { data, error } = await db.from("sales_orders_raw")
        .select("id,num,customerpo,status,datecompleted").in(by, ids);
      if (error || !data) throw new Error("Fishbowl data unavailable");
      return data as SalesOrder[];
    });
  const sales = await lookup("num", orders.map((o) => salesNumber(o) || orderRef(o)));
  const direct = salesIndex(sales);
  const others = await lookup("customerpo", orders.filter((o) => !direct(o)).flatMap(poKeys));
  const byId = new Map([...sales, ...others].map((so) => [so.id, so]));
  const ids = [...byId.values()].filter((so) => stageOf(so.status) === "open").map((so) => so.id);
  const cartons = await batches(ids, async (batch) => {
    const { data, error } = await db.from("so_shipments_raw").select("soid,tracking_num,dateshipped").in("soid", batch);
    if (error || !data) throw new Error("Shipment data unavailable");
    return data;
  });
  for (const carton of cartons) {
    const so = byId.get(carton.soid);
    if (!so) continue;
    if (carton.tracking_num?.trim()) so.label = true;
    if (carton.dateshipped) so.shipped = true;
  }
  return salesIndex([...byId.values()]);
}

async function faireReceipts(orders: PortalOrder[]) {
  const refs = orders.flatMap((o) => o.source === "faire" && o.external_ref && /^[\w-]{1,60}$/.test(o.external_ref) ? [o.external_ref] : []);
  const rows = await batches(refs, async (ids) => {
    const { data, error } = await db.from("faire_payout_orders")
      .select("display_id,paid_at,qbo_entered_at").in("display_id", ids);
    if (error || !data) throw new Error("Payout data unavailable");
    return data as FaireReceipt[];
  });
  return new Map(rows.map((r) => [r.display_id, r]));
}

// Cache only the deduplicated sale IDs from private reports, never the file,
// amounts or session. Every read is gated by Amazon Payments permission.
const reportCache = new Map<string, { until: number; ids: string[] }>();
async function reportIds(id: string, postedSince?: string) {
  const key = id + "/" + (postedSince ?? "");
  const cached = reportCache.get(key);
  if (cached && cached.until > Date.now()) return cached.ids;
  const file = await getSettlementFile(id);
  const ids = file && amazonOrderIds(file.text, postedSince);
  if (ids) {
    if (reportCache.size >= 64) reportCache.delete(reportCache.keys().next().value!);
    reportCache.set(key, { until: Date.now() + 300_000, ids });
  }
  return ids;
}

async function amazonItems(today: string): Promise<FlowItem[]> {
  const { ready, items } = await listSettlements({ endingFrom: FLOW_START });
  if (!ready) throw new Error("Settlements unavailable");
  // If the first report is missing, the previous boundary can establish the
  // next expected period without loading its sales or adding it to the chart.
  const periods = items.map(({ startDate, endDate }) => ({ startDate, endDate }));
  if (!periods.some((p) => p.startDate <= FLOW_START)) {
    const prior = await db.from("amazon_settlements").select("start_date,end_date")
      .lt("end_date", FLOW_START).order("end_date", { ascending: false }).limit(1).maybeSingle();
    if (prior.error) throw new Error("Settlement dates unavailable");
    if (prior.data) periods.push({ startDate: prior.data.start_date, endDate: prior.data.end_date });
  }
  const home = "/accounting/amazon-payments";
  const common = { channel: "amazon", path: "amazon" } as const;
  const result: FlowItem[] = findMissingPeriods(periods, today).filter((gap) => gap.end >= FLOW_START).map((gap) => ({
    ...common, id: "due-" + gap.start, ref: gap.label, date: gap.end, href: home, orderIds: null,
    step: "upload", state: "attention", reason: "No report on file. Verify the period in Seller Central and upload the settlement.",
  }));
  for (let i = 0; i < items.length; i += 3) {
    const reports = await Promise.all(items.slice(i, i + 3).map(async (entry): Promise<FlowItem> => {
      const partialPeriod = entry.startDate < FLOW_START;
      const compare = compareWithFishbowl(entry);
      const booking = compare.state !== "ok" || stageOf(entry.fishbowl?.status) !== "completed";
      const posted = entry.reconciles && !!entry.qboEnteredAt;
      return {
        ...common, id: entry.settlementId, ref: entry.label, date: entry.endDate, so: entry.fishbowl?.num,
        href: home + "/" + encodeURIComponent(entry.settlementId),
        partialPeriod,
        orderIds: entry.hasFile ? await reportIds(entry.settlementId, partialPeriod ? FLOW_START : undefined).catch(() => null) : null,
        step: booking ? "book" : posted ? "bank" : "amazonCash",
        state: booking || !posted ? "attention" : "verify",
        reason: compare.state === "missing" ? "No synced Fishbowl order for this period. Check before creating one."
          : compare.state === "mismatch" ? "Check differences between the settlement and the Fishbowl order."
          : booking ? "Check the existing Fishbowl order and complete the booking."
          : !entry.reconciles ? "The settlement totals differ. Review the report."
          : !posted ? "Check the net payout and the unmarked QuickBooks entry."
          : "Marked entered in QuickBooks. Verify the bank deposit.",
      };
    }));
    result.push(...reports);
  }
  return result;
}

export async function loadOrderFlow(access: { amazon: boolean; faire: boolean }): Promise<FlowSnapshot> {
  const start = new Date();
  const today = fmtYmd(zonedYmd(start));
  const [orders, sync, amazon] = await Promise.all([
    portalOrders(),
    db.from("sales_uploads").select("created_at").eq("status", "complete").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    access.amazon ? amazonItems(today).catch(() => null) : null,
  ]);
  const [match, receipts] = await Promise.all([
    fishbowl(orders),
    access.faire ? faireReceipts(orders).catch(() => null) : null,
  ]);
  const time = { now: start.getTime(), today, fishbowlAt: sync.data?.created_at ?? null };
  const visible = receipts ?? new Map<string, FaireReceipt>();
  const items = orders.map((o) => classifyOrder(o, match, time, visible)!).concat(amazon ?? []);
  items.sort((a, b) => a.date.localeCompare(b.date));
  return {
    items, asOf: start.toISOString(), fishbowlAt: time.fishbowlAt,
    amazon: !access.amazon ? "restricted" : amazon ? "ready" : "unavailable",
    faire: !access.faire ? "restricted" : receipts ? "ready" : "unavailable",
  };
}
