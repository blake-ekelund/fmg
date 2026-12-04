import { NextResponse } from "next/server";
import { isStorefrontRequest } from "@/lib/storefrontSecret";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { checkProof, issueProofCode, proofOptions } from "@/lib/wholesaleProof";

export const runtime = "nodejs";

/**
 * POST /api/storefront-accounts/proof
 *   { profile_id, action: "options" }                → what they can prove with
 *   { profile_id, action: "send" }                   → a code for the email on file
 *   { profile_id, action: "check", code | order_number } → linked, or a try used
 *
 * A shop that said "that's us" about an existing Fishbowl customer proves it
 * (lib/wholesaleProof.ts) and is linked on the spot instead of waiting for
 * Julie. "send" returns the address and code for the STORE's server to email —
 * neither is ever shown to the buyer. Store-only (Bearer
 * STOREFRONT_NOTIFY_SECRET); the customer is always worked out here from the
 * profile, never named by the request.
 */
export async function POST(request: Request) {
  if (!isStorefrontRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  const body = (await request.json().catch(() => null)) as {
    profile_id?: string;
    action?: string;
    code?: string;
    order_number?: string;
  } | null;
  if (!body?.profile_id || !["options", "send", "check"].includes(body.action ?? "")) {
    return NextResponse.json({ error: 'Send { profile_id, action: "options" | "send" | "check" }.' }, { status: 400 });
  }
  try {
    if (body.action === "options") return NextResponse.json(await proofOptions(admin, body.profile_id));
    if (body.action === "send") return NextResponse.json(await issueProofCode(admin, body.profile_id));
    if (!body.code && !body.order_number) {
      return NextResponse.json({ error: "Send a code or an order_number to check." }, { status: 400 });
    }
    return NextResponse.json(
      await checkProof(admin, body.profile_id, { code: body.code, orderNumber: body.order_number }),
    );
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
