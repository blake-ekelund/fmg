import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { stripe, stripeConfigured } from "@/lib/stripe";
import { runDataQuery } from "@/lib/fishbowl";
import { invoiceDueDate, invoiceLinesFromSo, type SoLine } from "@/lib/wholesaleInvoice";
import { orderRef, type StorefrontOrder } from "@/lib/storefrontOrder";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * GET /api/cron/charge-wholesale-due
 *
 * Wholesale billing for the Sassy / NI stores (Blake, 2026-12-03). An order is
 * one of two things, by its payment_terms:
 *
 *  - "credit card" — THE DEFAULT. The card on the account is charged when the
 *    order ships (that's when freight is known).
 *  - "card on file" — NET 30, only for a shop FMG approved (Storefronts →
 *    Accounts, after its third order): a Stripe invoice the buyer can pay by
 *    card or bank transfer, the saved card as the fallback.
 *
 * Two passes, daily:
 *
 *  1. INVOICE — every such wholesale order that has shipped and has no invoice
 *     yet gets one: lines from its FISHBOWL SO (lib/wholesaleInvoice.ts — so
 *     freight ops added is on it and the amount matches QuickBooks). NET 30:
 *     due 30 days after ship, sent by Stripe from the shared Sassy/NI account.
 *     Credit card: due now, paid with the card on file on the spot (Stripe
 *     emails the receipt).
 *  2. COLLECT — every invoiced, unpaid order: if Stripe says the invoice is
 *     paid, mark the order paid. If it's due and still open (a NET 30 invoice
 *     past its date, or a credit-card charge that failed), pay it with the
 *     card on file.
 *
 * SAFETY:
 *  - Nothing is created, sent or charged unless WHOLESALE_CHARGE_ENABLED='on';
 *    otherwise (and with ?dry=1) it reports what it would do.
 *  - payment_terms gate: orders placed on other terms are never swept up.
 *  - Credit-card orders are charged only if placed on or after
 *    WHOLESALE_CARD_AT_SHIP_FROM (an ISO date). Unset = that pass is off.
 *    Older "credit card" wholesale orders were collected by hand; the date
 *    keeps them from ever being charged again here.
 *  - Idempotency keys per order (invoice create) and per invoice (pay), and the
 *    stripe_invoice_id stamp, so a re-run never double-invoices or double-charges.
 *  - An order whose Fishbowl SO can't be read is skipped and retried next run —
 *    we never invoice from the storefront total, which has no freight.
 */

const CARD_ON_FILE_TERMS = "card on file";
const CREDIT_CARD_TERMS = "credit card";

/** Credit-card orders placed from this moment on are charged at ship; null =
 *  not switched on (or not a date). */
function cardAtShipFrom(): number | null {
  const t = Date.parse(process.env.WHOLESALE_CARD_AT_SHIP_FROM ?? "");
  return Number.isFinite(t) ? t : null;
}

/** One charge attempt per invoice per day: Stripe replays a key's result —
 *  a decline included — for 24 hours, which would freeze tomorrow's retry. */
const payKey = (invoiceId: string) => `wholesale-invoice-pay-${invoiceId}-${new Date().toISOString().slice(0, 10)}`;

