import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireInternalUser } from "@/lib/email/server-auth";
import { fileLabel } from "@/lib/chatFiles";
import { verifiedFiles } from "@/lib/chatFilesServer";
import { withMarks } from "@/lib/chatMarksServer";
import { uuid } from "@/lib/chat";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";

export const runtime = "nodejs";

/**
 * One storefront chat conversation.
 *
 *   GET  — the full transcript, including the tool calls behind each bot reply
 *          and internal notes. Only the assigned rep clears the inbox flag.
 *   POST — act on it. Customer replies, resolution checks and ownership
 *          changes go through the same versioned ticket transaction.
 *            reply  — a message the SHOPPER sees, in the widget, on its next
 *                     poll. Sending one also takes the conversation ('human'),
 *                     which is what silences the bot.
 *            note   — internal only. Never leaves this table. The storefront's
 *                     poll filters role='note' out and that is the only thing
 *                     keeping it internal, so do not add a delivery path here.
 *            status — hand back to the bot, or close.
 *            claim  — take the thread without saying anything yet.
 *
 * Internal-only, same guard as the rest of the portal.
 */

const MAX_REPLY = 4000;

type PostBody = {
  teamView?: boolean;
  version?: number;
  takeFrom?: string;
  files?:unknown;
  requestId?:string;
  action?: "reply" | "note" | "status" | "claim" | "check_resolved" | "typing";
  text?: string;
  /** For action "typing": true while the rep is typing a reply, false to clear. */
  typing?: boolean;
  status?: "bot" | "needs_human" | "human" | "closed";
};

function tableMissing(message: string): boolean {
  // Deliberately narrow. "does not exist" on its own also fires for a missing
  // COLUMN, and reporting that as "run the migration" sends someone to re-run
  // a migration that already ran while the real cause — a column added to the
  // file after it was applied — stays invisible. Match the relation, not the
  // phrase.
  return (
    /relation \"?[a-z_.]*support_(conversations|messages)\"? does not exist/i.test(
      message
    ) || /schema cache/i.test(message)
  );
}

