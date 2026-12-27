import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { synapseConfigured, feesConfigured, getRecentShippedOrders, getOrderFeesMany } from "@/lib/pointb";
import { collectFeeCodes } from "@/lib/pointbFieldMap";

export const runtime = "nodejs";
export const maxDuration = 60;

const WINDOW_DAYS = 30;
const SAMPLE = 50; // newest shipments checked, about a week's worth
const shippedAt = (s: { dateShipped: string | null }) => Date.parse(s.dateShipped ?? "") || 0;

/**
 * GET /api/pointb/field-check
 *
 * Drift detection for the daily field-map review: take the newest shipped Point B
 * orders, collect the charge codes their `order/fees` returns, and flag any code
 * NOT in the known contract (KNOWN_FEE_CODES) — i.e. Point B added a new fee type
 * that would change the freight math. Each code lists the orders it came from.
 * If Point B can't be read this returns a 502, never an all-clear.
 * Read-only, admin-gated, always JSON.
 */
export async function GET(request: Request) {
  try {
    const user = await requireInternalUser(request);
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

    if (!synapseConfigured() || !feesConfigured()) {
      return NextResponse.json({ connected: false });
    }

    let ships, feesMap;
    try {
      // Synapse returns shipments in order-number order, so sort before sampling.
      ships = (await getRecentShippedOrders(WINDOW_DAYS, { strict: true }))
        .sort((a, b) => shippedAt(b) - shippedAt(a))
        .slice(0, SAMPLE);
      feesMap = await getOrderFeesMany(ships.map((s) => s.orderid), 5);
      if (ships.length > 0 && feesMap.size === 0) throw new Error("no charges came back");
    } catch (e) {
      console.error("[pointb field-check]", e);
      return NextResponse.json(
        { error: "Point B didn't respond, so its charges weren't checked. Reload the page to try again." },
        { status: 502 },
      );
    }

    const sampled = ships.flatMap((s) => {
      const fees = feesMap.get(s.orderid);
      return fees ? [{ po: s.po, fees }] : [];
    });

    const feeCodes = collectFeeCodes(sampled);

    return NextResponse.json({
      connected: true,
      requested: ships.length,
      sampled: sampled.length,
      feeCodes,
      unknownCount: feeCodes.filter((f) => !f.known).length,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Field check failed." },
      { status: 500 },
    );
  }
}
