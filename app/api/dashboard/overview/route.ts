import { canUseAmazonPayments } from "@/lib/amazonPaymentAccess";
import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { getDashboardOverview } from "@/lib/dashboardOverview";
import { supabaseServer } from "@/lib/supabaseServer";
import { PEOPLE, canSwitchDashboards, isDashboardPerson } from "@/lib/dashboardPeople";

export const runtime = "nodejs";

/**
 * GET /api/dashboard/overview?brand=all|NI|Sassy&from=yyyy-mm-dd&to=yyyy-mm-dd
 *
 * Recent orders, outstanding support tickets, pending wholesale applications
 * and the dated items for the dashboard calendar. See lib/dashboardOverview.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const brandParam = params.get("brand");
  const brand = brandParam === "NI" || brandParam === "Sassy" ? brandParam : null;

  const today = new Date();
  const fallbackFrom = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
  const fallbackTo = new Date(today.getTime() + 60 * 86_400_000).toISOString().slice(0, 10);
  const from = DAY.test(params.get("from") ?? "") ? (params.get("from") as string) : fallbackFrom;
  const to = DAY.test(params.get("to") ?? "") ? (params.get("to") as string) : fallbackTo;

  // The Accounting pages are owner / admin only, so the card is too.
  const { data: profile } = await supabaseServer
    .from("profiles")
    .select("access")
    .eq("id", user.id)
    .maybeSingle();
  let payments = canUseAmazonPayments(user.id, user.access);
  let access = (profile as { access: string | null } | null)?.access ?? "";

  // ?as=<person>: Blake viewing someone else's dashboard sees it with their
  // role, so it shows only what they'd see. Ignored for everyone else.
  const as = params.get("as");
  if (as && isDashboardPerson(as) && canSwitchDashboards(user.id)) {
    const person = PEOPLE.find((p) => p.key === as)!;
    const { data: theirs } = await supabaseServer
      .from("profiles")
      .select("id, access")
      .ilike("first_name", person.name)
      .neq("access", "rep")
      .limit(1)
      .maybeSingle();
    access = (theirs as { access: string | null } | null)?.access ?? person.access;
    payments = payments && canUseAmazonPayments(theirs?.id, access);
  }
  const includeAccounting = access === "owner" || access === "admin";

  try {
    return NextResponse.json(
      await getDashboardOverview({ brand, from, to, includeAccounting, payments, isOwner: access === "owner" }),
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Couldn't load the dashboard." },
      { status: 500 },
    );
  }
}
