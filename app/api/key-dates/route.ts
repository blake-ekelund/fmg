import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { fmgToday } from "@/lib/keyDates";
import { KEY_DATES_HINT, KeyDatesNotReady, deleteRule, listKeyDates, saveRule, setDone, setYearDate } from "@/lib/keyDatesStore";

export const runtime = "nodejs";

/**
 * Key Dates (lib/keyDates.ts).
 *
 * GET                                   every key date, with this and next time
 * POST   { …fields }                    add one                  (owner / admin)
 * PATCH  { id, …fields }                change one               (owner / admin)
 * PATCH  { id, year, action: "date", date | null }   this year's (owner / admin)
 * PATCH  { id, year, action: "done" | "reopen" }     any staff
 * DELETE ?id=                           remove one               (owner / admin)
 */

const canEdit = (access: string | null) => access === "owner" || access === "admin";
const ID = /^[0-9a-f-]{36}$/i;

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const failed = (e: unknown) =>
  e instanceof KeyDatesNotReady ? bad(KEY_DATES_HINT, 503) : bad(e instanceof Error ? e.message : "Something went wrong. Try again.");

async function list(access: string | null) {
  const today = fmgToday();
  const items = await listKeyDates(today);
  return NextResponse.json(
    { ready: items !== null, today, canEdit: canEdit(access), items: items ?? [] },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return bad("Not authenticated", 401);
  try {
    return await list(user.access);
  } catch (e) {
    return failed(e);
  }
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return bad("Not authenticated", 401);
  if (!canEdit(user.access)) return bad("Only an owner or admin can add key dates.", 403);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return bad("Nothing to save.");
  try {
    await saveRule(null, body);
    return await list(user.access);
  } catch (e) {
    return failed(e);
  }
}

export async function PATCH(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return bad("Not authenticated", 401);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" && ID.test(body.id) ? body.id : null;
  if (!body || !id) return bad("This page is out of date. Refresh it and try again.");
  try {
    if (body.action === "done" || body.action === "reopen") {
      const { data } = await supabaseServer.from("profiles").select("first_name").eq("id", user.id).maybeSingle();
      const by = (data as { first_name: string | null } | null)?.first_name?.trim() || user.email;
      await setDone(id, Number(body.year), body.action === "done", by);
    } else {
      if (!canEdit(user.access)) return bad("Only an owner or admin can change key dates.", 403);
      if (body.action === "date") await setYearDate(id, Number(body.year), body.date === null ? null : String(body.date ?? ""));
      else await saveRule(id, body);
    }
    return await list(user.access);
  } catch (e) {
    return failed(e);
  }
}

export async function DELETE(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return bad("Not authenticated", 401);
  if (!canEdit(user.access)) return bad("Only an owner or admin can delete key dates.", 403);
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!ID.test(id)) return bad("Unknown key date.");
  try {
    await deleteRule(id);
    return await list(user.access);
  } catch (e) {
    return failed(e);
  }
}
