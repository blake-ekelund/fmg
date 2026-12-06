import { supabaseServer } from "@/lib/supabaseServer";
import { faireConfigured, listFaireOrdersRaw } from "@/lib/faire";
import { orderUnits, payoutOrderFromFaire, sortPayments, type FairePayment, type FairePayoutOrder } from "@/lib/fairePayouts";
import { jeNumber } from "@/lib/faireJournal";

/**
 * Accounting → Faire Payouts: one customer payment per paid Faire order (see
 * lib/fairePayouts.ts for the math), each with its own "Entered in QBO" tick
 * and journal-entry link (columns on faire_payout_orders, migration
 * 20261206020000 — the sync below never writes them).
 *
 * Walking the Faire API takes ~90s (it pages 50 orders at a time by
 * updated_at and pulls every touched order back to 2019), so the hourly cron
 * /api/cron/faire-payouts-sync copies paid orders into faire_payout_orders and
 * the page reads that. Both tables: migration 20261111010000. Read-only
 * towards Faire.
 */

export const FAIRE_PAYOUTS_PATH = "/accounting/faire-payouts";

/** How far back payouts are listed (and the first sync backfills). */
const LOOKBACK_DAYS = 400;
/** Incremental syncs re-read this much before the last change seen, to be safe. */
const OVERLAP_DAYS = 2;

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const missingTable = (msg?: string) => !!msg && /faire_payout|schema cache|does not exist/i.test(msg);

/**
 * Copy paid Faire orders into faire_payout_orders. Incremental from the newest
 * Faire update already stored (minus an overlap); a full LOOKBACK_DAYS
 * backfill when the table is empty or `full` is set.
 */
export async function syncFairePayoutOrders(opts?: { full?: boolean }): Promise<{ checked: number; saved: number; since: string }> {
  if (!faireConfigured()) throw new Error("No Faire access token configured.");
  const floor = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
  let since = floor;
  if (!opts?.full) {
    const { data, error } = await supabaseServer
      .from("faire_payout_orders")
      .select("faire_updated_at")
      .order("faire_updated_at", { ascending: false, nullsFirst: false })
      .limit(1);
    if (error) {
      if (missingTable(error.message)) throw new Error("Faire payouts aren't switched on yet — migration 20261111010000 needs a db push.");
      throw new Error(error.message);
    }
    const last = data?.[0]?.faire_updated_at as string | undefined;
    if (last) since = new Date(Math.max(floor.getTime(), new Date(last).getTime() - OVERLAP_DAYS * 86_400_000));
  }

  const raw = await listFaireOrdersRaw(since.toISOString(), 80);

  // Retailer names: Faire's API has no retailer lookup, so use the app's own
  // imported Faire orders (matched to their Fishbowl customer) first, then the
  // ship-to company on the order, then the buyer's name.
  const ids = raw.map((o) => String(o.display_id ?? "")).filter(Boolean);
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabaseServer
      .from("orders")
      .select("external_ref, business_name, fishbowl_customer")
      .eq("source", "faire")
      .in("external_ref", ids.slice(i, i + 200));
    for (const r of (data ?? []) as Row[]) {
      const name = s(r.fishbowl_customer) ?? s(r.business_name);
      if (name) names.set(String(r.external_ref), name);
    }
  }
  const nameFor = (o: Row) => {
    const a = (o.address ?? {}) as Row;
    const c = (o.customer ?? {}) as Row;
    return (
      names.get(String(o.display_id ?? "")) ??
      s(a.company_name) ??
      s(a.name) ??
      ([s(c.first_name), s(c.last_name)].filter(Boolean).join(" ") || "Faire retailer")
    );
  };

  const rows = raw.flatMap((o) => {
    const p = payoutOrderFromFaire(o, nameFor(o));
    if (!p || new Date(p.paidAt) < floor) return [];
    return [
      {
        display_id: p.displayId,
        payout_date: p.payoutDate,
        paid_at: p.paidAt,
        net: p.net,
        payout: p,
        faire_updated_at: s(o.updated_at),
        synced_at: new Date().toISOString(),
      },
    ];
  });
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabaseServer.from("faire_payout_orders").upsert(rows.slice(i, i + 500), { onConflict: "display_id" });
    if (error) {
      if (missingTable(error.message)) throw new Error("Faire payouts aren't switched on yet — migration 20261111010000 needs a db push.");
      throw new Error(error.message);
    }
  }
  return { checked: raw.length, saved: rows.length, since: since.toISOString() };
}

const TICKS_NOT_READY = "Faire customer payments need a database update first — migration 20261206020000 needs a db push.";
const missingTickCols = (msg?: string) => !!msg && /qbo_entered|journal_entry_id/i.test(msg);
const validIds = (ids: string[]) => [...new Set(ids.map((i) => i.trim()).filter((i) => /^[A-Za-z0-9_-]{1,40}$/.test(i)))];

