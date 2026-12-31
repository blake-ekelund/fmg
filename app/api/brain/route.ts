import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer as db } from "@/lib/supabaseServer";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { topics, type BrainRow } from "@/lib/assistant/brainTopics";
import { skillLimit, skillParts } from "@/lib/assistant/skillSections";
import { guideProblem } from "@/lib/assistant/brandBrief";

const columns = "topic,revision,action,content,approved,saved_at";
const fail = (error: string, status = 500) => NextResponse.json({ error }, { status });
const conflict = () => fail("Someone changed this topic. Copy your edits, then reload to review the latest version.", 409);

async function staff(request: Request) {
  const user = await requireInternalUser(request);
  return user && canOpenPath(user.access as UserRole, "/brain") ? user : null;
}

export async function GET(request: Request) {
  const user = await staff(request);
  if (!user) return fail("Sign in with an FMG staff account.", 403);
  const history = new URL(request.url).searchParams.get("history");
  if (history !== null) {
    if (!topics.some(t => t.id === history)) return fail("Unknown topic.", 400);
    const { data, error } = await db.from("sage_brain_versions").select(columns)
      .eq("topic", history).order("revision", { ascending: false }).limit(50);
    if (error) return fail("Could not load version history.");
    return NextResponse.json({ versions: data });
  }
  const { data, error } = await db.from("sage_brain_current").select(columns);
  if (error) return fail("Could not load the shared Brain. Please retry.");
  const rows = (data ?? []) as BrainRow[];
  return NextResponse.json({
    canApprove: user.access === "owner",
    pages: topics.map(t => ({ ...t, current: rows.find(r => r.topic === t.id) ?? null })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: Request) {
  const user = await staff(request);
  if (!user) return fail("Sign in with an FMG staff account.", 403);
  const input = await request.json().catch(() => null);
  const topic = topics.find(t => t.id === input?.topic);
  if (!topic) return fail("Unknown topic.", 400);
  const { action, revision, content } = input;
  if (action !== "draft" && action !== "approve" && action !== "pause") return fail("Unknown action.", 400);
  if (action !== "draft" && user.access !== "owner") return fail("Only the owner can change what Sage uses.", 403);
  const skill=topic.section==="Skills" || topic.master;
  const limit=skill?skillLimit:1800;
  if (!Number.isSafeInteger(revision) || revision < 0 || typeof content !== "string" ||
      !content.trim() || content.length > limit || content.includes("\0")) return fail("Use 1 to "+limit.toLocaleString("en-US")+" characters.", 400);
  if((skill || topic.integration) && action==="draft" && (!content.startsWith("## ") || skillParts(content).some(p=>!p.body)))
    return fail("Check each section has instructions. If you opened an older editor, reload Brain first.",400);
  if(topic.master && action!=="pause"){
    const problem=guideProblem(skillParts(content),topic.builtIn!);
    if(problem || skillParts(content).some(p=>!p.body))return fail(problem || "Fill in each section before saving.",400);
  }

  const { data, error } = await db.from("sage_brain_current").select(columns).eq("topic", topic.id).maybeSingle();
  if (error) return fail("Could not verify the current version.");
  const previous = data as BrainRow | null;
  if ((previous?.revision ?? 0) !== revision) return conflict();
  const saved = previous?.content ?? topic.starter;
  if (action !== "draft" && content !== saved) return conflict();
  if (action === "pause" && !previous?.approved) return fail("This topic is already inactive.", 400);
  const next = {
    topic: topic.id, revision: revision + 1, action, actor: user.id,
    content: action === "draft" ? content.trim() : saved,
    approved: action === "approve" ? saved : action === "pause" ? null : previous?.approved ?? null,
  };
  const result = await db.from("sage_brain_versions").insert(next).select(columns).single();
  if (result.error?.code === "23505") return conflict();
  if (result.error || !result.data) return fail("Could not save the change. Your text is still here.");
  return NextResponse.json({ current: result.data });
}
