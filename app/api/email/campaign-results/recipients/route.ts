import type { UserRole } from "@/components/UserContext";
import { canOpenPath } from "@/components/navConfig";
import { buildExport, type ExportSheet } from "@/lib/assistant/reportExport";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer as db } from "@/lib/supabaseServer";
import {
  addressesWithoutSend, sortRecipients, type CampaignInfo, type UnsentRecipient,
} from "@/lib/email/campaignRecipients";

export const runtime = "nodejs";
export const maxDuration = 120;
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const headers = { "Cache-Control": "private, no-store" };
const pageSize = 500;
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });

function sheets(c: CampaignInfo, rows: UnsentRecipient[]): ExportSheet[] {
  const result: ExportSheet[] = [{
    name: "All not sent",
    table: {
      columns: ["Customer", "Email", "Status", "Reason", "Reason source", "Also sent to this address", "Original send detail",
        "Customer reference", "Audience", "Campaign date (CT)", "Subject", "Brand", "Test send", "Campaign ID"],
      rows: rows.map(r => [
        r.customer_name, r.email, r.status, r.reason, r.reason_source,
        r.also_sent == null ? null : r.also_sent ? "Yes" : "No", r.detail, r.customer_ref,
        r.customer_type, c.campaign_date, c.subject_template, c.brand, c.is_test ? "Yes" : "No", c.id,
      ]),
    },
  }];
  if (!c.is_test) {
    const unique = (group: UnsentRecipient[], key: "status" | "reason" | "reason_source") =>
      [...new Set(group.map(r => r[key]))].join(", ");
    result.push({
      name: "Addresses without a send",
      table: {
        columns: ["Email", "Customer records", "Status", "Reason", "Reason source", "Campaign date (CT)", "Subject"],
        rows: [...addressesWithoutSend(rows).values()].map(group => [
          group[0].email, group.length, unique(group, "status"), unique(group, "reason"), unique(group, "reason_source"),
          c.campaign_date, c.subject_template,
        ]),
      },
    });
  }
  return result;
}

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return fail("Sign in to view recipients.", 401);
  const role = user.access as UserRole;
  if (!canOpenPath(role, "/automations/cohorts")) return fail("Campaign Results access required.", 403);

  const params = new URL(request.url).searchParams;
  const id = params.get("campaign") ?? "";
  const excel = params.get("format") === "xlsx";
  let after = excel ? null : params.get("after");
  if (!uuid.test(id) || (after !== null && !uuid.test(after))) return fail("Invalid campaign or page.", 400);

  try {
    const job = await db.from("email_campaign_sends")
      .select("id,subject_template,brand,campaign_date,is_test,status").eq("id", id).maybeSingle();
    if (job.error) throw job.error;
    if (!job.data) return fail("Campaign not found.", 404);
    const campaign = job.data as CampaignInfo;
    const rows: UnsentRecipient[] = [];
    // Page by the unique recipient key, even when names and addresses repeat.
    // An Excel request always starts from the beginning and reads every page.
    do {
      let query = db.from("email_campaign_exceptions")
        .select("recipient_id,customer_ref,customer_name,customer_type,email,status,reason,reason_source,detail,also_sent")
        .eq("campaign_id", id).order("recipient_id").limit(pageSize + 1);
      if (after) query = query.gt("recipient_id", after);
      const { data, error } = await query;
      if (error) throw error;
      const page = (data ?? []) as UnsentRecipient[];
      rows.push(...page.slice(0, pageSize));
      after = page.length > pageSize ? page[pageSize - 1].recipient_id : null;
      if (!excel) return Response.json({ campaign, rows, next: after }, { headers });
    } while (after);

    const file = await buildExport({ title: "Campaign recipients", format: "xlsx", sheets: sheets(campaign, sortRecipients(rows)) }, role, user.id);
    return new Response(file.body as BodyInit, { headers: {
      ...headers, "Content-Type": file.contentType,
      "Content-Disposition": `attachment; filename="FMG-not-sent-${campaign.campaign_date}-${id.slice(0, 8)}.xlsx"`,
    } });
  } catch {
    return fail("Could not load the complete report. Please try again.", 500);
  }
}
