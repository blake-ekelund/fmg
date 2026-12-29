import { canUseAmazonPayments } from "@/lib/amazonPaymentAccess";
import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { buildExport, readExportSpec } from "@/lib/assistant/reportExport";
import type { UserRole } from "@/components/UserContext";
import { SAGE_MODEL, sagePromptTokens } from "@/lib/assistant/helpAgent";
import { priceFor } from "@/lib/assistant/sageUsage";
import { CALIBRATE_BEFORE, calibrationOf, rawEstimates, realCost, roundCost, type EstRow } from "@/lib/assistant/sageCostEstimate";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * GET /api/help/usage?days=30 — the Sage usage log for the Sage Usage page.
 *
 * One row per question asked of Sage (table sage_usage_events). Owners and
 * admins only: it shows what everyone on the team typed.
 *
 * GET /api/help/usage?chat=<row id> — the whole chat that question was part
 * of, oldest first, with Sage's answers (kept since migration 20261204070000;
 * older rows have none, and a row with no chat key comes back on its own).
 *
 * GET /api/help/usage?file=<row id>&n=0 — one of the workbooks Sage made in
 * that answer, rebuilt now from its saved recipe under the caller's own role
 * (kept since migration 20261204130000). A sheet that is a lookup shows
 * today's data; a table Sage typed in is exactly as it was.
 *
 * PATCH /api/help/usage { id, resolved } — mark a question as resolved (or
 * put it back), so it leaves "Where Sage fell short" and "Needs a look".
 */

const COLUMNS =
  "id, created_at, user_name, role, pathname, page_title, question, turn, tools_used, tool_count, tool_error_count, action_count, outcome, answer_chars, duration_seconds, rating";
/** Added by migration 20261204080000; until it is pushed the log still loads, without the Resolve buttons. */
const RESOLVED = ", resolved_at";
const NO_RESOLVED = /resolved_at|resolved_by/i;
/** Added by migration 20261204130000; until it is pushed the log loads without workbooks. */
const FILES = ", files";
const NO_FILES = /\bfiles\b/i;
/** Added by migration 20261208010000; until it is pushed the log loads without costs. */
const COST = ", cost_usd, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens";
const NO_COST = /cost_usd|_tokens\b/i;
/** The chat a question belongs to (migration 20261204070000); until it is pushed the log loads question by question only. */
const CHAT = ", chat_id";
const NO_CHAT = /chat_id/i;
/** What the cost estimate is worked out from (lib/assistant/sageCostEstimate.ts). */
const EST_COLUMNS = "id, created_at, role, question, turn, tool_count, answer_chars, duration_seconds";

/**
 * How far the estimate is from real costs, from the most recent questions
 * that have one. The list and the chat panel both use this, so a question
 * shows the same estimate in both. 1 until enough real costs exist.
 */
async function calibration(): Promise<{ ratio: number; basedOn: number }> {
  const price = priceFor(SAGE_MODEL);
  if (!price) return { ratio: 1, basedOn: 0 };
  const { data, error } = await supabaseServer
    .from("sage_usage_events")
    .select(EST_COLUMNS + ", cost_usd")
    // Only questions from when the whole guide was still sent: see CALIBRATE_BEFORE.
    .lt("created_at", CALIBRATE_BEFORE)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(400);
  if (error || !data) return { ratio: 1, basedOn: 0 };
  const rows = data as unknown as EstRow[];
  return calibrationOf(rows, rawEstimates(rows, sagePromptTokens, price));
}

/**
 * Give every question with no real cost an estimated one (cost_est).
 * `around` is the questions to judge the prompt cache by: the rows
 * themselves, or for one chat, everything asked just before and during it.
 */
function addEstimates(rows: Record<string, unknown>[], around: EstRow[], ratio: number): void {
  const price = priceFor(SAGE_MODEL);
  if (!price) return;
  const raw = rawEstimates(around, sagePromptTokens, price);
  for (const r of rows) {
    if (realCost(r as { cost_usd?: number | string | null }) !== null) continue;
    const guess = raw.get(r.id as string);
    if (guess) r.cost_est = roundCost(guess * ratio);
  }
}

const SAFE_FILENAME = /^[\w\- ]+\.(xlsx|csv)$/;

