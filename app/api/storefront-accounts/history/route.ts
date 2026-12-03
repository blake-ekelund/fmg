import { NextResponse } from "next/server";
import { isStorefrontRequest } from "@/lib/storefrontSecret";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { loadProfile, orderHistory } from "@/lib/wholesaleOnboarding";

export const runtime = "nodejs";

/**
 * GET /api/storefront-accounts/history?profile_id=…
 *
 * A returning wholesale account's past Fishbowl orders (newest first, sale
 * lines only), for the store's Orders page and one-click reorder. Empty for
 * accounts that aren't linked. Store-only.
 */
export async function GET(request: Request) {
  if (!isStorefrontRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  const id = new URL(request.url).searchParams.get("profile_id");
  if (!id) return NextResponse.json({ error: "profile_id is required." }, { status: 400 });
  try {
    const profile = await loadProfile(admin, id);
    if (!profile?.fishbowl_customer_id || profile.customer_kind !== "returning") {
      return NextResponse.json({ orders: [] });
    }
    return NextResponse.json({ orders: await orderHistory(profile.fishbowl_customer_id, {
        customer: profile.fishbowl_customer,
        shop: profile.business_name,
      }) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
