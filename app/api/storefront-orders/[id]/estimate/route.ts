import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { fishbowlConfigured } from "@/lib/fishbowl";
import { pushOrderEstimate, recordStockHold, StockHoldError } from "@/lib/fishbowlEstimatePush";
import { isImportedOrder, type StorefrontOrder } from "@/lib/storefrontOrder";
import { bookingsForOrders, orderFieldsFor } from "@/lib/wholesaleApproval";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/storefront-orders/[id]/estimate
 *
 * Push a storefront order into Fishbowl as an ESTIMATE (SO status 10) via the
 * SalesOrderDetails import — the replacement for hand-keying orders. Pilot
 * phase: the request names the Fishbowl customer explicitly and only the two
 * test customers are allowed, so a mis-mapped name can't touch real accounts
 * (the import auto-creates unknown customers — createEstimate blocks that
 * too). Widen PILOT_CUSTOMERS (or drop the allowlist for a real
 * account-number mapping) when the test phase ends.
 *
 * On success the order is stamped the same way the manual "Mark in Fishbowl"
 * action does (fishbowl_entered_at/by), so it drops out of the Needs-Fishbowl
 * queue and the digest; the estimate number/time also land in
 * fishbowl_estimate_num/_at when those columns exist (see the SQL in the
 * session notes — added manually in the wholesale project, like the prebook
 * table was).
 */

const PORTAL_OFFLINE =
  "Supabase isn't connected — set NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env.local.";

const PILOT_CUSTOMERS = ["TEST CUSTOMER #1", "TEST CUSTOMER #2"];

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  if (!fishbowlConfigured()) {
    return NextResponse.json(
      { error: "Fishbowl isn't configured (FISHBOWL_API_URL / _USER / _PASS)." },
      { status: 500 }
    );
  }

  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: PORTAL_OFFLINE }, { status: 500 });

  const body = (await request.json().catch(() => ({}))) as {
    customerName?: string;
    /** Push although Point B is short — a person's deliberate override, sent
     *  by the "Push anyway" button after the hold has been shown to them. */
    ignoreStock?: boolean;
  };

  const { id } = await params;
  const { data: order, error } = await admin
    .from("orders")
    .select("*")
    .eq("id", id)
    .maybeSingle<StorefrontOrder>();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });

  // Customer selection by source:
  //  - Marketplace (Faire/MarketTime): ALWAYS the matched/assigned customer on
  //    the order — pushing under a real account is the whole point, and this
  //    endpoint is the deliberate human "push it" action (no auto-push).
  //  - Storefront: still the pilot allowlist until real mapping lands.
  const isMarketplace = isImportedOrder(order); // incl. holiday prebooks
  // A storefront wholesale order whose account is linked books under the
  // account's own Fishbowl customer (lib/wholesaleApproval.ts).
  const booking = !isMarketplace && order.channel === "wholesale" && order.profile_id
    ? (await bookingsForOrders(admin, [order])).get(order.profile_id as string)
    : undefined;
  let customerName: string;
  if (booking) {
    customerName = booking.customer;
  } else if (isMarketplace) {
    const assigned = order.fishbowl_customer?.trim();
    if (!assigned) {
      return NextResponse.json(
        { error: "Assign a Fishbowl customer to this order first." },
        { status: 400 }
      );
    }
    customerName = assigned;
  } else {
    const picked = body.customerName?.trim();
    if (!picked || !PILOT_CUSTOMERS.includes(picked)) {
      return NextResponse.json(
        {
          error: `During the estimate pilot, pick one of: ${PILOT_CUSTOMERS.join(", ")}.`,
        },
        { status: 400 }
      );
    }
    customerName = picked;
  }

  let result;
  try {
    result = await pushOrderEstimate(
      admin,
      order,
      customerName,
      user.email ?? user.id,
      { ignoreStock: body.ignoreStock === true, orderFields: orderFieldsFor(booking) },
    );
  } catch (e) {
    // A stock hold is not a failure — it's an answer. 409 with the detail, so
    // the UI can show which lines are short and offer "Push anyway" rather
    // than dumping a red error the person can do nothing with.
    if (e instanceof StockHoldError) {
      await recordStockHold(admin, order.id, e.check).catch(() => {});
      return NextResponse.json(
        { error: e.message, stockHold: e.check, canOverride: true },
        { status: 409 },
      );
    }
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  const { data: updated } = await admin
    .from("orders")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  return NextResponse.json({ order: updated ?? order, ...result });
}
