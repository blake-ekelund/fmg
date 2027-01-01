import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { canUseAmazonPayments } from "@/lib/amazonPaymentAccess";
import { loadOrderFlow } from "@/lib/liveOrderFlowServer";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Sign in to see orders." }, { status: 401, headers });
  const role = user.access as UserRole | null;
  if (!canOpenPath(role, "/storefronts/order-flow")) {
    return NextResponse.json({ error: "Orders access required." }, { status: 403, headers });
  }
  try {
    const snapshot = await loadOrderFlow({
      amazon: canUseAmazonPayments(user.id, user.access),
      faire: canOpenPath(role, "/accounting/faire-payouts"),
    });
    return NextResponse.json(snapshot, { headers });
  } catch {
    return NextResponse.json({ error: "Could not read orders or Fishbowl. Please refresh." }, { status: 503, headers });
  }
}
