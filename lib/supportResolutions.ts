import { supabaseServer } from "@/lib/supabaseServer";
import { stripe } from "@/lib/stripe";
import { resendConfigured, resolveSender } from "@/lib/email/sender";
import { sendResendEmail } from "@/lib/email/resend";

/**
 * Chat resolutions — the owner's side.
 *
 * The storefront concierge FILES a request when a shopper accepts a remedy for
 * a small order problem (store credit, a replacement, or a refund, offered in
 * that order). Nothing is issued until an OWNER approves it here; approving
 * carries it out straight away:
 *
 *   store_credit  a single-use, fixed-amount code is created and sent to her
 *   replacement   a $0, already-paid order for the affected items is created,
 *                 so it lands in Purchases to be shipped like any other
 *   refund        a partial Stripe refund against the order's payment
 *
 * Then she is told, in the chat thread and by email. Declining issues nothing
 * and hands the thread to a person to follow up.
 *
 * The table is `support_resolutions` (migration 20261130010000). Until that is
 * applied every read here returns "not ready" and nothing is listed.
 */

export const RESOLUTION_LIMIT = 50;

export type ResolutionKind = "store_credit" | "replacement" | "refund";

export type ResolutionLine = {
  part: string | null;
  name: string;
  form: string | null;
  quantity: number;
  price: number;
};

export type PendingResolution = {
  id: string;
  created_at: string;
  store: string;
  conversation_id: string | null;
  order_id: string | null;
  order_number: number;
  email: string;
  customer_name: string | null;
  kind: ResolutionKind;
  amount: number;
  items: ResolutionLine[];
  reason: string;
  /** "failed": approved, but carrying it out hit an error (shown in `error`). */
  status: "pending" | "failed";
  error: string | null;
};

type Row = PendingResolution & { status: string };

export const RESOLUTIONS_MIGRATION_HINT =
  "Chat resolutions need a database update first — run supabase/migrations/20261130010000_support_resolutions.sql.";

const tableMissing = (msg: string | undefined): boolean =>
  !!msg && /support_resolutions|schema cache|does not exist/i.test(msg);

const COLS =
  "id, created_at, store, conversation_id, order_id, order_number, email, customer_name, kind, amount, items, reason, status, error";

const money = (n: number) => `$${n.toFixed(2)}`;
const BRAND_NAME: Record<string, string> = { ni: "Natural Inspirations", sassy: "Sassy + Co" };

export const KIND_LABEL: Record<ResolutionKind, string> = {
  store_credit: "Store credit",
  replacement: "Replacement",
  refund: "Refund",
};

/** Only an owner signs off on giving money or product away. */
export async function canDecideResolutions(userId: string): Promise<boolean> {
  const { data } = await supabaseServer.from("profiles").select("access").eq("id", userId).maybeSingle();
  return (data as { access: string | null } | null)?.access === "owner";
}

/** Requests waiting on the owner (and any whose approval failed), oldest first. */
export async function listPendingResolutions(
  store: string | null,
): Promise<{ ready: boolean; resolutions: PendingResolution[] }> {
  let q = supabaseServer
    .from("support_resolutions")
    .select(COLS)
    .in("status", ["pending", "failed"])
    .order("created_at", { ascending: true })
    .limit(50);
  if (store) q = q.eq("store", store);
  const { data, error } = await q.returns<Row[]>();
  if (error) {
    if (tableMissing(error.message)) return { ready: false, resolutions: [] };
    throw new Error(error.message);
  }
  return {
    ready: true,
    resolutions: (data ?? []).map((r) => ({
      ...r,
      amount: Number(r.amount),
      items: Array.isArray(r.items) ? r.items : [],
      status: r.status === "failed" ? "failed" : "pending",
    })),
  };
}

/* ─── Carrying out an approval ─── */

