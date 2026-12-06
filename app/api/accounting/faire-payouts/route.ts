import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { getAllowedPaths } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import {
  FAIRE_PAYOUTS_PATH,
  getFairePayment,
  listFairePayments,
  setFairePaymentsInQbo,
  syncFairePayoutOrders,
} from "@/lib/fairePayoutsStore";

export const runtime = "nodejs";
// Refresh pulls from Faire (seconds when incremental; up to ~90s on a first backfill).
export const maxDuration = 300;

/**
 * Accounting → Faire Payouts.
 *
 * One customer payment per paid Faire order, identified by the Faire order
 * number (display id).
 *
 * GET                         → { ready, ticksReady, payments, lastSyncedAt }  (newest first)
 * GET ?order=<order number>    → { payment }  (one customer payment, for its own page)
 * POST ?refresh=1              → sync paid orders from Faire now (same as the hourly cron)
 * PATCH { orders[], entered }  → tick / untick "Entered in QBO" for those payments
 *
 * Owner/admin (gated like the page).
 */

async function authorize(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return null;
  return getAllowedPaths(user.access as UserRole).includes(FAIRE_PAYOUTS_PATH) ? user : null;
}

export async function GET(request: Request) {
  if (!(await authorize(request))) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  try {
    const order = new URL(request.url).searchParams.get("order");
    if (order) {
      const payment = await getFairePayment(order);
      if (!payment) {
        return NextResponse.json(
          { error: "No Faire payment for that order number. Go back to Faire Payouts and open it from the list." },
          { status: 404 },
        );
      }
      return NextResponse.json({ payment });
    }
    return NextResponse.json(await listFairePayments());
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Couldn't load the payments. Reload the page to try again." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  if (!(await authorize(request))) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  if (new URL(request.url).searchParams.get("refresh") !== "1") {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }
  try {
    return NextResponse.json(await syncFairePayoutOrders());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't refresh from Faire." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const user = await authorize(request);
  if (!user) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { orders?: unknown; entered?: unknown };
  if (!Array.isArray(body.orders) || typeof body.entered !== "boolean") {
    return NextResponse.json({ error: "Send { orders: [...], entered: true|false }." }, { status: 400 });
  }
  try {
    await setFairePaymentsInQbo(body.orders.map(String), body.entered, user.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save that." }, { status: 500 });
  }
}
