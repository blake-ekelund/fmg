import { randomUUID } from "crypto";
import { after, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { recipientCounts } from "@/lib/email/bulkSend";
import { requireInternalUser } from "@/lib/email/server-auth";
import { getAccessTokenForUser } from "@/lib/email/tokens";
import {
  applyMergeFields,
  currentQuarterLabel,
  daysSince,
  firstNameOf,
  sendEmail,
  type MergeVars,
} from "@/lib/email/send";
import { publicOriginFromRequest } from "@/lib/email/origin";
import {
  buildTrackedHtmlBody,
  buildTrackedHtmlFromHtml,
} from "@/lib/email/tracking";
import { primaryEmail, parseEmailAddresses } from "@/lib/email/addresses";
import { renderBlocksToEmailHtml } from "@/lib/email/renderBlocks";
import { renderRawHtmlEmail } from "@/lib/email/rawHtml";
import { renderTextEmail } from "@/lib/email/renderText";
import { splitContactName } from "@/lib/email/mergeFields";
import type { EmailBlock } from "@/components/templates/types";
import {
  suppressionSources,
  listUnsubscribeHeaders,
  normalizeEmail,
  unsubscribeFooterHtml,
  unsubscribeUrl,
} from "@/lib/email/unsubscribe";

export const runtime = "nodejs";
// Vercel Pro caps serverless functions at ~300s. With concurrency 5 below,
// 500 recipients fit comfortably inside that.
export const maxDuration = 300;

// Send up to N recipients in parallel. Graph allows ~30 sends/s per user;
// 5 concurrent stays well under throttling thresholds and keeps a 500-message
// blast under ~3 minutes including per-message DB writes.
const SEND_CONCURRENCY = 5;

type SendRequestBody = {
  recipients: Array<{
    customer_type: "wholesale" | "d2c";
    customer_ref: string;
  }>;
  subject_template: string;
  body_template?: string;
  /** Plain text or HTML — we send as HTML, escaping is the caller's job. */
  body_format?: "text" | "html";
  /**
   * Send a block template from /templates instead of a typed body. The blocks
   * are rendered to email HTML server-side (never trust a client-rendered
   * body), so this is mutually exclusive with body_template.
   */
  block_template_id?: string;
  /**
   * Optional CC addresses applied to every recipient's email. Accepts a
   * comma/semicolon-separated string; we parse + dedupe server-side.
   */
  cc?: string;
};

type ContactRow = {
  customer_ref: string;
  email: string | null;
  name: string | null;
  city: string | null;
  state: string | null;
  channel: string | null;
  lifetime_revenue: number | null;
  lifetime_orders: number | null;
  last_order_date: string | null;
};

/**
 * Fetch the columns we need for merge-field substitution + recipient lookup,
 * for both wholesale and d2c. Each customer type lives in its own contact view.
 */
async function loadContacts(
  wholesale: string[],
  d2c: string[],
): Promise<Map<string, ContactRow & { customer_type: "wholesale" | "d2c" }>> {
  const result = new Map<string, ContactRow & { customer_type: "wholesale" | "d2c" }>();

  if (wholesale.length > 0) {
    const { data } = await supabaseServer
      .from("customer_contact_summary")
      .select(
        "customerid, email, customer_name, billto_city, billto_state, primary_channel, lifetime_revenue, order_count, last_order_date",
      )
      .in("customerid", wholesale);
    for (const r of (data ?? []) as Array<Record<string, unknown>>) {
      const ref = r.customerid as string;
      result.set(`wholesale:${ref}`, {
        customer_type: "wholesale",
        customer_ref: ref,
        email: primaryEmail(r.email as string | null),
        name: (r.customer_name as string | null) ?? null,
        city: (r.billto_city as string | null) ?? null,
        state: (r.billto_state as string | null) ?? null,
        channel: (r.primary_channel as string | null) ?? null,
        lifetime_revenue: numOrNull(r.lifetime_revenue),
        lifetime_orders: numOrNull(r.order_count),
        last_order_date: (r.last_order_date as string | null) ?? null,
      });
    }
  }

  if (d2c.length > 0) {
    const { data } = await supabaseServer
      .from("d2c_customer_contact")
      .select(
        "person_key, email, customer_name, billto_city, billto_state, primary_channel, lifetime_revenue, order_count, last_order_date",
      )
      .in("person_key", d2c);
    for (const r of (data ?? []) as Array<Record<string, unknown>>) {
      const ref = r.person_key as string;
      result.set(`d2c:${ref}`, {
        customer_type: "d2c",
        customer_ref: ref,
        email: primaryEmail(r.email as string | null),
        name: (r.customer_name as string | null) ?? null,
        city: (r.billto_city as string | null) ?? null,
        state: (r.billto_state as string | null) ?? null,
        channel: (r.primary_channel as string | null) ?? null,
        lifetime_revenue: numOrNull(r.lifetime_revenue),
        lifetime_orders: numOrNull(r.order_count),
        last_order_date: (r.last_order_date as string | null) ?? null,
      });
    }
  }

  return result;
}

function numOrNull(v: unknown): number | null {
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return isFinite(n) ? n : null;
}

/**
 * Load a block template and render it to email HTML.
 *
 * Rendering happens here rather than in the browser on purpose: the HTML we
 * ship to a customer's inbox is built from the stored blocks by code we
 * control, so a tampered client can't post arbitrary markup as a "template".
 */
async function renderBlockTemplate(
  id: string,
): Promise<{ html: string; subject: string | null } | { error: string }> {
  const { data, error } = await supabaseServer
    .from("email_templates")
    .select("name, subject, preview_text, source, blocks, raw_html, text_body, status")
    .eq("id", id)
    .maybeSingle();

  if (error) return { error: `Could not load template: ${error.message}` };
  if (!data) return { error: "Template not found" };

  const previewText = (data.preview_text as string | null) ?? undefined;
  const subject = (data.subject as string | null) ?? null;

  // Uploaded-HTML templates ship the stored document (sanitised) as-is.
  if (data.source === "html") {
    const rawHtml = (data.raw_html as string | null) ?? "";
    if (!rawHtml.trim()) {
      return { error: `Template "${data.name}" has no HTML content yet.` };
    }
    return { html: renderRawHtmlEmail(rawHtml, { previewText }), subject };
  }

  // Plain-text templates: escape + wrap the stored body.
  if (data.source === "text") {
    const textBody = (data.text_body as string | null) ?? "";
    if (!textBody.trim()) {
      return { error: `Template "${data.name}" has no content yet.` };
    }
    return { html: renderTextEmail(textBody, { previewText }), subject };
  }

  const blocks = (data.blocks ?? []) as EmailBlock[];
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return { error: `Template "${data.name}" has no content blocks yet.` };
  }

  return {
    html: renderBlocksToEmailHtml(blocks, { previewText }),
    subject,
  };
}