// Unambiguous alphabet — matches the discount batch generator (no 0/O/1/I/L).
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function token(len: number): string {
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  let s = "";
  for (let i = 0; i < len; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return s;
}

type Outcome =
  | { code: string; value: number; expires: string }
  | { replacement_order_number: number }
  | { refund_id: string; amount: number };

/** A single-use code worth the amount, good for a year, for this store only. */
async function issueCredit(r: Row): Promise<Outcome> {
  const expires = new Date(Date.now() + 365 * 86_400_000).toISOString();
  // Reuse the batch if an earlier attempt got that far, so a retry can't
  // leave two live codes behind.
  const batchCode = `CREDIT-BATCH-${r.id.slice(0, 8).toUpperCase()}`;
  let { data: parent } = await supabaseServer
    .from("storefront_discounts")
    .select("id")
    .eq("code", batchCode)
    .maybeSingle();
  if (!parent) {
    const created = await supabaseServer
      .from("storefront_discounts")
      .insert({
        code: batchCode,
        brand: r.store === "ni" ? "NI" : "Sassy",
        kind: "fixed",
        value: Number(r.amount),
        active: true,
        unique_codes: true,
        ends_at: expires,
        note: `Store credit for order ${r.order_number} (chat resolution). One code, single use.`,
      })
      .select("id")
      .single();
    if (created.error) throw new Error(created.error.message);
    parent = created.data;
  }
  const discountId = (parent as { id: string }).id;

  const { data: existing } = await supabaseServer
    .from("storefront_discount_codes")
    .select("code")
    .eq("discount_id", discountId)
    .limit(1)
    .maybeSingle();
  if (existing) return { code: (existing as { code: string }).code, value: Number(r.amount), expires };

  for (let attempt = 0; attempt < 3; attempt++) {
    const code = `CREDIT-${token(8)}`;
    const { error } = await supabaseServer.from("storefront_discount_codes").insert({ discount_id: discountId, code });
    if (!error) return { code, value: Number(r.amount), expires };
    if (error.code !== "23505") throw new Error(error.message);
  }
  throw new Error("Couldn't create a unique code. Try again.");
}

/** A $0, already-paid order for the affected items, shipped to the same place. */
async function createReplacement(r: Row): Promise<Outcome> {
  if (!r.order_id) throw new Error("The original order is no longer on file.");
  const tag = `chat resolution ${r.id.slice(0, 8)}`;

  const { data: orig, error } = await supabaseServer
    .from("orders")
    .select("store, channel, profile_id, contact_name, email, phone, ship_to, bill_to")
    .eq("id", r.order_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!orig) throw new Error("The original order is no longer on file.");
  if (!orig.ship_to) throw new Error("The original order has no shipping address to send a replacement to.");

  // A retry must not ship twice.
  const { data: already } = await supabaseServer
    .from("orders")
    .select("number")
    .eq("store", orig.store)
    .ilike("note", `%${tag}%`)
    .limit(1)
    .maybeSingle();
  if (already) return { replacement_order_number: Number((already as { number: number }).number) };

  const items = (Array.isArray(r.items) ? r.items : []).map((l, i) => ({
    line_no: i + 1,
    type: "sale",
    part: l.part,
    name: l.name,
    form: l.form,
    price: 0,
    quantity: l.quantity,
    total: 0,
  }));
  const created = await supabaseServer
    .from("orders")
    .insert({
      channel: orig.channel,
      store: orig.store,
      profile_id: orig.profile_id,
      contact_name: orig.contact_name,
      email: orig.email,
      phone: orig.phone,
      ship_to: orig.ship_to,
      bill_to: orig.bill_to,
      payment_terms: "credit card",
      payment_status: "paid",
      subtotal: 0,
      shipping: 0,
      tax: 0,
      discount: 0,
      total: 0,
      items,
      note: `Replacement for order ${r.order_number}, no charge (${tag}).${r.reason ? ` ${r.reason}` : ""}`,
    })
    .select("number")
    .single();
  if (created.error) throw new Error(created.error.message);
  return { replacement_order_number: Number(created.data.number) };
}

/** A partial refund against the order's Stripe payment. */
async function sendRefund(r: Row): Promise<Outcome> {
  if (!stripe) throw new Error("Stripe isn't connected in FMG (STRIPE_SECRET_KEY), so the refund can't be sent from here.");
  if (!r.order_id) throw new Error("The original order is no longer on file.");

  // payment_intent_id is the column; older retail orders only have it in the
  // note ("stripe pi_…"), where the storefront's webhook used to leave it.
  let pi: string | null = null;
  let note = "";
  const withColumn = await supabaseServer
    .from("orders")
    .select("payment_intent_id, note")
    .eq("id", r.order_id)
    .maybeSingle();
  if (withColumn.error) {
    const noteOnly = await supabaseServer.from("orders").select("note").eq("id", r.order_id).maybeSingle();
    if (noteOnly.error) throw new Error(noteOnly.error.message);
    note = (noteOnly.data?.note as string | null) ?? "";
  } else {
    pi = (withColumn.data?.payment_intent_id as string | null) ?? null;
    note = (withColumn.data?.note as string | null) ?? "";
  }
  pi = pi || note.match(/\bpi_[A-Za-z0-9]+/)?.[0] || null;
  if (!pi) throw new Error(`No Stripe payment is on file for order ${r.order_number}. Refund it in Stripe by hand, then decline this request with a note.`);

  const amount = Math.min(Number(r.amount), RESOLUTION_LIMIT);
  const refund = await stripe.refunds.create(
    {
      payment_intent: pi,
      amount: Math.round(amount * 100),
      reason: "requested_by_customer",
      metadata: { resolution_id: r.id, order_number: String(r.order_number), store: r.store },
    },
    // One refund per request, however many times Approve is pressed.
    { idempotencyKey: `support-resolution-${r.id}` },
  );

  if (!note.includes(refund.id)) {
    await supabaseServer
      .from("orders")
      .update({ note: [note, `refunded ${money(amount)} (${refund.id}, chat resolution)`].filter(Boolean).join(" · ") })
      .eq("id", r.order_id);
  }
  return { refund_id: refund.id, amount };
}

/** What she is told, in the chat thread and by email. */
function customerMessage(r: Row, outcome: Outcome): string {
  const items = (Array.isArray(r.items) ? r.items : []).map((l) => l.name).join(", ");
  if ("code" in outcome) {
    const until = new Date(outcome.expires).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    return `Your store credit is ready. Use code ${outcome.code} at checkout for ${money(outcome.value)} off your next order. It works once and is good through ${until}. Thank you for letting us make this right.`;
  }
  if ("replacement_order_number" in outcome) {
    return `Your replacement is on its way to being packed: ${items || "your item"}, at no charge, going to the same address as order ${r.order_number}. You'll get tracking by email when it ships. Thank you for letting us make this right.`;
  }
  return `Your refund of ${money(outcome.amount)} for order ${r.order_number} has been sent to your original payment method. It usually shows within 5 to 10 business days, depending on your bank. Thank you for your patience.`;
}

async function tellCustomer(r: Row, text: string, authorId: string, authorName: string): Promise<void> {
  if (r.conversation_id) {
    await supabaseServer.from("support_messages").insert({
      conversation_id: r.conversation_id,
      role: "agent",
      content: text,
      author_id: authorId,
      author_name: authorName,
    });
    await supabaseServer
      .from("support_conversations")
      .update({ last_message_at: new Date().toISOString() })
      .eq("id", r.conversation_id);
  }
  if (!resendConfigured() || !r.email) return;
  const brand = r.store === "ni" ? "ni" : "sassy";
  const sender = resolveSender({ brand });
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  await sendResendEmail({
    from: sender.from,
    to: [r.email],
    replyTo: sender.replyTo,
    subject: `About your order ${r.order_number} — ${BRAND_NAME[r.store] ?? "our shop"}`,
    html: `<div style="font-family:Georgia,serif;font-size:16px;line-height:1.6;color:#1f3d35;max-width:520px">
<p>Hello${r.customer_name ? ` ${esc(r.customer_name.split(/\s+/)[0])}` : ""},</p>
<p>${esc(text)}</p>
<p>Warmly,<br>${esc(BRAND_NAME[r.store] ?? "The team")}</p>
</div>`,
  });
}

async function noteOnThread(conversationId: string | null, content: string): Promise<void> {
  if (!conversationId) return;
  await supabaseServer.from("support_messages").insert({ conversation_id: conversationId, role: "system", content });
}

/**
 * Approve a request and carry it out. Safe to press twice: the row is claimed
 * first, each step looks for its own earlier work, and Stripe is given an
 * idempotency key. A step that fails leaves the row `failed` with the reason,
 * and approving again retries it.
 */
export async function approveResolution(
  id: string,
  user: { id: string; name: string },
): Promise<{ message: string }> {
  const claim = await supabaseServer
    .from("support_resolutions")
    .update({ status: "approved", decided_at: new Date().toISOString(), decided_by: user.id, error: null })
    .eq("id", id)
    .in("status", ["pending", "failed"])
    .select(COLS)
    .returns<Row[]>();
  if (claim.error) throw new Error(tableMissing(claim.error.message) ? RESOLUTIONS_MIGRATION_HINT : claim.error.message);
  const r = claim.data?.[0];
  if (!r) throw new Error("This request has already been decided.");

  try {
    if (!(Number(r.amount) > 0) || Number(r.amount) > RESOLUTION_LIMIT) {
      throw new Error(`Only requests up to ${money(RESOLUTION_LIMIT)} can be approved here.`);
    }
    const outcome =
      r.kind === "store_credit" ? await issueCredit(r) : r.kind === "replacement" ? await createReplacement(r) : await sendRefund(r);
    await supabaseServer.from("support_resolutions").update({ outcome }).eq("id", id);

    const text = customerMessage(r, outcome);
    await noteOnThread(
      r.conversation_id,
      `${KIND_LABEL[r.kind]} of ${money(Number(r.amount))} approved by ${user.name} and carried out: ${
        "code" in outcome
          ? `code ${outcome.code}`
          : "replacement_order_number" in outcome
            ? `replacement order ${outcome.replacement_order_number}`
            : `Stripe refund ${outcome.refund_id}`
      }.`,
    );
    // Telling her is best effort: what was approved has already happened.
    try {
      await tellCustomer(r, text, user.id, user.name);
    } catch (e) {
      console.error("[support-resolutions] couldn't notify the customer:", e instanceof Error ? e.message : e);
      await noteOnThread(r.conversation_id, "The customer could not be emailed about this automatically. Let them know.");
    }
    return { message: text };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Couldn't carry this out.";
    await supabaseServer.from("support_resolutions").update({ status: "failed", error: msg.slice(0, 500) }).eq("id", id);
    throw new Error(msg);
  }
}

/** Decline: nothing is issued, and the thread goes to a person to follow up. */
export async function declineResolution(
  id: string,
  user: { id: string; name: string },
  note: string,
): Promise<void> {
  const res = await supabaseServer
    .from("support_resolutions")
    .update({
      status: "declined",
      decided_at: new Date().toISOString(),
      decided_by: user.id,
      decision_note: note.slice(0, 500) || null,
    })
    .eq("id", id)
    .in("status", ["pending", "failed"])
    .select(COLS)
    .returns<Row[]>();
  if (res.error) throw new Error(tableMissing(res.error.message) ? RESOLUTIONS_MIGRATION_HINT : res.error.message);
  const r = res.data?.[0];
  if (!r) throw new Error("This request has already been decided.");

  if (r.conversation_id) {
    await noteOnThread(
      r.conversation_id,
      `${KIND_LABEL[r.kind]} of ${money(Number(r.amount))} on order ${r.order_number} declined by ${user.name}${
        note ? `: ${note}` : "."
      } The customer has not been told — follow up with them.`,
    );
    await supabaseServer
      .from("support_conversations")
      .update({ status: "needs_human", agent_unread: true, last_message_at: new Date().toISOString() })
      .eq("id", r.conversation_id)
      .in("status", ["bot", "closed"]);
  }
}
