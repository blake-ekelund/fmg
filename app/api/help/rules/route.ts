import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { toolsForRole } from "@/lib/assistant/helpTools";
import { BUILT_BY_APP, RULE_MAX, RULE_MIN, clearToolRulesCache, loadToolRules } from "@/lib/assistant/toolRules";

export const runtime = "nodejs";

/**
 * GET /api/help/rules — every action Sage can take, with the wording she is
 * given for it (the Sage Rules page). Owners and admins.
 *
 * PUT /api/help/rules { tool, description } — the owner's own wording for one
 * action; description null puts the built-in wording back. Owner only.
 */

const size = (def: { description?: string; input_schema: unknown }, description: string) =>
  description.length + JSON.stringify(def.input_schema ?? {}).length;

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (user.access !== "owner" && user.access !== "admin") {
    return NextResponse.json({ error: "Only an owner or admin can see Sage's rules." }, { status: 403 });
  }
  const { rules, ready } = await loadToolRules(true);
  const by = new Map(rules.map((r) => [r.tool, r]));
  // The owner's list is the whole list: every other role gets a part of it.
  const tools = toolsForRole("owner").map((t) => {
    const original = t.def.description ?? "";
    const fixed = BUILT_BY_APP[t.def.name] ?? null;
    const own = fixed ? undefined : by.get(t.def.name);
    return {
      tool: t.def.name,
      page: t.page,
      original,
      description: own?.description ?? original,
      edited: !!own,
      edited_by: own?.updated_by_name ?? null,
      edited_at: own?.updated_at ?? null,
      size: size(t.def, own?.description ?? original),
      fixed,
    };
  });
  return NextResponse.json({ ready, canEdit: user.access === "owner", tools });
}

export async function PUT(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (user.access !== "owner") {
    return NextResponse.json({ error: "Only the owner can change Sage's rules." }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { tool?: unknown; description?: unknown } | null;
  const tool = typeof body?.tool === "string" ? body.tool : "";
  const known = toolsForRole("owner").find((t) => t.def.name === tool);
  if (!known) return NextResponse.json({ error: "That isn't one of Sage's actions. Refresh the page and try again." }, { status: 400 });
  if (BUILT_BY_APP[tool]) return NextResponse.json({ error: "This one is built by the app and can't be changed here." }, { status: 400 });

  const missingTable = (message: string) => /sage_tool_rules|schema cache|does not exist/i.test(message);
  const NOT_READY = "Changes can't be saved yet: the database update for this page hasn't been applied.";

  if (body?.description === null) {
    const { error } = await supabaseServer.from("sage_tool_rules").delete().eq("tool", tool);
    if (error) return NextResponse.json({ error: missingTable(error.message) ? NOT_READY : "The original wording couldn't be put back. Please try again." }, { status: 500 });
    clearToolRulesCache();
    return NextResponse.json({ ok: true, edited: false });
  }

  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (description.length < RULE_MIN) {
    return NextResponse.json({ error: `Write at least ${RULE_MIN} characters, so Sage still knows when to use this.` }, { status: 400 });
  }
  if (description.length > RULE_MAX) {
    return NextResponse.json({ error: `Keep it under ${RULE_MAX.toLocaleString("en-US")} characters.` }, { status: 400 });
  }
  if (description === (known.def.description ?? "").trim()) {
    await supabaseServer.from("sage_tool_rules").delete().eq("tool", tool);
    clearToolRulesCache();
    return NextResponse.json({ ok: true, edited: false });
  }
  const { data: who } = await supabaseServer.from("profiles").select("first_name").eq("id", user.id).maybeSingle();
  const name = (who as { first_name: string | null } | null)?.first_name ?? null;
  const { error } = await supabaseServer.from("sage_tool_rules").upsert(
    { tool, description, updated_by: user.id, updated_by_name: name, updated_at: new Date().toISOString() },
    { onConflict: "tool" },
  );
  if (error) return NextResponse.json({ error: missingTable(error.message) ? NOT_READY : "That didn't save. Please try again." }, { status: 500 });
  clearToolRulesCache();
  return NextResponse.json({ ok: true, edited: true });
}
