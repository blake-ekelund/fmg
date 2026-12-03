import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { syncPrebookOrders } from "@/lib/prebookOrders";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * GET /api/cron/prebook-order-sync
 *
 * Brings open holiday prebooks into the `orders` table as wholesale orders
 * (lib/prebookOrders.ts), where the estimate sweep pushes them into Fishbowl
 * like Faire and MarketTime orders. Idempotent.
 *
 * Auth: Vercel cron Bearer CRON_SECRET, or a signed-in staff user (the Orders
 * page's "Sync prebooks" button). ?dry=1 reports without writing.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authz = request.headers.get("authorization") ?? "";
  const isCron = !!cronSecret && authz === `Bearer ${cronSecret}`;
  if (!isCron) {
    const user = await requireInternalUser(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = wholesalePortalAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  }
  const dry = new URL(request.url).searchParams.get("dry") === "1";
  try {
    return NextResponse.json(await syncPrebookOrders(admin, { dry }));
  } catch (e) {
    return NextResponse.json(
      { error: `Couldn't sync prebooks: ${e instanceof Error ? e.message : String(e)}. Try again in a minute.` },
      { status: 500 },
    );
  }
}
