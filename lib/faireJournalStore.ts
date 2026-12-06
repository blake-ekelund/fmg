import { supabaseServer } from "@/lib/supabaseServer";
import { buildJournalEntry, type FaireJournalEntry, type JeLine } from "@/lib/faireJournal";
import { getFairePaymentsByIds } from "@/lib/fairePayoutsStore";
import { groupPayouts, matchFaireInvoices, type FaireInvoice, type FaireJeColumn, type FairePayout, type FairePayoutOrder } from "@/lib/fairePayouts";

/**
 * Saved Faire journal entries (faire_journal_entries, migration
 * 20261111020000). Creating one snapshots the selected customer payments
 * (grouped by the day Faire paid them) and links each payment to it
 * (faire_payout_orders.journal_entry_id, migration 20261206020000), so a
 * payment can't land in two entries.
 */

type Row = Record<string, unknown>;
const missing = (msg?: string) => !!msg && /faire_journal|schema cache|does not exist/i.test(msg);
const missingLink = (msg?: string) => !!msg && /journal_entry_id|qbo_entered/i.test(msg);
const LINK_NOT_READY = "Faire customer payments need a database update first — migration 20261206020000 needs a db push.";
const NOT_READY = "Faire journal entries aren't switched on yet — migration 20261111020000 needs a db push.";

import { jeNumber } from "@/lib/faireJournal";
export { jeNumber };

async function firstNames(ids: unknown[]): Promise<Map<string, string>> {
  const uuids = [...new Set(ids.filter((u): u is string => typeof u === "string"))];
  const out = new Map<string, string>();
  if (!uuids.length) return out;
  const { data } = await supabaseServer.from("profiles").select("id, first_name").in("id", uuids);
  for (const p of (data ?? []) as Row[]) out.set(String(p.id), String(p.first_name ?? ""));
  return out;
}

function fromRow(r: Row, people: Map<string, string>, withPayouts: boolean): FaireJournalEntry {
  return {
    id: String(r.id),
    number: jeNumber(Number(r.seq)),
    date: String(r.entry_date),
    memo: String(r.memo ?? ""),
    createdAt: String(r.created_at ?? ""),
    createdBy: people.get(String(r.created_by)) || null,
    qboEnteredAt: (r.qbo_entered_at as string | null) ?? null,
    qboEnteredBy: people.get(String(r.qbo_entered_by)) || null,
    payoutDates: ((r.payout_dates as string[] | null) ?? []).map(String),
    columns: r.columns as Record<FaireJeColumn, number>,
    net: Number(r.net ?? 0),
    lines: (r.lines as JeLine[]) ?? [],
    payouts: withPayouts ? ((r.payouts as FairePayout[]) ?? []) : [],
  };
}

/** Every entry, newest first (without the payout snapshots — the list doesn't need them). */
export async function listFaireJournalEntries(): Promise<{ ready: boolean; entries: FaireJournalEntry[] }> {
  const { data, error } = await supabaseServer
    .from("faire_journal_entries")
    .select("id, seq, entry_date, memo, payout_dates, columns, net, lines, created_by, created_at, qbo_entered_at, qbo_entered_by")
    .order("seq", { ascending: false });
  if (error) {
    if (missing(error.message)) return { ready: false, entries: [] };
    throw new Error(error.message);
  }
  const rows = (data ?? []) as Row[];
  const people = await firstNames(rows.flatMap((r) => [r.created_by, r.qbo_entered_by]));
  return { ready: true, entries: rows.map((r) => fromRow(r, people, false)) };
}

export async function getFaireJournalEntry(id: string): Promise<FaireJournalEntry | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await supabaseServer.from("faire_journal_entries").select("*").eq("id", id).maybeSingle();
  if (error) {
    if (missing(error.message)) return null;
    throw new Error(error.message);
  }
  if (!data) return null;
  const people = await firstNames([data.created_by, data.qbo_entered_by]);
  return fromRow(data as Row, people, true);
}

/**
 * The Fishbowl invoices behind Faire orders, from the synced sales orders
 * (sales_orders_current: customer PO = the Faire order number). An order that
 * hasn't reached Fishbowl, or a failed lookup, is simply missing from the map —
 * its line then says no invoice was found.
 */
