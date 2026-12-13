import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { toolsForRole } from "@/lib/assistant/helpTools";
import { BUILT_BY_APP, RULE_MAX, RULE_MIN, clearToolRulesCache, loadToolRules } from "@/lib/assistant/toolRules";

export const runtime = "nodejs";

/**
 * GET /api/help/rules — every action Sage can take, with the wording she is
 * given for it and its version (the Sage Rules page). Owners and admins.
 *
 * GET /api/help/rules?history=<tool> — every saved version of one action's
 * wording, newest first.
 *
 * PUT /api/help/rules { tool, description } — the owner's own wording for one
 * action; description null puts the built-in wording back.
 * PUT /api/help/rules { tool, restore: <version id> } — bring an earlier
 * version back. Owner only.
 *
 * Every save is kept as a numbered version (table sage_tool_rule_versions):
 * the first number goes up when the built-in wording in the code changes, the
 * second counts the saves on top of it (v1.0 is the built-in wording, v1.1 the
 * first change). Versions are only ever added, so nothing saved is lost.
 */

type Version = {
  id: string;
  tool: string;
  major: number;
  minor: number;
  description: string;
  is_original: boolean;
  base_hash: string;
  kind: string;
  restored_from: string | null;
  saved_by_name: string | null;
  saved_at: string;
};

const VERSION_COLUMNS = "id, tool, major, minor, description, is_original, base_hash, kind, restored_from, saved_by_name, saved_at";
const label = (v: { major: number; minor: number }) => `v${v.major}.${v.minor}`;
const hashOf = (text: string) => createHash("sha1").update(text.trim()).digest("hex").slice(0, 16);
const missing = (message: string) => /sage_tool_rule|schema cache|does not exist/i.test(message);

const size = (def: { input_schema: unknown }, description: string) =>
  description.length + JSON.stringify(def.input_schema ?? {}).length;

/** The newest version of every action, or null when the history table isn't there yet. */
async function latestVersions(): Promise<Map<string, Version> | null> {
  const { data, error } = await supabaseServer
    .from("sage_tool_rule_versions")
    .select(VERSION_COLUMNS)
    .order("major", { ascending: false })
    .order("minor", { ascending: false })
    .order("id", { ascending: true })
    .limit(2000);
  if (error) return null;
  const by = new Map<string, Version>();
  for (const v of (data ?? []) as Version[]) if (!by.has(v.tool)) by.set(v.tool, v);
  return by;
}

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (user.access !== "owner" && user.access !== "admin") {
    return NextResponse.json({ error: "Only an owner or admin can see Sage's rules." }, { status: 403 });
  }

  const history = new URL(request.url).searchParams.get("history");
  if (history) {
    const known = toolsForRole("owner").find((t) => t.def.name === history);
    if (!known) return NextResponse.json({ error: "That isn't one of Sage's actions." }, { status: 400 });
    const { data, error } = await supabaseServer
      .from("sage_tool_rule_versions")
      .select(VERSION_COLUMNS)
      .eq("tool", history)
      .order("major", { ascending: false })
      .order("minor", { ascending: false })
      .limit(200);
    if (error) return NextResponse.json({ ready: false, versions: [] });
    return NextResponse.json({
      ready: true,
      versions: ((data ?? []) as Version[]).map((v) => ({
        id: v.id,
        label: label(v),
        description: v.description,
        is_original: v.is_original,
        kind: v.kind,
        restored_from: v.restored_from,
        saved_by: v.saved_by_name,
        saved_at: v.saved_at,
      })),
    });
  }

  const { rules, ready } = await loadToolRules(true);
  const latest = await latestVersions();
  const by = new Map(rules.map((r) => [r.tool, r]));
  // The owner's list is the whole list: every other role gets a part of it.
  const tools = toolsForRole("owner").map((t) => {
    const original = t.def.description ?? "";
    const fixed = BUILT_BY_APP[t.def.name] ?? null;
    const own = fixed ? undefined : by.get(t.def.name);
    const v = latest?.get(t.def.name);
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
      // Never changed = v1.0, the built-in wording.
      version: v ? label(v) : "v1.0",
      has_history: !!v,
    };
  });
  return NextResponse.json({ ready, hasVersions: latest !== null, canEdit: user.access === "owner", tools });
}

/**
 * Add a version for a save. The built-in wording gets a ".0" version the first
 * time an action is changed (and again whenever the code's wording changes),
 * so it is always in the history to go back to. Returns the new label, or null
 * when the history table isn't there yet (the save itself still stands).
 */
