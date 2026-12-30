import { randomUUID } from "node:crypto";
import { collectResult, imageTitle, privatePreview, type ResultJob } from "@/lib/images/aiLibrary";
import { requireCatalogEditor } from "@/lib/email/server-auth";
import { supabaseServer as db } from "@/lib/supabaseServer";
import { canGenerate, managesTeam, type Connection, type StudioState } from "@/lib/images/higgsfield";
import { check, cleanPhoto, openBox, parseBrief, provider, renderBody, seal, StudioError, vaultReady } from "@/lib/images/higgsfieldProvider";

export const runtime = "nodejs";
export const maxDuration = 120;
const KEYS = "higgsfield_connections";
const JOBS = "higgsfield_jobs";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const privateHeaders = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { headers: privateHeaders, status });
const day = () => new Date().toISOString().slice(0, 10);
const keyContext = (slot: string, tag: string) => "key/" + slot + "/" + tag;
type Key = { slot: string; tag: string; daily_limit: number };
type Job = ResultJob & { created_at: string };
const changed = "The connection or request changed. Refresh Higgsfield to see its current state.";

async function keys(actor: string) {
  const { data, error } = await db.from(KEYS).select("slot,tag,daily_limit").in("slot", ["team", actor]);
  if (error) throw error;
  return data as Key[];
}

async function overview(actor: string, manageTeam: boolean): Promise<StudioState> {
  async function usage(k?: Key): Promise<Connection | null> {
    if (!k) return null;
    const { count, error } = await db.from(JOBS).select("id", { head: true, count: "exact" }).eq("slot", k.slot).eq("usage_day", day());
    if (error) throw error;
    return { tag: k.tag, scope: k.slot === "team" ? "team" : "personal", limit: k.daily_limit, used: count ?? 0 };
  }
  const rows = await keys(actor);
  const [personal, team, pending] = await Promise.all([
    usage(rows.find(k => k.slot === actor)),
    usage(rows.find(k => k.slot === "team")),
    db.from(JOBS).select("id,stage,slot").eq("actor", actor).in("stage", ["prepare", "submit", "poll", "ready"]).maybeSingle(),
  ]);
  if (pending.error) throw pending.error;
  const j = pending.data;
  return { personal, team, manageTeam, ready: vaultReady(), job: j ? {
    id: j.id, stage: j.stage, scope: j.slot === "team" ? "team" : "personal",
  } : null };
}

async function configure(actor: string, manage: boolean, input: Record<string, unknown>) {
  const { scope, action, limit, tag } = input;
  check(scope === "team" || scope === "personal", "Choose a connection.");
  check(scope !== "team" || manage, "Only an owner or admin can manage the FMG connection.", 403);
  const slot = scope === "team" ? "team" : actor;
  const original = (await keys(actor)).find(k => k.slot === slot);
  check((original?.tag ?? null) === tag && (original || action === "connect"), changed, 409);
  const stamp = { updated_by: actor, updated_at: new Date().toISOString() };
  if (action === "disconnect") {
    const result = await db.from(KEYS).delete().eq("slot", slot).eq("tag", tag).select("slot").maybeSingle();
    check(!result.error && result.data, changed, 409);
    return;
  }
  check(typeof limit === "number" && Number.isInteger(limit) && limit > 0 && limit <= 10000, "Choose a daily limit from 1 to 10,000.");
  if (action === "limit") {
    const result = await db.from(KEYS).update({ ...stamp, daily_limit: limit }).eq("slot", slot).eq("tag", tag).select("slot").maybeSingle();
    check(!result.error && result.data, changed, 409);
    return;
  }
  const { keyId, secret } = input;
  check([keyId, secret].every(v => typeof v === "string" && /^[\x21-\x39\x3b-\x7e]{6,512}$/.test(v)), "Enter both parts of your Higgsfield API key.");
  const value = keyId + ":" + secret;
  const next = randomUUID();
  const key_box = seal(value, keyContext(slot, next));
  await provider(value).verify();
  const fields = { ...stamp, tag: next, key_box, daily_limit: limit };
  const query = original ? db.from(KEYS).update(fields).eq("slot", slot).eq("tag", original.tag)
    : db.from(KEYS).insert({ slot, ...fields });
  const result = await query.select("slot").maybeSingle();
  check(!result.error && result.data, changed, 409);
}

// Only bucket-relative paths from the FMG library are eligible. Never accept a
// remote URL, a browser-provided file, a provider model, or a provider status ID.
async function reference(path: string) {
  const product = path.startsWith("media-kit:");
  const name = product ? path.slice("media-kit:".length) : path;
  const bucket = db.storage.from(product ? "media-kit" : "email-assets");
  const { data, error } = await bucket.download(name);
  check(!error && data, "One of the original photos is no longer available. Choose a different photo.", 409);
  check(data.size <= 14000000, "Choose a photo smaller than 14 MB.");
  return cleanPhoto(Buffer.from(await data.arrayBuffer()));
}