/** Journal entry id → its number, for the payments list. */
async function journalNumbers(): Promise<Map<string, string>> {
  const { data, error } = await supabaseServer.from("faire_journal_entries").select("id, seq");
  if (error) return new Map(); // not migrated yet → no links
  return new Map(((data ?? []) as Row[]).map((r) => [String(r.id), jeNumber(Number(r.seq ?? 0))]));
}

async function firstNames(ids: unknown[]): Promise<Map<string, string>> {
  const userIds = [...new Set(ids.filter((u): u is string => typeof u === "string"))];
  const people = new Map<string, string>();
  if (userIds.length) {
    const { data } = await supabaseServer.from("profiles").select("id, first_name").in("id", userIds);
    for (const p of (data ?? []) as Row[]) people.set(String(p.id), String(p.first_name ?? ""));
  }
  return people;
}

/** faire_payout_orders rows → customer payments, newest first. */
async function toPayments(rows: Row[]): Promise<FairePayment[]> {
  const [people, numbers] = await Promise.all([firstNames(rows.map((r) => r.qbo_entered_by)), journalNumbers()]);
  return sortPayments(
    rows.map((r) => {
      const o = r.payout as FairePayoutOrder;
      const je = s(r.journal_entry_id);
      return {
        ...o,
        units: orderUnits(o),
        qboEnteredAt: s(r.qbo_entered_at),
        qboEnteredBy: people.get(String(r.qbo_entered_by)) || null,
        journalEntry: je ? { id: je, number: numbers.get(je) ?? "Journal entry" } : null,
      };
    }),
  );
}

export async function listFairePayments(): Promise<{
  /** False until migration 20261111010000 is pushed. */
  ready: boolean;
  /** False until migration 20261206020000 is pushed (payments list, but can't be ticked). */
  ticksReady: boolean;
  payments: FairePayment[];
  /** When the newest order was copied from Faire (null = never synced). */
  lastSyncedAt: string | null;
}> {
  const floor = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  const rows: Row[] = [];
  let lastSyncedAt: string | null = null;
  // Paged: PostgREST caps a response at 1,000 rows (and needs a stable order to page).
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseServer
      .from("faire_payout_orders")
      .select("*")
      .gte("payout_date", floor)
      .order("display_id")
      .range(from, from + 999);
    if (error) {
      if (missingTable(error.message)) return { ready: false, ticksReady: false, payments: [], lastSyncedAt: null };
      throw new Error(error.message);
    }
    for (const r of (data ?? []) as Row[]) {
      rows.push(r);
      const at = String(r.synced_at ?? "");
      if (at && (!lastSyncedAt || at > lastSyncedAt)) lastSyncedAt = at;
    }
    if ((data ?? []).length < 1000) break;
  }
  const ticksReady = rows.length === 0 || "qbo_entered_at" in rows[0];
  return { ready: true, ticksReady, payments: await toPayments(rows), lastSyncedAt };
}

/** Customer payments by Faire order number (display id); unknown ones are left out. */
export async function getFairePaymentsByIds(ids: string[]): Promise<FairePayment[]> {
  const wanted = validIds(ids);
  const rows: Row[] = [];
  for (let i = 0; i < wanted.length; i += 200) {
    const { data, error } = await supabaseServer
      .from("faire_payout_orders")
      .select("*")
      .in("display_id", wanted.slice(i, i + 200));
    if (error) {
      if (missingTable(error.message)) return [];
      throw new Error(error.message);
    }
    rows.push(...((data ?? []) as Row[]));
  }
  return toPayments(rows);
}

export async function getFairePayment(id: string): Promise<FairePayment | null> {
  return (await getFairePaymentsByIds([id]))[0] ?? null;
}

/** Tick / untick "entered in QBO" for one or more customer payments (by Faire order number). */
export async function setFairePaymentsInQbo(ids: string[], entered: boolean, userId: string): Promise<void> {
  const valid = validIds(ids);
  if (!valid.length) throw new Error("No payments given — tick at least one and try again.");
  const now = new Date().toISOString();
  for (let i = 0; i < valid.length; i += 200) {
    const { error } = await supabaseServer
      .from("faire_payout_orders")
      .update({ qbo_entered_at: entered ? now : null, qbo_entered_by: entered ? userId : null })
      .in("display_id", valid.slice(i, i + 200));
    if (error) {
      if (missingTickCols(error.message)) throw new Error(TICKS_NOT_READY);
      if (missingTable(error.message)) throw new Error("Faire payouts aren't switched on yet — migration 20261111010000 needs a db push.");
      throw new Error(error.message);
    }
  }
}