type Row = StorefrontOrder & {
  profile_id?: string | null;
  stripe_invoice_id?: string | null;
  invoice_due_at?: string | null;
};

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authz = request.headers.get("authorization") ?? "";
  const isCron = !!cronSecret && authz === `Bearer ${cronSecret}`;
  if (!isCron) {
    const user = await requireInternalUser(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dry = new URL(request.url).searchParams.get("dry") === "1";
  const live = process.env.WHOLESALE_CHARGE_ENABLED === "on" && !dry;

  if (!stripeConfigured() || !stripe) {
    return NextResponse.json({ note: "Stripe not configured (STRIPE_SECRET_KEY).", invoiced: [], collected: [] });
  }
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });

  const { data, error } = await admin
    .from("orders")
    .select("*")
    .eq("channel", "wholesale")
    .in("payment_terms", [CARD_ON_FILE_TERMS, CREDIT_CARD_TERMS])
    .eq("payment_status", "unpaid")
    .neq("status", "cancelled")
    .not("shipped_at", "is", null);
  if (error) {
    if (/stripe_invoice_id|charged_at|payment_terms|schema cache|column/i.test(error.message)) {
      return NextResponse.json({ note: `orders columns missing — push migration 20261203010000: ${error.message}` });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const from = cardAtShipFrom();
  const orders = ((data ?? []) as Row[]).filter(
    (o) =>
      o.payment_terms === CARD_ON_FILE_TERMS ||
      // Credit card: a storefront account's order, placed since the switch.
      (from !== null && !!o.profile_id && Date.parse(String(o.created_at ?? "")) >= from),
  );
  if (orders.length === 0) return NextResponse.json({ invoiced: [], collected: [], skipped: [], live });

  const profileIds = Array.from(new Set(orders.map((o) => o.profile_id).filter(Boolean))) as string[];
  const { data: profiles } = await admin
    .from("storefront_profiles")
    .select("id, business_name, stripe_customer_id, stripe_payment_method_id")
    .in("id", profileIds);
  const cardOf = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  const invoiced: Array<Record<string, unknown>> = [];
  const collected: Array<Record<string, unknown>> = [];
  const skipped: Array<Record<string, unknown>> = [];

  // ── 1. Invoice newly shipped orders ──────────────────────────────────────
  const toInvoice = orders.filter((o) => !o.stripe_invoice_id);
  const soNums = toInvoice.map((o) => String(o.fishbowl_estimate_num ?? "").trim()).filter((n) => /^[\w .-]+$/.test(n));
  let soLines = new Map<string, SoLine[]>();
  if (soNums.length > 0) {
    try {
      const rows = await runDataQuery(`
        SELECT so.num AS soNum, i.productNum, i.description, i.qtyOrdered, i.unitPrice, i.totalPrice, i.typeId
          FROM soitem i JOIN so ON so.id = i.soId
         WHERE so.num IN (${soNums.map((n) => `'${n.replace(/'/g, "''")}'`).join(", ")})
         ORDER BY so.num, i.soLineItem`);
      soLines = new Map();
      for (const r of rows) {
        const k = String(r.soNum);
        const arr = soLines.get(k) ?? [];
        arr.push(r as unknown as SoLine);
        soLines.set(k, arr);
      }
    } catch (e) {
      // Fishbowl busy (3-seat license) or down: skip invoicing this run.
      skipped.push({ step: "invoice", reason: `Fishbowl unreachable: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200) });
    }
  }

  for (const o of toInvoice) {
    const ref = orderRef(o);
    const card = o.profile_id ? cardOf.get(o.profile_id) : null;
    if (!card?.stripe_customer_id) {
      skipped.push({ ref, reason: "no Stripe customer on the account" });
      continue;
    }
    const soNum = String(o.fishbowl_estimate_num ?? "").trim();
    const lines = invoiceLinesFromSo(soLines.get(soNum) ?? []);
    if (!soNum || lines.length === 0) {
      skipped.push({ ref, reason: soNum ? `no lines read for SO ${soNum}` : "no Fishbowl SO number on the order" });
      continue;
    }
    const total = lines.reduce((s, l) => s + l.amountCents, 0);

    // Credit card (the default terms): charge the card on file now.
    if (o.payment_terms === CREDIT_CARD_TERMS) {
      if (!card.stripe_payment_method_id) {
        skipped.push({ ref, reason: "credit card order, no card on file — collect by hand" });
        continue;
      }
      if (total <= 0) {
        skipped.push({ ref, reason: `SO ${soNum} totals $0 — nothing to charge` });
        continue;
      }
      if (!live) {
        collected.push({ ref, so: soNum, amount: total / 100, wouldCharge: true, how: "credit card at ship" });
        continue;
      }
      try {
        const shopName = String(card.business_name ?? "").trim();
        if (shopName) await stripe.customers.update(card.stripe_customer_id as string, { name: shopName });
        const inv = await stripe.invoices.create(
          {
            customer: card.stripe_customer_id as string,
            collection_method: "charge_automatically",
            default_payment_method: card.stripe_payment_method_id as string,
            auto_advance: false,
            pending_invoice_items_behavior: "exclude",
            description: `Order ${ref} (Fishbowl SO ${soNum}). Paid by the credit card on file when the order shipped.`,
            metadata: { order_id: String(o.id), order_ref: ref, so_num: soNum, store: String(o.store ?? "") },
          },
          { idempotencyKey: `wholesale-invoice-${o.id}` },
        );
        for (const [i, l] of lines.entries()) {
          await stripe.invoiceItems.create(
            { customer: card.stripe_customer_id as string, invoice: inv.id, currency: "usd", amount: l.amountCents, description: l.description },
            { idempotencyKey: `wholesale-invoice-${o.id}-line-${i}` },
          );
        }
        const finalized = await stripe.invoices.finalizeInvoice(inv.id as string);
        // Stamped before the charge: if it fails, pass 2 retries this invoice
        // tomorrow (due now) instead of a second one being made.
        const now = new Date().toISOString();
        await admin
          .from("orders")
          .update({
            stripe_invoice_id: inv.id,
            invoice_number: finalized.number ?? null,
            invoice_url: finalized.hosted_invoice_url ?? null,
            invoice_sent_at: now,
            invoice_due_at: now,
          })
          .eq("id", o.id)
          .is("stripe_invoice_id", null);
        const paid =
          finalized.status === "paid"
            ? finalized
            : await stripe.invoices.pay(
                inv.id as string,
                { payment_method: card.stripe_payment_method_id as string, off_session: true },
                { idempotencyKey: payKey(inv.id as string) },
              );
        if (paid.status === "paid") {
          await admin
            .from("orders")
            .update({ payment_status: "paid", charged_at: new Date().toISOString() })
            .eq("id", o.id)
            .eq("payment_status", "unpaid");
          collected.push({ ref, so: soNum, invoice: paid.number, amount: (paid.amount_paid ?? 0) / 100, how: "credit card at ship" });
        } else {
          skipped.push({ ref, invoice: paid.number, reason: `card charge left the invoice ${paid.status}` });
        }
      } catch (e) {
        // A decline or authentication required: the invoice stays open and
        // pass 2 tries the card again tomorrow.
        skipped.push({ ref, reason: `credit card charge failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}` });
      }
      continue;
    }

    const due = invoiceDueDate(o.shipped_at as string);
    if (!live) {
      invoiced.push({ ref, so: soNum, amount: total / 100, due: due.toISOString().slice(0, 10), wouldInvoice: true });
      continue;
    }
    try {
      // The invoice shows the shop's OWN name as they saved it on the store —
      // never the Fishbowl customer name it's linked to (Blake, 2026-12-03).
      // Stripe copies the customer's name onto the invoice when it's finalized,
      // so bring it up to date first (they may have edited it since).
      const shopName = String(card.business_name ?? "").trim();
      if (shopName) await stripe.customers.update(card.stripe_customer_id as string, { name: shopName });
      const inv = await stripe.invoices.create(
        {
          customer: card.stripe_customer_id as string,
          collection_method: "send_invoice",
          due_date: Math.floor(due.getTime() / 1000),
          auto_advance: false,
          pending_invoice_items_behavior: "exclude",
          payment_settings: { payment_method_types: ["card", "us_bank_account"] },
          description: `Order ${ref} (Fishbowl SO ${soNum}). NET 30 — pay by card or bank transfer. If it's still unpaid on the due date, we charge the card on file.`,
          metadata: { order_id: String(o.id), order_ref: ref, so_num: soNum, store: String(o.store ?? "") },
        },
        { idempotencyKey: `wholesale-invoice-${o.id}` },
      );
      for (const [i, l] of lines.entries()) {
        await stripe.invoiceItems.create(
          { customer: card.stripe_customer_id as string, invoice: inv.id, currency: "usd", amount: l.amountCents, description: l.description },
          { idempotencyKey: `wholesale-invoice-${o.id}-line-${i}` },
        );
      }
      const finalized = await stripe.invoices.finalizeInvoice(inv.id as string);
      await stripe.invoices.sendInvoice(inv.id as string);
      await admin
        .from("orders")
        .update({
          stripe_invoice_id: inv.id,
          invoice_number: finalized.number ?? null,
          invoice_url: finalized.hosted_invoice_url ?? null,
          invoice_sent_at: new Date().toISOString(),
          invoice_due_at: due.toISOString(),
        })
        .eq("id", o.id)
        .is("stripe_invoice_id", null);
      invoiced.push({ ref, so: soNum, invoice: finalized.number, amount: total / 100, due: due.toISOString().slice(0, 10) });
    } catch (e) {
      skipped.push({ ref, reason: `invoice failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}` });
    }
  }

  // ── 2. Collect on invoiced orders ────────────────────────────────────────
  for (const o of orders.filter((x) => x.stripe_invoice_id)) {
    const ref = orderRef(o);
    try {
      const inv = await stripe.invoices.retrieve(o.stripe_invoice_id as string);
      if (inv.status === "paid") {
        if (live) {
          await admin
            .from("orders")
            .update({ payment_status: "paid", charged_at: new Date().toISOString() })
            .eq("id", o.id)
            .eq("payment_status", "unpaid");
        }
        collected.push({ ref, invoice: inv.number, how: "buyer paid the invoice" });
        continue;
      }
      if (inv.status !== "open") {
        skipped.push({ ref, invoice: inv.number, reason: `invoice is ${inv.status}` });
        continue;
      }
      const dueAt = inv.due_date ? inv.due_date * 1000 : Date.parse(String(o.invoice_due_at ?? ""));
      if (!dueAt || Date.now() < dueAt) continue; // not due yet
      const card = o.profile_id ? cardOf.get(o.profile_id) : null;
      if (!card?.stripe_payment_method_id) {
        skipped.push({ ref, invoice: inv.number, reason: "past due and no card on file — Stripe keeps reminding" });
        continue;
      }
      if (!live) {
        collected.push({ ref, invoice: inv.number, amount: (inv.amount_remaining ?? 0) / 100, wouldCharge: true });
        continue;
      }
      const paid = await stripe.invoices.pay(
        inv.id as string,
        { payment_method: card.stripe_payment_method_id as string, off_session: true },
        { idempotencyKey: payKey(inv.id as string) },
      );
      if (paid.status === "paid") {
        await admin
          .from("orders")
          .update({ payment_status: "paid", charged_at: new Date().toISOString() })
          .eq("id", o.id)
          .eq("payment_status", "unpaid");
        collected.push({ ref, invoice: paid.number, amount: (paid.amount_paid ?? 0) / 100, how: "card on file" });
      } else {
        skipped.push({ ref, invoice: paid.number, reason: `card charge left the invoice ${paid.status}` });
      }
    } catch (e) {
      // A bank transfer still clearing, a decline, or authentication required:
      // leave it open, retry tomorrow, surface it here.
      skipped.push({ ref, reason: `collect: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}` });
    }
  }

  return NextResponse.json({ live, invoiced, collected, skipped });
}
