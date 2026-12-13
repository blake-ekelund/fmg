import { supabaseServer } from "@/lib/supabaseServer";
import type { HelpTool } from "./helpTools";

/**
 * The owner's own wording for Sage's actions (the Sage Rules page).
 *
 * Every action Sage can take reaches her with a description: when to use it
 * and the rules that go with it. Those are written in lib/assistant/helpTools.ts.
 * A row in sage_tool_rules replaces one action's description; no row means the
 * built-in wording. What an action DOES is never changed from here: the checks
 * in the code (confirm cards, automations created switched off, owner-only
 * routes) hold whatever the wording says.
 */

export type ToolRule = { tool: string; description: string; updated_by_name: string | null; updated_at: string };

/** Partly written by the app (the data catalog, the report rules), so not editable as one block. */
export const BUILT_BY_APP: Record<string, string> = {
  query_data: "Most of this is the list of data Sage can read, which the app builds from the data catalog.",
  create_report: "Most of this is the report rules, which are kept with the Reports page.",
};

export const RULE_MIN = 40;
export const RULE_MAX = 6000;

const TTL_MS = 60_000;
let cache: { at: number; rules: ToolRule[] } | null = null;

/** Every saved wording. Empty (not an error) until the table exists. */
export async function loadToolRules(fresh = false): Promise<{ rules: ToolRule[]; ready: boolean }> {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return { rules: cache.rules, ready: true };
  const { data, error } = await supabaseServer
    .from("sage_tool_rules")
    .select("tool, description, updated_by_name, updated_at");
  if (error) return { rules: [], ready: false };
  cache = { at: Date.now(), rules: (data ?? []) as ToolRule[] };
  return { rules: cache.rules, ready: true };
}

export function clearToolRulesCache() {
  cache = null;
}

/** Sage's tools with any saved wording put in place of the built-in one. */
export async function withToolRules(tools: HelpTool[]): Promise<HelpTool[]> {
  const { rules } = await loadToolRules();
  if (!rules.length) return tools;
  const by = new Map(rules.map((r) => [r.tool, r.description]));
  return tools.map((t) => {
    const own = by.get(t.def.name);
    return own && !BUILT_BY_APP[t.def.name] ? { ...t, def: { ...t.def, description: own } } : t;
  });
}
