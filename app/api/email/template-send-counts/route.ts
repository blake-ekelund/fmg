import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireInternalUser } from "@/lib/email/server-auth";

export const runtime = "nodejs";

/**
 * GET /api/email/template-send-counts
 *
 * How many times each designed template has been sent — total recipients
 * (`sends`) and number of send jobs (`campaigns`), keyed by template id.
 *
 * Runs with the service role so the count spans every rep's sends, not just the
 * caller's (email_send_jobs is RLS-scoped by account). Only sends made since the
 * block_template_id column shipped are attributable.
 */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data, error } = await supabaseServer
    .from("email_send_jobs")
    .select("block_template_id, target_count")
    .not("block_template_id", "is", null);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const counts: Record<string, { sends: number; campaigns: number }> = {};
  for (const row of (data ?? []) as Array<{ block_template_id: string; target_count: number | null }>) {
    const id = row.block_template_id;
    const entry = counts[id] ?? { sends: 0, campaigns: 0 };
    entry.sends += Number(row.target_count) || 0;
    entry.campaigns += 1;
    counts[id] = entry;
  }

  // Which automations send each template — the library shows it on the card so
  // nobody edits or deletes a live email unknowingly. Non-fatal if it fails.
  const usage: Record<string, string[]> = {};
  const { data: steps } = await supabaseServer
    .from("automation_steps")
    .select("template_id, automations(name)")
    .not("template_id", "is", null);
  type Auto = { name: string | null };
  for (const s of (steps ?? []) as unknown as Array<{ template_id: string; automations: Auto | Auto[] | null }>) {
    const autos = Array.isArray(s.automations) ? s.automations : s.automations ? [s.automations] : [];
    for (const a of autos) {
      if (!a?.name) continue;
      const list = (usage[s.template_id] ??= []);
      if (!list.includes(a.name)) list.push(a.name);
    }
  }

  return NextResponse.json({ counts, usage });
}
