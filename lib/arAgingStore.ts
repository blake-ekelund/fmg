import { supabaseServer } from "@/lib/supabaseServer";
import { arNameKey, type ArParsedRow, type ArRow, type ArUpload } from "@/lib/arAging";

/**
 * Server side of A/R aging: the newest upload, with each QuickBooks customer
 * matched by name to an FMG customer (and so to its rep agency). Matching
 * happens on read, so a renamed or newly added customer lines up without a
 * fresh upload.
 */

/** The tables arrive with a migration; before it runs, say so instead of 500ing. */
const missingTable = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || /ar_aging_/.test(e.message ?? ""));

type Cust = { customerid: string; name: string; agency_code: string | null };

async function allCustomers(): Promise<Cust[]> {
  const out: Cust[] = [];
  for (let from = 0; ; from += 1000) {
    // A stable order is required: paging without one silently drops rows.
    const { data, error } = await supabaseServer
      .from("customer_summary")
      .select("customerid, name, agency_code")
      .order("customerid", { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as Cust[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export type ArSnapshot = { upload: ArUpload | null; rows: ArRow[]; needsSetup: boolean };

export async function loadLatestAr(): Promise<ArSnapshot> {
  const { data: up, error } = await supabaseServer
    .from("ar_aging_uploads" as never)
    .select("id, as_of, file_name, uploaded_at, uploaded_by_name")
    .order("as_of", { ascending: false })
    .order("uploaded_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    if (missingTable(error)) return { upload: null, rows: [], needsSetup: true };
    throw new Error(error.message);
  }
  if (!up) return { upload: null, rows: [], needsSetup: false };
  const u = up as unknown as { id: string; as_of: string; file_name: string | null; uploaded_at: string; uploaded_by_name: string | null };

  const [{ data: lines, error: lineErr }, customers] = await Promise.all([
    supabaseServer
      .from("ar_aging_rows" as never)
      .select("customer_name, current_amt, d1_30, d31_60, d61_90, d90_plus, total")
      .eq("upload_id", u.id)
      .order("id", { ascending: true })
      .limit(5000),
    allCustomers(),
  ]);
  if (lineErr) throw new Error(lineErr.message);

  // Two FMG customers with the same name can't be told apart: leave those unmatched.
  const byKey = new Map<string, Cust | null>();
  for (const c of customers) {
    const k = arNameKey(c.name ?? "");
    if (!k) continue;
    byKey.set(k, byKey.has(k) ? null : c);
  }

  type Line = { customer_name: string; current_amt: number; d1_30: number; d31_60: number; d61_90: number; d90_plus: number; total: number };
  const rows: ArRow[] = ((lines ?? []) as unknown as Line[]).map((l) => {
    const c = byKey.get(arNameKey(l.customer_name)) ?? null;
    return {
      name: l.customer_name,
      current: Number(l.current_amt),
      d1_30: Number(l.d1_30),
      d31_60: Number(l.d31_60),
      d61_90: Number(l.d61_90),
      d90_plus: Number(l.d90_plus),
      total: Number(l.total),
      customerid: c?.customerid ?? null,
      agency: c?.agency_code?.trim() || null,
    };
  });

  return {
    upload: { id: u.id, asOf: u.as_of, fileName: u.file_name, uploadedAt: u.uploaded_at, uploadedBy: u.uploaded_by_name },
    rows,
    needsSetup: false,
  };
}

export async function saveArUpload(input: {
  asOf: string;
  fileName: string | null;
  rows: ArParsedRow[];
  userId: string | null;
  userName: string | null;
}): Promise<{ needsSetup: boolean }> {
  const total = Math.round(input.rows.reduce((s, r) => s + r.total, 0) * 100) / 100;
  const { data: up, error } = await supabaseServer
    .from("ar_aging_uploads" as never)
    .insert({
      as_of: input.asOf,
      file_name: input.fileName,
      customer_count: input.rows.length,
      total,
      uploaded_by: input.userId,
      uploaded_by_name: input.userName,
    } as never)
    .select("id")
    .single();
  if (error) {
    if (missingTable(error)) return { needsSetup: true };
    throw new Error(error.message);
  }
  const uploadId = (up as unknown as { id: string }).id;
  const { error: rowErr } = await supabaseServer.from("ar_aging_rows" as never).insert(
    input.rows.map((r) => ({
      upload_id: uploadId,
      customer_name: r.name,
      current_amt: r.current,
      d1_30: r.d1_30,
      d31_60: r.d31_60,
      d61_90: r.d61_90,
      d90_plus: r.d90_plus,
      total: r.total,
    })) as never,
  );
  if (rowErr) {
    // Don't leave a header with no lines behind as "the latest report".
    await supabaseServer.from("ar_aging_uploads" as never).delete().eq("id", uploadId);
    throw new Error(rowErr.message);
  }
  return { needsSetup: false };
}
