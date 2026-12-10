import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { getAllowedPaths } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { supabaseServer } from "@/lib/supabaseServer";
import { loadLatestAr, saveArUpload } from "@/lib/arAgingStore";
import type { ArParsedRow } from "@/lib/arAging";

export const runtime = "nodejs";

/**
 * GET  /api/accounting/ar → the newest A/R aging upload, each customer matched
 *                           to its FMG customer and rep agency.
 * POST /api/accounting/ar → save a new upload: { asOf, fileName, rows }. The
 *                           browser reads the QuickBooks export (lib/arAging)
 *                           and posts the lines. Owner/admin only.
 */

const PAGE_PATH = "/accounting/ar";
const SETUP =
  "A/R isn't set up in the database yet. Apply the migration 20261209010000_ar_aging.sql (supabase db push), then try again.";

async function guard(request: Request) {
  const user = await requireInternalUser(request);
  if (!user || !getAllowedPaths(user.access as UserRole).includes(PAGE_PATH)) return null;
  return user;
}

export async function GET(request: Request) {
  if (!(await guard(request))) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  try {
    return NextResponse.json(await loadLatestAr());
  } catch (e) {
    console.error("[accounting/ar]", e);
    return NextResponse.json({ error: "Couldn't load the A/R report. Refresh the page to try again." }, { status: 500 });
  }
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);

export async function POST(request: Request) {
  const user = await guard(request);
  if (!user) return NextResponse.json({ error: "Not allowed" }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { asOf?: unknown; fileName?: unknown; rows?: unknown } | null;
  const asOf = typeof body?.asOf === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.asOf) ? body.asOf : null;
  if (!asOf) return NextResponse.json({ error: "Pick the date the report was run, then upload again." }, { status: 400 });
  if (!Array.isArray(body?.rows) || !body.rows.length || body.rows.length > 5000) {
    return NextResponse.json({ error: "The report has no customer lines. Check the file and try again." }, { status: 400 });
  }
  const rows: ArParsedRow[] = [];
  for (const raw of body.rows as Record<string, unknown>[]) {
    const name = typeof raw?.name === "string" ? raw.name.trim().slice(0, 200) : "";
    if (!name) continue;
    rows.push({
      name,
      current: n(raw.current),
      d1_30: n(raw.d1_30),
      d31_60: n(raw.d31_60),
      d61_90: n(raw.d61_90),
      d90_plus: n(raw.d90_plus),
      total: n(raw.total),
    });
  }
  if (!rows.length) {
    return NextResponse.json({ error: "The report has no customer lines. Check the file and try again." }, { status: 400 });
  }

  const { data: prof } = await supabaseServer
    .from("profiles")
    .select("first_name, last_name")
    .eq("id", user.id)
    .maybeSingle();
  const p = prof as { first_name?: string | null; last_name?: string | null } | null;
  const userName = [p?.first_name, p?.last_name].filter(Boolean).join(" ") || user.email;

  try {
    const saved = await saveArUpload({
      asOf,
      fileName: typeof body.fileName === "string" ? body.fileName.slice(0, 200) : null,
      rows,
      userId: user.id,
      userName,
    });
    if (saved.needsSetup) return NextResponse.json({ error: SETUP }, { status: 503 });
    return NextResponse.json(await loadLatestAr());
  } catch (e) {
    console.error("[accounting/ar] save", e);
    return NextResponse.json({ error: "Couldn't save the report. Nothing was changed; try the upload again." }, { status: 500 });
  }
}