/**
 * POST /api/email/send
 * Body: { recipients, subject_template, body_template | block_template_id, body_format?, cc? }
 * Sends one email per recipient (per-customer separate, not group) through the
 * sender's Outlook. Queues the job and returns its id at once; the sends run
 * after the response and the UI follows them via GET /api/email/bulk-send/{id}.
 */
export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  let body: SendRequestBody;
  try {
    body = (await request.json()) as SendRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.block_template_id && body.body_template?.trim()) {
    return NextResponse.json(
      { error: "Send either a block template or a typed body, not both." },
      { status: 400 },
    );
  }

  // Resolve the outgoing body up front: either the caller's typed text, or a
  // block template rendered here. Everything downstream treats it as a string.
  let bodyTemplate: string;
  let bodyFormat: "text" | "html";
  let subjectTemplate = body.subject_template?.trim() ?? "";

  if (body.block_template_id) {
    const rendered = await renderBlockTemplate(body.block_template_id);
    if ("error" in rendered) {
      return NextResponse.json({ error: rendered.error }, { status: 400 });
    }
    bodyTemplate = rendered.html;
    bodyFormat = "html";
    // The template carries its own subject; the caller may still override it.
    if (!subjectTemplate) subjectTemplate = (rendered.subject ?? "").trim();
  } else {
    bodyTemplate = body.body_template ?? "";
    bodyFormat = body.body_format === "html" ? "html" : "text";
  }

  // If the body places its own {{unsubscribeUrl}}, the designer controls where
  // the opt-out link sits, so we must not also tack on the default footer —
  // that would show two "Unsubscribe" links. Computed once; body is constant
  // across recipients.
  const bodyHasOwnUnsubscribe = /\{\{\s*unsubscribeUrl\s*\}\}/.test(bodyTemplate);

  if (!subjectTemplate) {
    return NextResponse.json({ error: "Subject is required" }, { status: 400 });
  }
  if (!bodyTemplate.trim()) {
    return NextResponse.json({ error: "Body is required" }, { status: 400 });
  }
  if (!Array.isArray(body.recipients) || body.recipients.length === 0) {
    return NextResponse.json({ error: "Pick at least one recipient" }, { status: 400 });
  }
  if (body.recipients.length > 500) {
    return NextResponse.json(
      {
        error: `Too many recipients in a single send (got ${body.recipients.length}, max 500). Refine the filter or split the send.`,
      },
      { status: 400 },
    );
  }

  // Parse the optional CC list once — applied to every recipient's email.
  const ccList = parseEmailAddresses(body.cc ?? null);
  if (ccList.length > 20) {
    return NextResponse.json(
      { error: `Too many Cc addresses (got ${ccList.length}, max 20).` },
      { status: 400 },
    );
  }
  const ccRecipients = ccList.map((address) => ({ address }));
  const ccAddressesJson = ccList.map((address) => ({ address }));

  // Mint an access token for the sender.
  let accessToken: string;
  let accountId: string;
  let senderEmail: string;
  let senderDisplayName: string | null;
  try {
    const t = await getAccessTokenForUser(user.id);
    accessToken = t.accessToken;
    accountId = t.account.id;
    senderEmail = t.account.email;
    senderDisplayName = t.account.display_name;
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 400 },
    );
  }

  // Sender + date vars are constant across the recipient loop — compute once.
  const senderVars = {
    senderName: senderDisplayName,
    senderFirstName: firstNameOf(senderDisplayName),
    senderEmail,
    currentYear: String(new Date().getFullYear()),
    currentQuarter: currentQuarterLabel(),
  };

  // Pull contacts.
  const wholesaleRefs = body.recipients
    .filter((r) => r.customer_type === "wholesale")
    .map((r) => r.customer_ref);
  const d2cRefs = body.recipients
    .filter((r) => r.customer_type === "d2c")
    .map((r) => r.customer_ref);
  const contacts = await loadContacts(wholesaleRefs, d2cRefs);

  // Opt-outs, resolved in one batched query rather than per recipient. This is
  // a bulk commercial send, so honouring the suppression list is not optional —
  // and the list is keyed by address, so an opt-out made as a D2C shopper also
  // suppresses the same person's wholesale contact.
  const suppressed = await suppressionSources(
    [...contacts.values()].map((c) => c.email ?? "").filter(Boolean),
  ).catch(() => null);
  if (!suppressed) return NextResponse.json({ error: "Could not check email suppressions. No send queued." }, { status: 503 });

  // Open the job row. Sending happens after the response (see after() below),
  // so the browser gets the job id at once and can follow it from a toast.
  const { data: jobRow, error: jobErr } = await supabaseServer
    .from("email_send_jobs")
    .insert({
      account_id: accountId,
      transport: "outlook",
      created_by: user.id,
      subject_template: subjectTemplate,
      body_template: bodyTemplate,
      target_count: body.recipients.length,
      // Attribute the send to its designed template so /templates can count sends.
      block_template_id: body.block_template_id ?? null,
      cc_json: ccAddressesJson,
      status: "in_progress",
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (jobErr || !jobRow) {
    return NextResponse.json(
      { error: `Could not create send job: ${jobErr?.message ?? "unknown"}` },
      { status: 500 },
    );
  }
  const jobId = jobRow.id as string;

  // Snapshot every recipient up front: the undeliverable ones settle now, the
  // rest wait as 'pending' so progress polling (and Cancel) work from the start.
  type Contact = ContactRow & { customer_type: "wholesale" | "d2c" };
  type Queued = { id: string; r: SendRequestBody["recipients"][number]; contact: Contact };
  const queuedRows: Queued[] = [];
  const rows = body.recipients.map((r) => {
    const contact = contacts.get(`${r.customer_type}:${r.customer_ref}`);
    const id = randomUUID();
    const base = {
      id,
      job_id: jobId,
      customer_type: r.customer_type,
      customer_ref: r.customer_ref,
      customer_email: contact?.email ?? "",
      customer_name: contact?.name ?? null,
      // personalized_* columns are NOT NULL — the send overwrites them.
      personalized_subject: subjectTemplate,
      personalized_body: "",
    };
    if (!contact || !contact.email) {
      return { ...base, status: "skipped", error_text: "No email address on file" };
    }
    const source = suppressed.get(normalizeEmail(contact.email));
    if (source) {
      return { ...base, status: "skipped", error_text: "Suppressed", suppression_source: source };
    }
    queuedRows.push({ id, r, contact });
    return { ...base, status: "pending", error_text: null };
  });
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabaseServer.from("email_send_job_recipients").insert(rows.slice(i, i + 500));
    if (error) {
      // Nothing has been sent yet — drop the half-written job entirely.
      await supabaseServer.from("email_send_jobs").delete().eq("id", jobId);
      return NextResponse.json({ error: `Could not queue recipients: ${error.message}` }, { status: 500 });
    }
  }

  const origin = publicOriginFromRequest(request);

  // Per-recipient processor — extracted so we can run a small pool in parallel.
  const sendOne = async ({ id, r, contact }: Queued): Promise<void> => {
    // Claim the row first. Cancel skips every unclaimed pending row, so a row
    // we can't claim was cancelled and must not be sent.
    const { data: claim } = await supabaseServer
      .from("email_send_job_recipients")
      .update({ claimed_at: new Date().toISOString() })
      .eq("id", id)
      .eq("status", "pending")
      .is("claimed_at", null)
      .select("id");
    if (!claim || claim.length === 0) return;

    const email = contact.email as string;
    const outcome = {
      personalized_subject: subjectTemplate,
      personalized_body: "",
      status: "failed" as "sent" | "failed",
      error_text: null as string | null,
      sent_at: null as string | null,
      message_id: null as string | null,
    };

    // Every recipient gets their own token, so the link opts out the person who
    // clicked it and nobody else.
    const unsubPayload = {
      email,
      customerType: r.customer_type,
      customerRef: r.customer_ref,
    };
    const unsubLink = unsubscribeUrl(origin, unsubPayload);

    // Wholesale = company (whole name via customerName, no first/last);
    // D2C = person (first + last split out).
    const { firstName, lastName } = splitContactName(contact.name, r.customer_type);
    const vars: MergeVars = {
      firstName,
      lastName,
      customerName: contact.name,
      city: contact.city,
      state: contact.state,
      channel: contact.channel,
      lifetimeRevenue: contact.lifetime_revenue,
      lifetimeOrders: contact.lifetime_orders,
      lastOrderDate: contact.last_order_date,
      daysSinceLastOrder: daysSince(contact.last_order_date),
      unsubscribeUrl: unsubLink,
      ...senderVars,
    };
    const subject = applyMergeFields(subjectTemplate, vars);
    const bodyContent = applyMergeFields(bodyTemplate, vars);
    outcome.personalized_subject = subject;
    outcome.personalized_body = bodyContent;

    // Pre-generate the message id so the tracking pixel URL we embed in the
    // outbound HTML matches the row we'll insert below.
    const messageId = randomUUID();
    // Block templates arrive as finished HTML from lib/email/renderBlocks and
    // must skip the plain-text escaper. Omit the auto footer when the template
    // already carries its own opt-out.
    const footerHtml = bodyHasOwnUnsubscribe ? undefined : unsubscribeFooterHtml(unsubLink);
    const unsubHeaders = listUnsubscribeHeaders(origin, unsubPayload);

    const tracked =
      bodyFormat === "html"
        ? buildTrackedHtmlFromHtml({ html: bodyContent, origin, messageId, footerHtml, utmCampaign: subjectTemplate })
        : buildTrackedHtmlBody({ plainText: bodyContent, origin, messageId, footerHtml, utmCampaign: subjectTemplate });

    try {
      const sent = await sendEmail(accessToken, {
        subject,
        bodyHtml: tracked.html,
        to: [{ address: email, name: contact.name ?? undefined }],
        cc: ccRecipients.length > 0 ? ccRecipients : undefined,
        headers: unsubHeaders,
      });
      // Mail delivered, but without one-click unsubscribe — worth a log line.
      if (!sent.headersApplied) {
        console.warn(`[email/send] job ${jobId}: Graph refused List-Unsubscribe headers`);
      }

      // Upsert thread keyed by (account, conversationId).
      const { data: thread, error: threadErr } = await supabaseServer
        .from("email_threads")
        .upsert(
          {
            account_id: accountId,
            customer_type: r.customer_type,
            customer_ref: r.customer_ref,
            customer_name: contact.name,
            conversation_id: sent.conversationId,
            subject,
            last_message_at: sent.sentAt,
            last_direction: "sent",
            last_preview: sent.bodyPreview ?? bodyContent.slice(0, 200),
          },
          { onConflict: "account_id,conversation_id" },
        )
        .select("id")
        .single();
      if (threadErr || !thread) {
        throw new Error(`Thread upsert failed: ${threadErr?.message ?? "unknown"}`);
      }

      // Insert the message row with the pre-generated id so trackings line up.
      const { data: msg, error: msgErr } = await supabaseServer
        .from("email_messages")
        .insert({
          id: messageId,
          thread_id: thread.id,
          account_id: accountId,
          direction: "sent",
          graph_message_id: sent.graphMessageId,
          internet_message_id: sent.internetMessageId,
          conversation_id: sent.conversationId,
          from_address: sent.fromAddress ?? senderEmail,
          to_addresses: [{ address: email, name: contact.name }],
          cc_addresses: ccAddressesJson,
          subject,
          // Store the original plain text so the UI can render bubbles cleanly,
          // plus the actual HTML we shipped so we can debug tracking issues.
          body_text: bodyContent,
          body_html: tracked.html,
          body_preview: sent.bodyPreview ?? bodyContent.slice(0, 200),
          sent_at: sent.sentAt,
        })
        .select("id")
        .single();
      if (msgErr || !msg) {
        throw new Error(`Message insert failed: ${msgErr?.message ?? "unknown"}`);
      }

      // Persist link tracking rows so click redirects work.
      if (tracked.links.length > 0) {
        await supabaseServer.from("email_message_links").insert(
          tracked.links.map((l) => ({
            id: l.id,
            message_id: messageId,
            link_index: l.link_index,
            original_url: l.original_url,
          })),
        );
      }

      outcome.status = "sent";
      outcome.sent_at = sent.sentAt;
      outcome.message_id = msg.id;
    } catch (e) {
      outcome.status = "failed";
      outcome.error_text = e instanceof Error ? e.message : String(e);
    }

    await supabaseServer.from("email_send_job_recipients").update(outcome).eq("id", id);
  };

  // Send after the response: the function keeps running (up to maxDuration)
  // whether or not the browser stays on the page.
  after(async () => {
    await runWithConcurrency(queuedRows, SEND_CONCURRENCY, sendOne);
    const counts = await recipientCounts(jobId);
    const { data: job } = await supabaseServer.from("email_send_jobs").select("status").eq("id", jobId).maybeSingle();
    await supabaseServer
      .from("email_send_jobs")
      .update({
        sent_count: counts.sent,
        failed_count: counts.failed + counts.skipped,
        // A cancel stays a cancel; otherwise the run is done.
        status: job?.status === "cancelled" ? "cancelled" : "completed",
        completed_at: new Date().toISOString(),
        error_summary: counts.failed > 0 ? `${counts.failed} failed, ${counts.skipped} skipped` : null,
      })
      .eq("id", jobId);
  });

  return NextResponse.json({
    job_id: jobId,
    total: body.recipients.length,
    queued: queuedRows.length,
    transport: "outlook",
  });
}

/**
 * Run an async worker against an array with bounded concurrency. Each worker
 * pulls the next index from a shared cursor, so slow tasks don't block the
 * pool. Worker failures are swallowed (the worker itself is expected to
 * record per-item errors).
 */
async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const next = async (): Promise<void> => {
    while (true) {
      const i = cursor++;
      if (i >= items.length) return;
      try {
        await worker(items[i]);
      } catch {
        /* worker is responsible for its own error handling */
      }
    }
  };
  const pool = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(pool);
}
