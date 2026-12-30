import { randomUUID } from "node:crypto";
import { draftBrief } from "@/lib/images/sageBrief";
import { collectResult, imageTitle, previews, privatePreview, type ResultJob } from "@/lib/images/aiLibrary";
import { requireCatalogEditor } from "@/lib/email/server-auth";
import { supabaseServer as db } from "@/lib/supabaseServer";
import { canGenerate, managesTeam, type Connection, type StudioState } from "@/lib/images/higgsfield";
import { check, cleanPhoto, openBox, parseBrief, provider, renderBody, requestedCount, seal, StudioError, vaultReady } from "@/lib/images/higgsfieldProvider";

export const runtime = "nodejs";
export const maxDuration = 300;
const KEYS = "higgsfield_connections";
const JOBS = "higgsfield_jobs";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const privateHeaders = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { headers: privateHeaders, status });
const day = () => new Date().toISOString().slice(0, 10);
const keyContext = (slot: string, tag: string) => "key/" + slot + "/" + tag;
type Key = { slot: string; tag: string; daily_limit: number };
type Job = ResultJob & { created_at: string; batch_id: string | null };
const jobColumns = "id,actor,slot,tag,stage,created_at,content,ai_title,ai_saved_at,moved_at,library_path,batch_id,ai_deleted_at,ai_purged_at";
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
    db.from(JOBS).select("id,stage,slot,batch_id").eq("actor", actor).in("stage", ["prepare", "submit", "poll", "ready"]).limit(1).maybeSingle(),
  ]);
  if (pending.error) throw pending.error;
  const j = pending.data;
  const batch = j?.batch_id ? progressOf(await loadBatch(actor, j.batch_id)) : null;
  return { personal, team, manageTeam, ready: vaultReady(), job: j ? {
    id: j.batch_id ?? j.id, stage: batch?.stage ?? j.stage, scope: j.slot === "team" ? "team" : "personal",
    ...(batch && { batch: batch.batch }),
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
  const count = requestedCount(input);
  const brief = { ...parseBrief(input), title: imageTitle(input.title) };
  const all = await keys(actor);
  const active = all.find(k => k.slot === actor) ?? all.find(k => k.slot === "team");
  check(active && active.tag === input.tag, changed, 409);
  const { data, error } = await db.rpc("reserve_higgsfield_batch", {
    p_actor: actor, p_slot: active.slot, p_tag: active.tag, p_id: id,
    p_count: count, p_title: brief.title,
    p_content: seal(JSON.stringify(brief), context(actor, id, "prepare")),
  });
  if (error) throw error;
  check(data !== "limit", "Not enough daily slots for this request. Choose fewer images or wait until midnight UTC.", 429);
  check(data !== "busy", "Finish the image already in progress first.", 409);
  check(data === "reserved", changed, 409);
}

// Bound the number of full-size photo decodes in memory, preserve selection order,
// and reuse the same uploaded references across all variations.
async function prepare(content: string, service: ReturnType<typeof provider>) {
  const parsed = JSON.parse(content);
  const brief = parseBrief(parsed);
  const urls: string[] = [];
  for (let i = 0; i < brief.photos.length; i += 2) {
    urls.push(...await Promise.all(brief.photos.slice(i, i + 2).map(async path => service.upload(await reference(path)))));
  }
  return { body: renderBody(brief.prompt, brief.ratio, urls), title: imageTitle(parsed.title) };
}

async function loadBatch(actor: string, id: string) {
  const { data, error } = await db.from(JOBS).select(jobColumns).eq("actor", actor).eq("batch_id", id).order("batch_position");
  if (error) throw error;
  const rows = data as Job[];
  check(rows.length >= 2 && rows.length <= 10 && rows[0].id === id && rows.every(r =>
    r.actor === actor && (r.slot === "team" || r.slot === actor) && r.slot === rows[0].slot && r.tag === rows[0].tag), changed, 409);
  return rows;
}

function progressOf(rows: Job[]) {
  const preparing = rows.some(r => r.stage === "prepare");
  const remaining = rows.filter(r => r.stage === "prepare" || r.stage === "submit").length;
  const pending = rows.some(r => r.stage === "poll" || r.stage === "ready");
  const saved = rows.filter(r => r.ai_saved_at).length;
  const failed = rows.filter(r => r.stage === "failed" || (r.stage === "closed" && !r.ai_saved_at)).length;
  return {
    stage: preparing ? "prepare" : remaining ? "submit" : pending ? "poll" : "finished",
    batch: { total: rows.length, remaining, saved, failed },
  };
}

async function advanceBatch(actor: string, id: string) {
  let rows = await loadBatch(actor, id);
  const { stage } = progressOf(rows);
  const first = rows[0];
  if (stage === "prepare" || stage === "submit") {
    check(Date.now() - Date.parse(first.created_at) < 30 * 60_000,
      "Submission window expired. Check AI Images and Higgsfield history before starting again.", 409);
    const { data, error } = await db.from(KEYS).select("key_box").eq("slot", first.slot).eq("tag", first.tag).maybeSingle();
    if (error) throw error;
    check(data, changed, 409);
    const service = provider(openBox(data.key_box, keyContext(first.slot, first.tag)));
    if (stage === "prepare") {
      check(first.content && rows.every(r => r.stage === "prepare"), changed, 409);
      const { body } = await prepare(openBox(first.content, context(actor, id, "prepare")), service);
      // One conditional statement commits the immutable common request body.
      // Only subsequent calls read the winning body and send paid requests.
      const updated = await db.from(JOBS).update({
        stage: "submit", content: seal(body, context(actor, id, "batch-submit")),
      }).eq("actor", actor).eq("batch_id", id).eq("stage", "prepare");
      if (updated.error) throw updated.error;
    } else {
      // A retry only sends unconfirmed positions, each with its original UUID.
      const attempts = await Promise.allSettled(rows.filter(r => r.stage === "submit").slice(0, 3).map(async r => {
        check(r.content, changed, 409);
        const status = await service.submit(openBox(r.content, context(actor, id, "batch-submit")), r.id);
        const saved = await db.from(JOBS).update({
          stage: "poll", content: seal(status, context(actor, r.id, "poll")),
        }).eq("actor", actor).eq("id", r.id).eq("stage", "submit");
        if (saved.error) throw saved.error;
      }));
      const failure = attempts.find(r => r.status === "rejected");
      if (failure?.status === "rejected") throw failure.reason;
    }
  } else if (stage === "poll") {
    const pending = rows.filter(r => r.stage === "poll" || r.stage === "ready");
    let problem: unknown;
    for (let i = 0; i < pending.length; i += 3) {
      for (const r of await Promise.allSettled(pending.slice(i, i + 3).map(collectResult))) {
        if (r.status === "rejected") problem = r.reason;
      }
    }
    if (problem) throw problem;
  }
  rows = await loadBatch(actor, id);
  const info = progressOf(rows);
  return json(info.stage === "finished"
    ? { ...info, images: await previews(rows.filter(r => r.ai_saved_at && !r.moved_at && !r.ai_deleted_at && !r.ai_purged_at)) }
    : info);
}

async function advance(actor: string, id: string) {
  const result = await db.from(JOBS).select(jobColumns)
    .eq("actor", actor).eq("id", id).is("batch_id", null).maybeSingle();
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
    const { body, title } = await prepare(content, service);
    // Persist the exact body before any billable call. Only one prepare wins.
    return step("submit", body, title);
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
    if (action === "draft") return json(await draftBrief(input, reference));
    if (action === "connect" || action === "disconnect" || action === "limit") {
      await configure(actor, manage, input);
    } else {
      check(typeof id === "string" && uuid.test(id), "Invalid request ID.");
      if (action === "advance") return await advance(actor, id);
      if (action === "advanceBatch") return await advanceBatch(actor, id);
      if (action === "start") await reserve(actor, id, input);
      else if (action === "dismiss") {
        const close = db.from(JOBS).update({ stage: "closed", content: null })
          .eq("actor", actor).in("stage", ["prepare", "submit", "poll", "ready"]);
        const { error } = await (input.batch === true ? close.eq("batch_id", id) : close.eq("id", id).is("batch_id", null));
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