async function addVersion(input: {
  tool: string;
  original: string;
  description: string;
  kind: "edit" | "original" | "restore";
  restoredFrom?: string | null;
  userId: string;
  userName: string | null;
}): Promise<string | null> {
  const baseHash = hashOf(input.original);
  const { data: last, error } = await supabaseServer
    .from("sage_tool_rule_versions")
    .select(VERSION_COLUMNS)
    .eq("tool", input.tool)
    .order("major", { ascending: false })
    .order("minor", { ascending: false })
    .limit(1);
  if (error) return null;
  const prev = ((last ?? []) as Version[])[0];

  let major = prev?.major ?? 1;
  let minor = (prev?.minor ?? 0) + 1;
  if (!prev || prev.base_hash !== baseHash) {
    // A new built-in wording (or the first change ever): record it as .0 first.
    major = prev ? prev.major + 1 : 1;
    const { error: baseErr } = await supabaseServer.from("sage_tool_rule_versions").insert({
      tool: input.tool,
      major,
      minor: 0,
      description: input.original,
      is_original: true,
      base_hash: baseHash,
      kind: "original",
      saved_by_name: "Built in",
    });
    if (baseErr) return null;
    minor = 1;
  }
  const row = {
    tool: input.tool,
    major,
    minor,
    description: input.description,
    is_original: input.kind === "original" || input.description.trim() === input.original.trim(),
    base_hash: baseHash,
    kind: input.kind,
    restored_from: input.restoredFrom ?? null,
    saved_by: input.userId,
    saved_by_name: input.userName,
  };
  const { error: insErr } = await supabaseServer.from("sage_tool_rule_versions").insert(row);
  return insErr ? null : label(row);
}

export async function PUT(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (user.access !== "owner") {
    return NextResponse.json({ error: "Only the owner can change Sage's rules." }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { tool?: unknown; description?: unknown; restore?: unknown } | null;
  const tool = typeof body?.tool === "string" ? body.tool : "";
  const known = toolsForRole("owner").find((t) => t.def.name === tool);
  if (!known) return NextResponse.json({ error: "That isn't one of Sage's actions. Refresh the page and try again." }, { status: 400 });
  if (BUILT_BY_APP[tool]) return NextResponse.json({ error: "This one is built by the app and can't be changed here." }, { status: 400 });

  const NOT_READY = "Changes can't be saved yet: the database update for this page hasn't been applied.";
  const original = (known.def.description ?? "").trim();

  const { data: who } = await supabaseServer.from("profiles").select("first_name").eq("id", user.id).maybeSingle();
  const userName = (who as { first_name: string | null } | null)?.first_name ?? null;

  // What to save: typed wording, the original, or an earlier version.
  let description: string | null;
  let kind: "edit" | "original" | "restore" = "edit";
  let restoredFrom: string | null = null;

  if (typeof body?.restore === "string") {
    const { data: v, error } = await supabaseServer
      .from("sage_tool_rule_versions")
      .select(VERSION_COLUMNS)
      .eq("id", body.restore)
      .eq("tool", tool)
      .maybeSingle();
    if (error || !v) return NextResponse.json({ error: "That version couldn't be found. Refresh the page and try again." }, { status: 400 });
    const version = v as Version;
    restoredFrom = label(version);
    kind = "restore";
    // A version that was the built-in wording goes back to today's built-in wording.
    description = version.is_original ? null : version.description.trim();
  } else if (body?.description === null) {
    description = null;
    kind = "original";
  } else {
    description = typeof body?.description === "string" ? body.description.trim() : "";
    if (description.length < RULE_MIN) {
      return NextResponse.json({ error: `Write at least ${RULE_MIN} characters, so Sage still knows when to use this.` }, { status: 400 });
    }
    if (description.length > RULE_MAX) {
      return NextResponse.json({ error: `Keep it under ${RULE_MAX.toLocaleString("en-US")} characters.` }, { status: 400 });
    }
  }
  if (description !== null && description === original) description = null;

  // Nothing to do when it already says this.
  const { rules } = await loadToolRules(true);
  const current = rules.find((r) => r.tool === tool)?.description.trim() ?? null;
  if (current === description) return NextResponse.json({ ok: true, edited: description !== null, unchanged: true });

  if (description === null) {
    const { error } = await supabaseServer.from("sage_tool_rules").delete().eq("tool", tool);
    if (error) return NextResponse.json({ error: missing(error.message) ? NOT_READY : "The original wording couldn't be put back. Please try again." }, { status: 500 });
  } else {
    const { error } = await supabaseServer.from("sage_tool_rules").upsert(
      { tool, description, updated_by: user.id, updated_by_name: userName, updated_at: new Date().toISOString() },
      { onConflict: "tool" },
    );
    if (error) return NextResponse.json({ error: missing(error.message) ? NOT_READY : "That didn't save. Please try again." }, { status: 500 });
  }
  clearToolRulesCache();

  const version = await addVersion({
    tool,
    original,
    description: description ?? original,
    kind: description === null && kind === "edit" ? "original" : kind,
    restoredFrom,
    userId: user.id,
    userName,
  });
  return NextResponse.json({ ok: true, edited: description !== null, version });
}