async function loadFaireInvoices(displayIds: string[]): Promise<Map<string, FaireInvoice>> {
  const ids = displayIds.filter((i) => /^[A-Za-z0-9]{4,40}$/.test(i));
  const rows: Row[] = [];
  for (let i = 0; i < ids.length; i += 40) {
    const { data, error } = await supabaseServer
      .from("sales_orders_current")
      .select("customerpo, num, totalprice, status, billtoname")
      .or(ids.slice(i, i + 40).map((id) => `customerpo.ilike.${id}%`).join(","))
      .order("num");
    if (error) throw new Error(`Couldn't look up the Fishbowl invoices (${error.message}). Try again in a minute.`);
    rows.push(...((data ?? []) as Row[]));
  }
  return matchFaireInvoices(ids, rows);
}

/** One entry for the selected customer payments (Faire order numbers); refuses payments already in an entry. */
export async function createFaireJournalEntry(orderIds: string[], userId: string): Promise<FaireJournalEntry> {
  const wanted = [...new Set(orderIds.map((i) => i.trim()).filter(Boolean))];
  if (!wanted.length) throw new Error("Select at least one payment.");

  const payments = await getFairePaymentsByIds(wanted);
  const found = new Set(payments.map((p) => p.displayId));
  const lost = wanted.filter((i) => !found.has(i));
  if (lost.length) throw new Error(`No Faire payment found for ${lost.join(", ")}. Click Refresh from Faire and select them again.`);
  const taken = payments.filter((p) => p.journalEntry);
  if (taken.length) {
    throw new Error(
      `Already in a journal entry: ${taken.map((p) => `${p.retailer} (${p.displayId}, ${p.journalEntry?.number})`).join(", ")}. Deselect them or delete that entry first.`,
    );
  }

  // The snapshot holds the bare orders (no ticks) with the Fishbowl invoice each
  // one clears, grouped by the day Faire paid them.
  const invoices = await loadFaireInvoices(payments.map((p) => p.displayId));
  const orders: FairePayoutOrder[] = payments.map((p) => ({
    orderId: p.orderId,
    displayId: p.displayId,
    retailer: p.retailer,
    paidAt: p.paidAt,
    payoutDate: p.payoutDate,
    state: p.state,
    lines: p.lines,
    columns: p.columns,
    net: p.net,
    damagedReported: p.damagedReported,
    invoice: invoices.get(p.displayId) ?? null,
  }));
  const payouts: FairePayout[] = groupPayouts(orders);
  const je = buildJournalEntry(payouts);

  const { data, error } = await supabaseServer
    .from("faire_journal_entries")
    .insert({
      entry_date: je.date,
      memo: je.memo,
      payout_dates: je.payoutDates,
      columns: je.columns,
      net: je.net,
      lines: je.lines,
      payouts,
      created_by: userId,
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(missing(error?.message) ? NOT_READY : (error?.message ?? "Couldn't save the entry. Try again."));

  let upErr: { message: string } | null = null;
  for (let i = 0; i < wanted.length && !upErr; i += 200) {
    ({ error: upErr } = await supabaseServer
      .from("faire_payout_orders")
      .update({ journal_entry_id: data.id })
      .in("display_id", wanted.slice(i, i + 200)));
  }
  if (upErr) {
    // Deleting the entry clears any payments already linked (FK on delete set null).
    await supabaseServer.from("faire_journal_entries").delete().eq("id", data.id);
    throw new Error(missingLink(upErr.message) ? LINK_NOT_READY : upErr.message);
  }
  const people = await firstNames([userId]);
  return fromRow(data as Row, people, true);
}

/** Tick / untick "Entered in QBO" on an entry — and on every customer payment it covers. */
export async function setFaireJournalEntryInQbo(id: string, entered: boolean, userId: string): Promise<void> {
  const now = new Date().toISOString();
  const tick = { qbo_entered_at: entered ? now : null, qbo_entered_by: entered ? userId : null };
  const { data, error } = await supabaseServer.from("faire_journal_entries").update(tick).eq("id", id).select("id").maybeSingle();
  if (error) throw new Error(missing(error.message) ? NOT_READY : error.message);
  if (!data) throw new Error("No such journal entry — it may have been deleted. Go back to Faire Journal Entries.");
  const { error: pErr } = await supabaseServer.from("faire_payout_orders").update(tick).eq("journal_entry_id", id);
  if (pErr) throw new Error(missingLink(pErr.message) ? LINK_NOT_READY : pErr.message);
}

/** Delete an entry; its payments become free to go in another one (their QBO ticks stay). */
export async function deleteFaireJournalEntry(id: string): Promise<void> {
  await supabaseServer.from("faire_payout_orders").update({ journal_entry_id: null }).eq("journal_entry_id", id);
  const { error } = await supabaseServer.from("faire_journal_entries").delete().eq("id", id);
  if (error) throw new Error(missing(error.message) ? NOT_READY : error.message);
}
