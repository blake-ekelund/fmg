import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { synapseConfigured, feesConfigured, getRecentShippedOrders, getOrderFees, type OrderFees } from "@/lib/pointb";
import { collectFeeCodes } from "@/lib/pointbFieldMap";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET /api/pointb/field-check
 *
 * Drift detection for the daily field-map review: sample a few recent Point B
 * orders, collect the charge codes their `order/fees` returns, and flag any code
 * NOT in the known contract (KNOWN_FEE_CODES) — i.e. Point B added a new fee type
 * that would change the freight math. Each code lists the orders it came from.
 * Read-only, admin-gated, always JSON.
 */
export async function GET(request: Request) {
  try {
    const user = await requireInternalUser(request);
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

    if (!synapseConfigured() || !feesConfigured()) {
      return NextResponse.json({ connected: false });
    }

    const ships = (await getRecentShippedOrders(30)).slice(0, 5);
    const sampled: Array<{ po: string; fees: OrderFees }> = [];

    for (const s of ships) {
      const fees = await getOrderFees(s.orderid).catch(() => null);
      if (fees) sampled.push({ po: s.po, fees });
    }

    const feeCodes = collectFeeCodes(sampled);

    return NextResponse.json({
      connected: true,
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
