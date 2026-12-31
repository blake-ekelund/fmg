import { after, NextResponse } from "next/server";
import { uuid } from "@/lib/chat";
import { beginTurn, TurnConflict } from "@/lib/assistant/turnStore";
import { TurnReply, TURN_TIMEOUT, interrupted, type TurnEvent } from "@/lib/assistant/turn";
import { requireInternalUser } from "@/lib/email/server-auth";
import {
  helpAssistantConfigured,
  streamChatAnswer,
  type HelpChatMessage,
  type ChatEvent,
} from "@/lib/assistant/helpAgent";
import type { UserRole } from "@/components/UserContext";
import { guideForPath } from "@/lib/help";
import { canOpenPath } from "@/components/navConfig";
import { logSageUsage, newTally, type UsageFile } from "@/lib/assistant/sageUsage";

export const runtime = "nodejs";
// Creating drafts calls the AI generators (up to ~2 min for a blog post).
export const maxDuration = 300;

/**
 * POST /api/help/assistant — one turn of Sage, the in-app assistant.
 *
 * Body: { messages: { role, content }[], pathname: string, conversationId?: string,
 *         chatId?: string, attachments?: { name, text }[] }
 * Returns: NDJSON stream of ChatEvent — {t:"text"|"status", v} and
 * {t:"action", label, href} for each draft Sage creates.
 *
 * Internal staff only. The role comes from the session (never the body) and
 * decides which guide entries and tools Sage gets. Tools that call our own API
 * routes forward the user's token, so they act exactly as the user.
 */

// How much of the chat the model sees. A guided flow (a new discount code is
// one short question per reply) runs past 20 messages, and when the window was
// 20 the first answers fell off and Sage asked for the code and store again.
const MAX_MESSAGES = 60;
const MAX_CHARS = 4000;

/* Files the user attached in this chat (resent each turn — they're never saved
   with the conversation). Text only; Sage's tools read them by name. */
const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_CHARS = 1_500_000;

