import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { resolvePortalAgency } from "@/lib/email/server-auth";
import { buildCommissionMonths, commissionableTotal, type CommissionLine, type CommissionOrder, type CommissionStatement } from "@/lib/commissions";
import { COMMISSION_TASK_PREFIX } from "@/lib/commissionReminder";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET /api/portal/commissions?year=2026 → the rep agency's estimated
 * commission statement for the year (rules in lib/commissions.ts).
 *
 * Scoped to the agency on the profile: orders are read only for the agency's
 * own customers, and the rate is the agency's own.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The agency's rate: rep_groups is keyed by agency name, the roster ties the
 *  name to the agency code. Null when either link is missing. */
async function agencyRate(agencyCode: number): Promise<number | null> {
  const [{ data: reps }, { data: groups }] = await Promise.all([
    supabaseServer.from("sales_reps" as never).select("agency").eq("agency_code", agencyCode).limit(50),
    supabaseServer.from("rep_groups" as never).select("name, commission_pct"),
  ]);
  const names = new Set(
    ((reps ?? []) as unknown as { agency: string | null }[]).map((r) => (r.agency ?? "").trim().toLowerCase()).filter(Boolean),
  );
  const code = String(agencyCode);
  const all = (groups ?? []) as unknown as { name: string | null; commission_pct: number | null }[];
  const hit =
    all.find((g) => names.has((g.name ?? "").trim().toLowerCase())) ??
    all.find((g) => (g.name ?? "").trim() === code) ??
    all.find((g) => {
      const n = (g.name ?? "").trim().toLowerCase();
      return !!n && [...names].some((a) => a.includes(n) || n.includes(a));
    });
  const pct = hit?.commission_pct == null ? null : Number(hit.commission_pct);
  return pct != null && Number.isFinite(pct) && pct > 0 ? pct : null;
}

export async function GET(request: Request) {
  const rep = await resolvePortalAgency(request);
  if (!rep) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const now = new Date();
  const today = now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const thisYear = Number(today.slice(0, 4));
  const asked = Number(new URL(request.url).searchParams.get("year"));
  const year = Number.isInteger(asked) && asked >= 2023 && asked <= thisYear ? asked : thisYear;

  try {
    const { data: custs, error: custErr } = await supabaseServer
      .from("customer_summary")
      .select("customerid, name")
      .eq("agency_code", String(rep.agencyCode))
      .order("customerid", { ascending: true })
      .limit(5000);
    if (custErr) throw new Error(custErr.message);
    const nameById = new Map(((custs ?? []) as unknown as { customerid: string; name: string }[]).map((c) => [String(c.customerid), c.name]));
    const ids = [...nameById.keys()];

    // Completed orders for those customers in the year.
    type Ord = { id: number | null; num: string | null; customerid: string | null; datecompleted: string | null };
    const orders: Ord[] = [];
    for (let i = 0; i < ids.length; i += 150) {
      const slice = ids.slice(i, i + 150);
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabaseServer
          .from("sales_orders_raw")
          .select("id, num, customerid, datecompleted")
          .in("customerid", slice)
          .gte("datecompleted", `${year}-01-01`)
          .lt("datecompleted", `${year + 1}-01-01`)
          .order("id", { ascending: true })
          .range(from, from + 999);
        if (error) throw new Error(error.message);
        orders.push(...((data ?? []) as Ord[]));
        if (!data || data.length < 1000) break;
      }
    }

    // Their lines, to leave shipping and tax out of the commissionable total.
    const linesBySo = new Map<number, CommissionLine[]>();
    const soIds = orders.map((o) => o.id).filter((x): x is number => x != null);
    for (let i = 0; i < soIds.length; i += 150) {
      const slice = soIds.slice(i, i + 150);
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabaseServer
          .from("so_items_raw")
          .select("soid, totalprice, typename, productnum, description")
          .in("soid", slice)
          .order("pk", { ascending: true })
          .range(from, from + 999);
        if (error) throw new Error(error.message);
        for (const l of (data ?? []) as (CommissionLine & { soid: number | null })[]) {
          if (l.soid == null) continue;
          (linesBySo.get(l.soid) ?? linesBySo.set(l.soid, []).get(l.soid)!).push(l);
        }
        if (!data || data.length < 1000) break;
      }
    }

    const list: CommissionOrder[] = orders
      .filter((o) => o.datecompleted && o.id != null)
      .map((o) => ({
        num: o.num,
        customerid: o.customerid,
        customer: nameById.get(String(o.customerid)) ?? "",
        completed: String(o.datecompleted).slice(0, 10),
        sales: commissionableTotal(linesBySo.get(o.id!) ?? []),
      }));

    // A month is paid once accounting completes its "Pay commissions for <Month YYYY>" task.
    const { data: tasks } = await supabaseServer
      .from("tasks")
      .select("name, status, completed")
      .like("name", `${COMMISSION_TASK_PREFIX}%`)
      .limit(200);
    const paidMonths = new Set<string>();
    for (const t of (tasks ?? []) as { name: string | null; status: string | null; completed: boolean | null }[]) {
      if (t.status !== "done" && !t.completed) continue;
      const [mName, y] = String(t.name ?? "").slice(COMMISSION_TASK_PREFIX.length).trim().split(/\s+/);
      const mi = MONTHS.indexOf(mName);
      if (mi >= 0 && /^\d{4}$/.test(y ?? "")) paidMonths.add(`${y}-${String(mi + 1).padStart(2, "0")}`);
    }

    const ratePct = await agencyRate(rep.agencyCode);
    const statement: CommissionStatement = {
      year,
      ratePct,
      months: buildCommissionMonths(list, { year, ratePct, today, paidMonths }),
    };
    return NextResponse.json({ ...statement, thisYear });
  } catch (e) {
    console.error("[portal/commissions]", e);
    return NextResponse.json({ error: "Couldn't load commissions. Refresh the page to try again." }, { status: 500 });
  }
}