async function agentName(profileId: string): Promise<string> {
  const { data } = await supabaseServer
    .from("profiles")
    .select("first_name, email")
    .eq("id", profileId)
    .maybeSingle();
  return (
    (data?.first_name as string | null)?.trim() ||
    (data?.email as string | null)?.split("@")[0] ||
    "Sassy team"
  );
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if(!canOpenPath(user.access as UserRole,"/customer-service"))
    return NextResponse.json({error:"Customer Service access required."},{status:403});
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const { data: conversation, error } = await supabaseServer
    .from("support_conversations")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: tableMissing(error.message) ? "not migrated yet" : error.message },
      { status: 500 },
    );
  }
  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // `attachments` arrives with migration 20261114030000; until it's applied
  // the thread still loads, just without photos.
  const BASE_COLS = "id, role, content, author_name, tools, created_at, seq";
  const loadMessages = (cols: string) =>
    supabaseServer
      .from("support_messages")
      .select(cols)
      .eq("conversation_id", id)
      .order("seq", { ascending: false })
      .limit(500)
      .returns<Array<Record<string, unknown> & { attachments?: unknown }>>();
  // `kind` arrives with migration 20261114060000, `attachments` with 20261114030000.
  const team = new URL(request.url).searchParams.get("teamView")==="1" && canOpenPath(user.access as UserRole,"/chat");
  const extra = team ? ",author_id,team_files,team_edited_at,team_mentions,reactions:fmg_chat_reactions(actor,emoji)" : "";
  let { data: messages, error: msgErr } = await loadMessages(`${BASE_COLS}, attachments, kind`+extra);
  if (msgErr) ({ data: messages, error: msgErr } = await loadMessages(`${BASE_COLS}, attachments`));
  if (msgErr) ({ data: messages } = await loadMessages(BASE_COLS));
  if(!messages)return NextResponse.json({error:"Could not load the conversation."},{status:503});
  messages.reverse();
  const focused = new URL(request.url).searchParams.get("focus");
  if (team && uuid(focused) && messages && !messages.some(m=>m.id===focused)) {
    const result = await supabaseServer.from("support_messages").select(`${BASE_COLS}, attachments, kind`+extra)
      .eq("conversation_id",id).eq("id",focused).maybeSingle();
    if (result.data && "id" in result.data) messages.push(result.data as Record<string,unknown>);
  }

  // Customer photos sit in a private bucket. Hand the browser signed links
  // that expire, rather than ever making the bucket public.
  type Att = { path: string; name?: string; type?: string; size?: number };
  const paths = (messages ?? []).flatMap((m) =>
    Array.isArray((m as { attachments?: Att[] }).attachments)
      ? ((m as { attachments: Att[] }).attachments.map((a) => a.path).filter(Boolean) as string[])
      : [],
  );
  const signed: Record<string, string> = {};
  if (paths.length) {
    const { data: urls } = await supabaseServer.storage
      .from("support-attachments")
      .createSignedUrls(paths, 60 * 60);
    for (const u of urls ?? []) {
      if (u.path && u.signedUrl) signed[u.path] = u.signedUrl;
    }
  }
  const withPhotos = (messages ?? []).map((m) => {
    const atts = (m as { attachments?: Att[] }).attachments;
    return {
      ...m,
      attachments: Array.isArray(atts)
        ? atts.map((a) => ({ ...a, url: signed[a.path] ?? null }))
        : null,
    };
  });

  // Opening the team discussion must not acknowledge a customer for the assigned agent.
  if (conversation.agent_unread && !team && conversation.assigned_to===user.id) {
    await supabaseServer
      .from("support_conversations")
      .update({ agent_unread: false })
      .eq("assigned_to",user.id).eq("reply_version",conversation.reply_version).eq("id", id);
  }

  // The rest of this shopper's history. Tickets roll over deliberately (a
  // closed thread, a long gap, a thread that got too long), which keeps each
  // one readable — but it also means the ticket in front of you may be the
  // second half of a story. Without this an agent answers a follow-up having
  // never seen the original complaint.
  //
  // Matched three ways, widest first: the same browser session, the same
  // account, or the same checkout email. A signed-in shopper who switched
  // laptops still lines up; an anonymous one at least lines up per browser.
  // These become a PostgREST filter STRING, where a comma or a paren in a
  // value would break out of the expression — so only shapes that can't are
  // interpolated. Ids are uuids; the email is checked against a conservative
  // pattern and simply dropped if it doesn't match, which costs a little
  // matching breadth and no correctness.
  const UUID = /^[0-9a-f-]{36}$/i;
  const SAFE_EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

  const match: string[] = [];
  if (UUID.test(String(conversation.session_key ?? ""))) {
    match.push(`session_key.eq.${conversation.session_key}`);
  }
  if (UUID.test(String(conversation.profile_id ?? ""))) {
    match.push(`profile_id.eq.${conversation.profile_id}`);
  }
  if (SAFE_EMAIL.test(String(conversation.email ?? ""))) {
    match.push(`email.eq.${conversation.email}`);
  }

  // Nothing safe to match on (no uuid session key, no account, no usable
  // email) means no history rather than an unfiltered list of everyone's.
  const related = match.length
    ? (
        await supabaseServer
          .from("support_conversations")
          .select("id, subject, status, message_count, last_message_at, entry_preset")
          .eq("store", conversation.store)
          .neq("id", id)
          .or(match.join(","))
          .order("last_message_at", { ascending: false })
          .limit(10)
      ).data
    : [];

  return NextResponse.json({
    conversation: { ...conversation, agent_unread: team || conversation.assigned_to!==user.id ? conversation.agent_unread : false },
    messages: team ? await withMarks(withPhotos as (typeof withPhotos[number] & {id:string})[],user.id,true) : withPhotos,
    related: related ?? [],
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const body = (await request.json().catch(() => ({}))) as PostBody;
  const action = body.action;
  if(!canOpenPath(user.access as UserRole,"/customer-service"))
    return NextResponse.json({error:"Customer Service access required."},{status:403});
  if(body.teamView && !canOpenPath(user.access as UserRole,"/chat"))
    return NextResponse.json({error:"Chat access required."},{status:403});
  if(body.files!==undefined && (action!=="note" || !body.teamView || !uuid(body.requestId)))
    return NextResponse.json({error:"Internal notes only."},{status:400});
  if(action==="reply" || action==="check_resolved" || action==="claim" || action==="status"){
    if(typeof body.version!=="number" || !Number.isSafeInteger(body.version) || body.version<0)
      return NextResponse.json({error:"Refresh the ticket before continuing."},{status:409});
    const posting=action==="reply" || action==="check_resolved";
    const text=String(body.text??"").trim() || (action==="check_resolved"?"Has everything been resolved for you? Just let me know below.":"");
    if((posting && (!uuid(body.requestId) || !text)) || text.length>(action==="check_resolved"?500:MAX_REPLY) ||
        (action==="status" && !["bot","closed","needs_human"].includes(body.status||"")) ||
        (body.takeFrom!==undefined && (!uuid(body.takeFrom) || action!=="claim")))
      return NextResponse.json({error:"Check the ticket action and message length."},{status:400});
    const name=await agentName(user.id);
    const {data,error}=await supabaseServer.rpc("fmg_ticket_action",{
      p_ticket:id,p_actor:user.id,p_action:action,p_version:body.version,p_request:posting?body.requestId:null,
      p_text:text,p_name:name,p_status:action==="status"?body.status:null,p_take_from:body.takeFrom??null,
    });
    if(error || !data)return NextResponse.json({error:"Couldn’t confirm the update. Refresh before retrying."},{status:503});
    if(!data.ok){
      const reason=data.error==="pending"?"A resolution question is already waiting for the customer.":data.error==="closed"?"This ticket was closed.":data.error==="assigned"?
        "Another teammate owns this ticket. Take it over before replying.":"This ticket changed. Review the latest messages before continuing.";
      return NextResponse.json({error:reason},{status:data.error==="missing"?404:409});
    }
    return NextResponse.json({...data,authorName:name,buttons:action==="check_resolved"});
  }
  if((action!=="typing" && action!=="note") || (action==="note" && !uuid(body.requestId)))
    return NextResponse.json({error:"Refresh this ticket before continuing."},{status:400});
  const { data: conversation } = await supabaseServer
    .from("support_conversations")
    .select("id, status")
    .eq("id", id)
    .maybeSingle();
  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (body.teamView && conversation.status === "closed") {
    return NextResponse.json({ error: "This ticket was already closed." }, { status: 409 });
  }

  if (action === "typing") {
    // "Rep is typing": the storefront shows its typing dots while this is a
    // few seconds fresh. Best-effort: before migration 20261116010000 the
    // column doesn't exist, and that's a no-op, not an error for the rep.
    await supabaseServer
      .from("support_conversations")
      .update({ agent_typing_at: body.typing === false ? null : new Date().toISOString() })
      .eq("id", id);
    return NextResponse.json({ ok: true });
  }

  const files = await verifiedFiles(body.files,{ticket:id},user.id,body.requestId);
  if (!files) return NextResponse.json({error:"Invalid note attachments."},{status:400});
  const text = String(body.text ?? "").trim().slice(0, MAX_REPLY) || (files.length ? fileLabel(files.length) : "");
  if (!text) {
    return NextResponse.json({ error: "Nothing to send" }, { status: 400 });
  }

  const name = await agentName(user.id);
  const { error: insertErr } = await supabaseServer.from("support_messages").insert({
    id:body.requestId,team_files:files,
    conversation_id: id,
    role: "note",
    content: text,
    author_id: user.id,
    author_name: name,
  });
  if (insertErr?.code==="23505" && action==="note" && body.requestId) {
    const prior=await supabaseServer.from("support_messages").select("id").eq("id",body.requestId)
      .eq("role","note").eq("author_id",user.id).eq("conversation_id",id).eq("content",text).maybeSingle();
    if (prior.data) return NextResponse.json({ok:true});
  }
  if (insertErr) {
    return NextResponse.json({ error: insertErr.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