function readAttachments(raw: unknown): { name: string; text: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (a): a is { name: string; text: string } =>
        !!a && typeof a === "object" && typeof (a as { name?: unknown }).name === "string" && typeof (a as { text?: unknown }).text === "string",
    )
    .slice(-MAX_ATTACHMENTS)
    .map((a) => ({ name: a.name.slice(0, 200), text: a.text.slice(0, MAX_ATTACHMENT_CHARS) }));
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!helpAssistantConfigured()) {
    const off: ChatEvent = { t: "text", v: "Sage isn't switched on yet (the server is missing its AI key). Ask Blake to enable it." };
    return new Response(JSON.stringify(off) + "\n", { headers: { "Content-Type": "application/x-ndjson; charset=utf-8" } });
  }

  const body = (await request.json().catch(() => ({}))) as {
    turnId?: unknown;
    version?: unknown;
    direct?: unknown;
    viewer?: unknown;
    messages?: unknown;
    pathname?: unknown;
    conversationId?: unknown;
    chatId?: unknown;
    attachments?: unknown;
  };
  const direct=body.direct===true;
  if(body.turnId !== undefined && (!uuid(body.turnId) || body.viewer !== user.id ||
     (body.conversationId != null && !uuid(body.conversationId)))) {
    return NextResponse.json({error:"Check your signed-in account and conversation."},{status:400});
  }
  if(direct && (body.viewer!==user.id || !canOpenPath(user.access as UserRole,"/chat")))
    return NextResponse.json({error:"Switch to your own Chat account."},{status:403});
  const pathname = direct?"/chat":
    typeof body.pathname === "string" && body.pathname.startsWith("/") ? body.pathname.slice(0, 200) : "/dashboard";
  const raw = Array.isArray(body.messages) ? body.messages : [];
  const messages: HelpChatMessage[] = raw
    .filter(
      (m): m is HelpChatMessage =>
        !!m &&
        typeof m === "object" &&
        ((m as HelpChatMessage).role === "user" || (m as HelpChatMessage).role === "assistant") &&
        typeof (m as HelpChatMessage).content === "string",
    )
    .slice(-MAX_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));

  // The API needs the conversation to open on a user turn.
  while (messages.length && messages[0].role !== "user") messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return NextResponse.json({ error: "Send at least one message ending with a user turn." }, { status: 400 });
  }

  const ctx = {
    direct,
    signal:AbortSignal.timeout(TURN_TIMEOUT),
    role: user.access as UserRole,
    userId: user.id,
    firstName: direct ? user.firstName : undefined,
    origin: new URL(request.url).origin,
    authorization: request.headers.get("authorization") ?? "",
    conversationId: typeof body.conversationId === "string" ? body.conversationId : null,
    attachments: readAttachments(body.attachments),
    pathname,
    usage: newTally(),
  };
  const startedAt = Date.now();
  const question = messages[messages.length - 1].content;
  const turnNumber = messages.filter((m) => m.role === "user").length;
  // Made by the widget, one per chat: groups this chat's questions in the usage log.
  const chatId = typeof body.chatId === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.chatId) ? body.chatId : null;
  // Old open tabs still persist their own replies. New tabs reserve a slot
  // before running tools, then the server owns that turn until completion.
  let turn: Awaited<ReturnType<typeof beginTurn>> | undefined;
  if (uuid(body.turnId)) {
    try {
      turn = await beginTurn({userId:user.id,direct,conversationId:ctx.conversationId,
        turnId:body.turnId,version:typeof body.version==="string"?body.version:null,question});
      ctx.conversationId = turn.id;
    } catch (e) {
      const conflict = e instanceof TurnConflict;
      return NextResponse.json({error:conflict?e.message:"Couldn’t save the request. No work started."},{status:conflict?409:503});
    }
  }
  const encoder = new TextEncoder();
  let listening = true;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Detach only the reader when the browser leaves. Register the running
      // promise with Next so a disconnect doesn't end the server's lifetime.
      const reply = new TurnReply();
      const send = (event: TurnEvent) => {
        if (!listening || request.signal.aborted) return;
        try { controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")); }
        catch { listening = false; }
      };
      async function work() {
        if (turn) send({t:"accepted",id:turn.id});
        let failed = false;
        const files: UsageFile[] = [];
        try {
          for await (const event of streamChatAnswer(ctx,pathname,messages)) {
            reply.add(event,direct);
            if (!direct && event.t==="action" && "download" in event) {
              files.push({label:event.label,filename:event.download.filename,spec:event.download.spec});
            }
            send(event);
          }
          if (!reply.text.trim() && !reply.actions.length && !reply.photo) throw new Error("No reply");
        } catch (e) {
          failed = true;
          if (!direct) console.error("[help/assistant]",e);
          const error = {t:"text",v:"\n\n"+interrupted} as const;
          reply.add(error,direct);
          send(error);
        }
        try {
          const usageId = await logSageUsage({
            userId:ctx.userId,role:ctx.role,pathname,pageTitle:guideForPath(pathname)?.title ?? null,
            question:direct?"Private Sage message":question,turn:turnNumber,chatId:direct?null:chatId,
            tally:ctx.usage,answer:direct?"":reply.text,files,failed,startedAt,
          });
          if (usageId && !direct) {
            const meta = {t:"meta",usageId} as const;
            reply.add(meta,direct);
            send(meta);
          }
        } catch { /* Usage logging must not cost the user a reply. */ }
        if (turn) {
          const version = await turn.finish(reply.message());
          send(version ? {t:"saved",version} : {t:"unsaved"});
        }
      }
      const job = work().finally(() => {
        try { controller.close(); } catch { /* reader disconnected */ }
      });
      if (turn) after(job);
      return job;
    },
    cancel() { listening=false; },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