function context(actor: string, id: string, stage: string) {
  return "job/" + actor + "/" + id + "/" + stage;
}
async function reserve(actor: string, id: string, input: Record<string, unknown>) {
  const brief = { ...parseBrief(input), title: imageTitle(input.title) };
  const all = await keys(actor);
  const active = all.find(k => k.slot === actor) ?? all.find(k => k.slot === "team");
  check(active && active.tag === input.tag, changed, 409);
  const { data, error } = await db.rpc("reserve_higgsfield_image", {
    p_actor: actor, p_slot: active.slot, p_tag: active.tag, p_id: id,
    p_content: seal(JSON.stringify(brief), context(actor, id, "prepare")),
  });
  if (error) throw error;
  check(data !== "limit", "Daily limit reached. Your allowance resets at midnight UTC.", 429);
  check(data !== "busy", "Finish the image already in progress first.", 409);
  check(data === "reserved" || data === "existing", changed, 409);
}

async function advance(actor: string, id: string) {
  const result = await db.from(JOBS).select("id,actor,slot,tag,stage,created_at,content,ai_title,ai_saved_at,moved_at,library_path")
    .eq("actor", actor).eq("id", id).maybeSingle();
  if (result.error) throw result.error;
  const job = result.data as Job | null;
  check(job && (job.slot === "team" || job.slot === actor), changed, 409);
  const { tag, slot, stage } = job;
  if (job.ai_saved_at || stage === "poll" || stage === "ready") {
    const outcome = await collectResult(job);
    if (outcome === "archived") return json({ stage: outcome, image: await privatePreview(actor, id) });
    return json({ stage: outcome });
  }
  check((stage === "prepare" || stage === "submit") && job.content, "This request is closed.", 409);
  const content = openBox(job.content, context(actor, id, stage));
  async function step(next: "submit" | "poll", value: string, title?: string | null) {
    const encrypted = seal(value, context(actor, id, next));
    const saved = await db.from(JOBS).update({ stage: next, content: encrypted, ...(title ? { ai_title: title } : {}) })
      .eq("actor", actor).eq("id", id).eq("stage", stage).select("id").maybeSingle();
    check(!saved.error && saved.data, changed, 409);
    return json({ stage: next });
  }
  if (stage === "prepare" || stage === "submit") {
    check(Date.now() - Date.parse(job.created_at) < 30 * 60_000,
      "Submission window expired. Check your Higgsfield history before starting a new image.", 409);
  }
  const connection = await db.from(KEYS).select("key_box").eq("slot", slot).eq("tag", tag).maybeSingle();
  check(!connection.error && connection.data, "Connection removed or replaced. Close this request and check Higgsfield history.", 409);
  const service = provider(openBox(connection.data.key_box, keyContext(slot, tag)));
  if (stage === "prepare") {
    const parsed = JSON.parse(content);
    const brief = parseBrief(parsed);
    const photos = await Promise.all(brief.photos.map(reference));
    const urls = await Promise.all(photos.map(service.upload));
    // Persist the exact body before any billable call. Only one prepare wins.
    return step("submit", renderBody(brief.prompt, brief.ratio, urls), imageTitle(parsed.title));
  }
  // Retry with identical bytes and ID even if the original response was lost.
  const statusPath = await service.submit(content, id);
  return step("poll", statusPath);
}

async function handle(request: Request) {
  try {
    const { profile, denied } = await requireCatalogEditor(request);
    if (denied) return denied;
    check(canGenerate(profile.access), "Higgsfield requires marketing or administrator access.", 403);
    const actor = profile.id;
    const manage = managesTeam(profile.access);
    if (request.method === "GET") return json(await overview(actor, manage));
    check(request.headers.get("content-type")?.split(";")[0] === "application/json", "Send a JSON request.");
    const raw = await request.text();
    check(raw.length <= 16000, "Request too large.", 413);
    let input: Record<string, unknown>;
    try { input = JSON.parse(raw); } catch { throw new StudioError("Invalid request."); }
    check(input && typeof input === "object", "Invalid request.");
    const { action, id } = input;
    if (action === "connect" || action === "disconnect" || action === "limit") {
      await configure(actor, manage, input);
    } else {
      check(typeof id === "string" && uuid.test(id), "Invalid request ID.");
      if (action === "advance") return await advance(actor, id);
      if (action === "start") await reserve(actor, id, input);
      else if (action === "dismiss") {
        const { error } = await db.from(JOBS).update({ stage: "closed", content: null })
          .eq("id", id).eq("actor", actor).in("stage", ["prepare", "submit", "poll", "ready"]);
        if (error) throw error;
      } else throw new StudioError("Unknown action.");
    }
    return json(await overview(actor, manage));
  } catch (e) {
    if (e instanceof StudioError) return json({ error: e.message }, e.status);
    return json({ error: "FMG could not finish this step. Reopen Higgsfield to check the saved request." }, 503);
  }
}
export const GET = handle;
export const POST = handle;
