import { NextResponse } from "next/server";
import { isStorefrontRequest } from "@/lib/storefrontSecret";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { checkEmailCode, issueEmailCode, shopperHistory } from "@/lib/shopperHistory";

export const runtime = "nodejs";

/**
 * POST /api/storefront-accounts/shopper
 *   { profile_id, action: "send" }          → a code for the account's own email
 *   { profile_id, action: "check", code }   → that address is confirmed, or a try used
 *   { profile_id, action: "history" }       → their earlier web orders (confirmed email only)
 *
 * A retail shopper confirms their email and then sees the web orders placed
 * with it before they had an account (lib/shopperHistory.ts). "send" returns
 * the address and code for the STORE's server to email; the code is never
 * shown to the buyer. Store-only (Bearer STOREFRONT_NOTIFY_SECRET); the email
 * is always the account's own, read here, never taken from the request.
 */
export async function POST(request: Request) {
  if (!isStorefrontRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  const body = (await request.json().catch(() => null)) as {
    profile_id?: string;
    action?: string;
    code?: string;
  } | null;
  if (!body?.profile_id || !["send", "check", "history"].includes(body.action ?? "")) {
    return NextResponse.json({ error: 'Send { profile_id, action: "send" | "check" | "history" }.' }, { status: 400 });
  }
  try {
    if (body.action === "send") return NextResponse.json(await issueEmailCode(admin, body.profile_id));
    if (body.action === "history") return NextResponse.json(await shopperHistory(admin, body.profile_id));
    if (!body.code) return NextResponse.json({ error: "Send the code to check." }, { status: 400 });
    return NextResponse.json(await checkEmailCode(admin, body.profile_id, body.code));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