type SavedFile = { label?: unknown; filename?: unknown; spec?: unknown };
/** What the page needs to draw a workbook's button: never the recipe itself. */
function fileNames(row: Record<string, unknown>): Record<string, unknown> {
  const { files, ...rest } = row;
  const list = Array.isArray(files) ? (files as SavedFile[]) : [];
  return {
    ...rest,
    files: list.map((f) => ({
      label: typeof f?.label === "string" ? f.label : "Workbook",
      filename: typeof f?.filename === "string" ? f.filename : "report.xlsx",
    })),
  };
}
type UsageSource = "sage_usage_events" | "sage_usage_nonfinancial";
const PAGE = 1000;
const MAX_ROWS = 5000;

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (user.access !== "owner" && user.access !== "admin") {
    return NextResponse.json({ error: "Only an owner or admin can see how the team uses Sage." }, { status: 403 });
  }

  const source: UsageSource = canUseAmazonPayments(user.id, user.access) ? "sage_usage_events" : "sage_usage_nonfinancial";
  const chatOf = new URL(request.url).searchParams.get("chat");
  if (chatOf) return chat(chatOf, source);
  const fileOf = new URL(request.url).searchParams.get("file");
  if (fileOf) return file(fileOf, Number(new URL(request.url).searchParams.get("n") ?? 0), user.access as UserRole, user.id, source);

  const asked = Number(new URL(request.url).searchParams.get("days"));
  const days = [7, 30, 90, 365].includes(asked) ? asked : 30;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();

  const rows: Record<string, unknown>[] = [];
  let canResolve = true;
  let hasFiles = true;
  let hasCost = true;
  let hasChats = true;
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    // A stable order (time, then id) so paging can't skip or repeat rows.
    const page = (cols: string) =>
      supabaseServer
        .from(source)
        .select(cols)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, from + PAGE - 1);
    const cols = () => COLUMNS + (canResolve ? RESOLVED : "") + (hasFiles ? FILES : "") + (hasCost ? COST : "") + (hasChats ? CHAT : "");
    let { data, error } = await page(cols());
    // A column whose migration isn't applied yet is dropped and the page read again.
    for (let tries = 0; error && tries < 4; tries++) {
      if (hasChats && NO_CHAT.test(error.message)) hasChats = false;
      else if (hasCost && NO_COST.test(error.message)) hasCost = false;
      else if (hasFiles && NO_FILES.test(error.message)) hasFiles = false;
      else if (canResolve && NO_RESOLVED.test(error.message)) canResolve = false;
      else break;
      ({ data, error } = await page(cols()));
    }
    if (error) {
      // Table not there yet: the page explains what to do instead of erroring.
      if (/sage_usage_events|schema cache|does not exist/i.test(error.message)) {
        return NextResponse.json({ ready: false, days, rows: [] });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    rows.push(...((data ?? []) as unknown as Record<string, unknown>[]).map(fileNames));
    if (!data || data.length < PAGE) break;
  }

  // Questions from before costs were kept get an estimate, marked as one on the page.
  let estimate = { ratio: 1, basedOn: 0 };
  try {
    if (hasCost) estimate = await calibration();
    addEstimates(rows, rows as unknown as EstRow[], estimate.ratio);
  } catch (e) {
    console.error("[help/usage] estimate", e);
  }

  return NextResponse.json({
    ready: true,
    days,
    rows,
    canResolve,
    hasFiles,
    hasCost,
    hasChats,
    estimateCheckedAgainst: estimate.basedOn,
    truncated: rows.length >= MAX_ROWS,
  });
}

