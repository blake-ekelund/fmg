import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { insertTaskAs } from "@/lib/taskInsert";
import {
  cleanIdeas,
  fileIdeas,
  IDEA_COLUMNS,
  IDEA_STATUSES,
  NOT_SET_UP,
  runDailyReview,
  type Idea,
  type IdeaStatus,
} from "@/lib/selfImprovement";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Self Improvement (/self-improvement). Two kinds of caller:
 *
 *   • An owner or admin, signed in, from the page.
 *   • Claude Code, with `Authorization: Bearer <SELF_IMPROVEMENT_TOKEN>`: it
 *     reviews the code and the pages, files what it finds, picks up what was
 *     approved, and reports back. It can never approve or dismiss anything.
 *
 * GET                       → { ready, ideas, lastRun }        (?status=approved to narrow)
 * POST { action: "review" } → run the daily review now          (people only)
 * POST { action: "task", id }→ put the idea on the Task List     (people only)
 * POST { ideas: [...] }     → file ideas from a code review      (Claude Code only)
 * PATCH { id, status }      → people: new | approved | dismissed | done
 *                             Claude Code: building | done, with result_url / result_note,
 *                             and only for an idea that was approved
 */

type Caller = { kind: "person"; id: string; name: string } | { kind: "agent" };

function sameToken(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function caller(request: Request): Promise<Caller | NextResponse> {
  const token = process.env.SELF_IMPROVEMENT_TOKEN;
  const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (token && token.length >= 24 && bearer && sameToken(bearer, token)) return { kind: "agent" };

  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not signed in. Sign in and try again." }, { status: 401 });
  if (user.access !== "owner" && user.access !== "admin") {
    return NextResponse.json({ error: "Only an owner or admin can open Self Improvement." }, { status: 403 });
  }
  const { data } = await supabaseServer.from("profiles").select("first_name").eq("id", user.id).maybeSingle();
  const name = (data as { first_name: string | null } | null)?.first_name?.trim() || user.email || "Someone";
  return { kind: "person", id: user.id, name };
}

const notSetUp = () =>
  NextResponse.json({ ready: false, ideas: [], lastRun: null });

export async function GET(request: Request) {
  const who = await caller(request);
  if (who instanceof NextResponse) return who;

  const status = new URL(request.url).searchParams.get("status");
  let q = supabaseServer.from("improvement_ideas").select(IDEA_COLUMNS).order("created_at", { ascending: false }).limit(500);
  if (status && (IDEA_STATUSES as readonly string[]).includes(status)) q = q.eq("status", status);

  const [ideas, run] = await Promise.all([
    q,
    supabaseServer.from("improvement_runs").select("ran_at, source, read, added, note").order("ran_at", { ascending: false }).limit(1),
  ]);
  if (ideas.error) {
    if (NOT_SET_UP.test(ideas.error.message)) return notSetUp();
    return NextResponse.json({ error: `The list couldn't be loaded (${ideas.error.message}). Try again.` }, { status: 500 });
  }
  return NextResponse.json({ ready: true, ideas: ideas.data ?? [], lastRun: run.data?.[0] ?? null });
}

export async function POST(request: Request) {
  const who = await caller(request);
  if (who instanceof NextResponse) return who;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  if (who.kind === "agent") {
    const ideas = cleanIdeas(body.ideas);
    if (!ideas.length) return NextResponse.json({ error: "Send { ideas: [{ title, kind, area, why, suggestion, effort, brief }] }." }, { status: 400 });
    const filed = await fileIdeas(ideas.slice(0, 25), "code_review");
    if (filed.error) return NextResponse.json({ error: filed.error }, { status: 500 });
    await supabaseServer.from("improvement_runs").insert({
      source: "code_review",
      read: { sent: ideas.length },
      added: filed.added,
      note: typeof body.note === "string" ? body.note.slice(0, 500) : null,
    });
    return NextResponse.json({ ok: true, added: filed.added });
  }

  if (body.action === "review") {
    const result = await runDailyReview();
    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  }

  if (body.action === "task" && typeof body.id === "string") {
    const { data, error } = await supabaseServer.from("improvement_ideas").select(IDEA_COLUMNS).eq("id", body.id).maybeSingle();
    const idea = data as Idea | null;
    if (error || !idea) return NextResponse.json({ error: "That idea is no longer on the list. Refresh the page." }, { status: 404 });
    if (idea.task_id) return NextResponse.json({ ok: true, taskId: idea.task_id });

    const made = await insertTaskAs(who.id, {
      name: `Improve: ${idea.title}`.slice(0, 200),
      description: [idea.suggestion, idea.why && `Why: ${idea.why}`].filter(Boolean).join("\n\n") || null,
      notes: [idea.area && `Page: ${idea.area}`, "From Self Improvement"].filter(Boolean).join("\n"),
      owner: who.name,
      priority: "Medium",
      status: "todo",
      completed: false,
    });
    if (made.error || !made.id) {
      return NextResponse.json({ error: `The task couldn't be added (${made.error ?? "no reason given"}). Try again.` }, { status: 500 });
    }
    await supabaseServer.from("improvement_ideas").update({ task_id: made.id }).eq("id", idea.id);
    return NextResponse.json({ ok: true, taskId: made.id });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

export async function PATCH(request: Request) {
  const who = await caller(request);
  if (who instanceof NextResponse) return who;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof body.id === "string" ? body.id : "";
  const status = body.status as IdeaStatus;
  if (!id || !(IDEA_STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: "Send { id, status }." }, { status: 400 });
  }

  if (who.kind === "agent") {
    // Claude Code only moves an idea a person approved, and only forward.
    if (status !== "building" && status !== "done") {
      return NextResponse.json({ error: "Only a person can approve, dismiss or reopen an idea." }, { status: 403 });
    }
    const url = typeof body.result_url === "string" && /^https:\/\//i.test(body.result_url) ? body.result_url.slice(0, 500) : null;
    const note = typeof body.result_note === "string" ? body.result_note.slice(0, 1000) : null;
    const { data, error } = await supabaseServer
      .from("improvement_ideas")
      .update({ status, ...(url ? { result_url: url } : {}), ...(note ? { result_note: note } : {}) })
      .eq("id", id)
      .in("status", ["approved", "building"])
      .select("id");
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data?.length) return NextResponse.json({ error: "That idea is not approved, so it was left alone." }, { status: 409 });
    return NextResponse.json({ ok: true });
  }

  if (status === "building") {
    return NextResponse.json({ error: "\"Being built\" is set by Claude Code when it starts on an approved idea." }, { status: 400 });
  }
  const { error } = await supabaseServer
    .from("improvement_ideas")
    .update({
      status,
      decided_at: status === "new" ? null : new Date().toISOString(),
      decided_by_name: status === "new" ? null : who.name,
    })
    .eq("id", id);
  if (error) return NextResponse.json({ error: `The change couldn't be saved (${error.message}). Try again.` }, { status: 500 });
  return NextResponse.json({ ok: true });
}
