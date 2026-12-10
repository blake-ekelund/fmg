import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { resolvePortalAgency } from "@/lib/email/server-auth";
import { customFields } from "@/lib/salesCube";
import { buildCommissionMonths, commissionRatePct, netSales, type CommissionLine, type CommissionOrder, type CommissionStatement } from "@/lib/commissions";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET /api/portal/commissions?year=2026 → the rep agency's commission earned
 * for the year, by the sales report workbook's rules (lib/commissions.ts).
 *
 * An order belongs to the agency named in ITS "Order Agency Code", so this
 * reads every fulfilled order of the year and keeps the agency's own. Only
 * those orders, and nothing about other agencies, are sent.
 */
export async function GET(request: Request) {
  const rep = await resolvePortalAgency(request);
  if (!rep) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const agency = String(rep.agencyCode);

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const thisYear = Number(today.slice(0, 4));
  const asked = Number(new URL(request.url).searchParams.get("year"));
  const year = Number.isInteger(asked) && asked >= 2023 && asked <= thisYear ? asked : thisYear;

  try {
    type Ord = {
      id: number | null;
      num: string | null;
      customerid: string | null;
      customerpo: string | null;
      shiptoname: string | null;
      billtoname: string | null;
      datecompleted: string | null;
      customfields: unknown;
    };
    const mine: Ord[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabaseServer
        .from("sales_orders_raw")
        .select("id, num, customerid, customerpo, shiptoname, billtoname, datecompleted, customfields")
        .eq("status", "Fulfilled")
        .gte("datecompleted", `${year}-01-01`)
        .lt("datecompleted", `${year + 1}-01-01`)
        // A stable order is required: paging without one silently drops rows.
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      for (const o of (data ?? []) as Ord[]) {
        if (o.id != null && customFields(o.customfields)["Order Agency Code"] === agency) mine.push(o);
      }
      if (!data || data.length < 1000) break;
    }

    const linesBySo = new Map<number, CommissionLine[]>();
    const soIds = mine.map((o) => o.id!);
    for (let i = 0; i < soIds.length; i += 150) {
      const slice = soIds.slice(i, i + 150);
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabaseServer
          .from("so_items_raw")
          .select("soid, totalprice, typename")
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

    const orders: CommissionOrder[] = mine.map((o) => ({
      num: o.num,
      customerid: o.customerid,
      customer: (o.shiptoname || o.billtoname || "").trim(),
      po: o.customerpo,
      completed: String(o.datecompleted).slice(0, 10),
      netSales: netSales(linesBySo.get(o.id!) ?? []),
    }));

    const ratePct = commissionRatePct(agency);
    const statement: CommissionStatement = { year, ratePct, months: buildCommissionMonths(orders, { year, ratePct, today }) };
    return NextResponse.json({ ...statement, thisYear });
  } catch (e) {
    console.error("[portal/commissions]", e);
    return NextResponse.json({ error: "Couldn't load commissions. Refresh the page to try again." }, { status: 500 });
  }
}