export async function PATCH(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (user.access !== "owner" && user.access !== "admin") {
    return NextResponse.json({ error: "Only an owner or admin can mark Sage questions as resolved." }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { id?: unknown; resolved?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || typeof body?.resolved !== "boolean") {
    return NextResponse.json({ error: "That didn't save. Refresh the page and try again." }, { status: 400 });
  }
  if (!canUseAmazonPayments(user.id, user.access)) {
    const { data: visible } = await supabaseServer.from("sage_usage_nonfinancial").select("id").eq("id", id).maybeSingle();
    if (!visible) return NextResponse.json({ error: "Question unavailable." }, { status: 404 });
  }
  const resolved_at = body.resolved ? new Date().toISOString() : null;
  const { data, error } = await supabaseServer
    .from("sage_usage_events")
    .update({ resolved_at, resolved_by: body.resolved ? user.id : null })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) {
    const missing = NO_RESOLVED.test(error.message) || /schema cache/i.test(error.message);
    return NextResponse.json(
      { error: missing ? "Marking as resolved isn't switched on yet. Blake needs to run the database update (db push) first." : error.message },
      { status: missing ? 409 : 500 },
    );
  }
  if (!data) return NextResponse.json({ error: "That question is no longer in the log." }, { status: 404 });
  return NextResponse.json({ ok: true, resolved_at });
}

async function chat(rowId: string, source: UsageSource) {
  if (!/^[0-9a-f-]{36}$/i.test(rowId)) return NextResponse.json({ error: "Unknown question." }, { status: 400 });
  const { data: row, error } = await supabaseServer
    .from(source)
    .select("id, user_id, chat_id")
    .eq("id", rowId)
    .maybeSingle();
  // Columns not there yet: the page says answers aren't being kept.
  if (error) return NextResponse.json({ ready: false, turns: [] });
  if (!row) return NextResponse.json({ error: "That question is no longer in the log." }, { status: 404 });

  const r = row as { id: string; user_id: string | null; chat_id: string | null };
  const turns = (cols: string) => {
    let q = supabaseServer.from(source).select(cols);
    // (resolved_at is left out here: the panel takes it from the row that was clicked.)
    // A chat is one person's: the key alone never pulls in someone else's rows.
    if (r.chat_id && r.user_id) q = q.eq("chat_id", r.chat_id).eq("user_id", r.user_id);
    else q = q.eq("id", r.id);
    return q.order("created_at", { ascending: true }).order("id", { ascending: true }).limit(200);
  };
  let { data, error: e2 } = await turns(COLUMNS + ", answer" + FILES + COST);
  // Cost or workbook columns not pushed yet: the chat still opens without them.
  if (e2 && NO_COST.test(e2.message)) ({ data, error: e2 } = await turns(COLUMNS + ", answer" + FILES));
  if (e2 && NO_FILES.test(e2.message)) ({ data, error: e2 } = await turns(COLUMNS + ", answer"));
  if (e2) return NextResponse.json({ error: e2.message }, { status: 500 });
  const list = ((data ?? []) as unknown as Record<string, unknown>[]).map(fileNames);
  try {
    if (list.some((t) => realCost(t as { cost_usd?: number | string | null }) === null)) {
      // Whoever used Sage just before or during this chat decides whether the prompt cache was warm.
      const first = new Date(list[0].created_at as string).getTime() - (Number(list[0].duration_seconds) || 0) * 1000;
      const { data: near } = await supabaseServer
        .from("sage_usage_events")
        .select(EST_COLUMNS)
        .gte("created_at", new Date(first - 10 * 60_000).toISOString())
        .lte("created_at", list[list.length - 1].created_at as string)
        .order("created_at", { ascending: true })
        .limit(1000);
      const { ratio } = await calibration();
      addEstimates(list, ((near as unknown as EstRow[] | null) ?? []).length ? (near as unknown as EstRow[]) : (list as unknown as EstRow[]), ratio);
    }
  } catch (e) {
    console.error("[help/usage] chat estimate", e);
  }
  return NextResponse.json({ ready: true, turns: list });
}

/** One workbook from an answer, rebuilt now under the caller's role. */
async function file(rowId: string, n: number, role: UserRole, viewerId: string, source: UsageSource) {
  if (!/^[0-9a-f-]{36}$/i.test(rowId) || !Number.isInteger(n) || n < 0) {
    return NextResponse.json({ error: "Unknown workbook." }, { status: 400 });
  }
  const { data, error } = await supabaseServer.from(source).select("files").eq("id", rowId).maybeSingle();
  if (error) return NextResponse.json({ error: "Workbooks aren't being kept yet. Blake needs to run the database update first." }, { status: 409 });
  const list = Array.isArray((data as { files?: unknown } | null)?.files) ? ((data as { files: SavedFile[] }).files) : [];
  const saved = list[n];
  if (!saved) return NextResponse.json({ error: "That workbook wasn't kept with this question." }, { status: 404 });
  try {
    const spec = readExportSpec(saved.spec);
    const { body, contentType } = await buildExport(spec, role, viewerId);
    const filename =
      typeof saved.filename === "string" && SAFE_FILENAME.test(saved.filename) && saved.filename.endsWith("." + spec.format)
        ? saved.filename
        : "report." + spec.format;
    return new Response(body as BodyInit, {
      headers: { "Content-Type": contentType, "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "That workbook couldn't be built." }, { status: 400 });
  }
}
