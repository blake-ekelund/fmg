import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { approveNewAccount, previewNewCustomer } from "@/lib/wholesaleApproval";
import { pushOrderEstimate } from "@/lib/fishbowlEstimatePush";
import { orderRef, type StorefrontOrder } from "@/lib/storefrontOrder";
import { loadProfile } from "@/lib/wholesaleOnboarding";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * GET  /api/partners/approve?id=…  → what approving would create: the
 *      Fishbowl customer name, the territory it gets and why, the addresses.
 * POST /api/partners/approve { id }                      → create the
 *      Fishbowl customer, approve + link the account, push its waiting orders.
 * POST /api/partners/approve { id, link: { id, name } }  → the shop is already
 *      in Fishbowl: link to that customer instead, approve, push its orders.
 */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required." }, { status: 400 });
  try {
    return NextResponse.json(await previewNewCustomer(admin, id));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  const body = (await request.json().catch(() => null)) as {
    id?: string;
    link?: { id?: string; name?: string };
  } | null;
  if (!body?.id) return NextResponse.json({ error: "id is required." }, { status: 400 });
  const by = user.email ?? user.id;

  try {
    if (!body.link) {
      return NextResponse.json(await approveNewAccount(admin, body.id, by));
    }

    // Link to an existing Fishbowl customer Julie picked.
    const name = body.link.name?.trim();
    if (!name) return NextResponse.json({ error: "Pick a Fishbowl customer to link." }, { status: 400 });
    const profile = await loadProfile(admin, body.id);
    if (!profile) return NextResponse.json({ error: "Account not found." }, { status: 404 });
    const { error } = await admin
      .from("storefront_profiles")
      .update({
        wholesale_status: "approved",
        customer_kind: "returning",
        customer_kind_at: new Date().toISOString(),
        fishbowl_customer: name,
        fishbowl_customer_id: body.link.id ?? null,
      })
      .eq("id", body.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const { data: waiting } = await admin
      .from("orders")
      .select("*")
      .eq("profile_id", body.id)
      .eq("channel", "wholesale")
      .is("fishbowl_entered_at", null)
      .neq("status", "cancelled");
    const pushed: Array<{ ref: string; soNum: string }> = [];
    const held: Array<{ ref: string; why: string }> = [];
    for (const order of (waiting ?? []) as StorefrontOrder[]) {
      try {
        const r = await pushOrderEstimate(admin, order, name, `${by} (approval)`);
        pushed.push({ ref: orderRef(order), soNum: r.soNum });
      } catch (e) {
        held.push({ ref: orderRef(order), why: e instanceof Error ? e.message : String(e) });
      }
    }
    return NextResponse.json({ customer: name, linked: true, pushed, held });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
