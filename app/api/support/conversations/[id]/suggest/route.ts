import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireInternalUser } from "@/lib/email/server-auth";
import { MAX_CHARS, MAX_TURNS, REPLIES_SCHEMA, REWRITE_SCHEMA, ask, rules, transcript, type Row } from "@/lib/support/suggestReplies";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/support/conversations/<id>/suggest — AI help writing a reply.
 *
 *   {}                      → { replies: [{ label, text } × 3] }
 *                             three ready-to-send replies to where the chat is
 *                             now, each taking a different approach.
 *   { draft, instruction }  → { reply }
 *                             the rep's draft rewritten as they asked
 *                             ("shorter", "warmer", "offer a replacement").
 *
 * Nothing is sent from here: the rep picks, edits and sends through the normal
 * reply action. The model sees the transcript and team notes only, and is told
 * never to invent order details, tracking, policies or promises — where a fact
 * is missing the reply says the rep will check, or asks the customer for it.
 */

const clean = (v: unknown) => String(v ?? "").replace(/\s+\n/g, "\n").trim().slice(0, MAX_CHARS);

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "AI suggestions aren't set up (ANTHROPIC_API_KEY is missing)." }, { status: 503 });
  }

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const body = (await request.json().catch(() => ({}))) as { draft?: unknown; instruction?: unknown };
  const draft = clean(body.draft);
  const instruction = String(body.instruction ?? "").trim().slice(0, 300);

  const [{ data: conversation }, { data: rows }, { data: profile }] = await Promise.all([
    supabaseServer.from("support_conversations").select("store, name, subject").eq("id", id).maybeSingle(),
    supabaseServer
      .from("support_messages")
      .select("role, content, author_name")
      .eq("conversation_id", id)
      .order("seq", { ascending: false })
      .limit(MAX_TURNS),
    supabaseServer.from("profiles").select("first_name").eq("id", user.id).maybeSingle(),
  ]);
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const rep = (profile?.first_name as string | null)?.trim() || "the rep";
  const customerName = (conversation.name as string | null)?.trim().split(/\s+/)[0] || "";
  const history = transcript(((rows ?? []) as Row[]).reverse(), customerName ? `Customer (${customerName})` : "Customer");
  const system = rules(String(conversation.store ?? ""), rep);

  try {
    if (draft && instruction) {
      const out = await ask<{ reply: string }>(
        system,
        `The conversation so far:\n${history}\n\n${rep}'s draft reply:\n"""${draft}"""\n\nRewrite the draft as asked, keeping its meaning and any facts in it unless the request changes them. The request: ${instruction}\n\nReturn only the rewritten reply.`,
        REWRITE_SCHEMA,
      );
      const reply = clean(out?.reply);
      if (!reply) return NextResponse.json({ error: "Couldn't rewrite that. Try wording the request differently." }, { status: 502 });
      return NextResponse.json({ reply });
    }

    const out = await ask<{ replies: { label: string; text: string }[] }>(
      system,
      `The conversation so far:\n${history}\n\nWrite exactly three replies ${rep} could send next. Make them genuinely different approaches to this moment, not rewordings of one reply: for example answering directly, asking for the one detail needed to help, or acknowledging the problem and saying what happens next. Give each a label of 2 to 4 words naming its approach (e.g. "Ask for order number", "Apologise and check").`,
      REPLIES_SCHEMA,
    );
    const replies = (out?.replies ?? [])
      .map((r) => ({ label: String(r.label ?? "").trim().slice(0, 40), text: clean(r.text) }))
      .filter((r) => r.label && r.text)
      .slice(0, 3);
    if (!replies.length) return NextResponse.json({ error: "No suggestions this time." }, { status: 502 });
    return NextResponse.json({ replies });
  } catch (e) {
    const message =
      e instanceof Anthropic.RateLimitError
        ? "The AI is busy. Try again in a moment."
        : e instanceof Anthropic.APIError
          ? `The AI couldn't answer (${e.status ?? "error"}).`
          : "Couldn't get suggestions.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
