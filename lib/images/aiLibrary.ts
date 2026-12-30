import { supabaseServer as db } from "@/lib/supabaseServer";
import { AI_PAGE_SIZE, type AIGallery, type AIPhoto } from "./higgsfield";
import { check, openBox, provider } from "./higgsfieldProvider";
import { LIBRARY_BUCKET, storeImage } from "./registry";

const JOBS = "higgsfield_jobs";
const PRIVATE = "higgsfield-images";
const columns = "id,actor,slot,tag,stage,content,ai_saved_at,ai_title,moved_at,library_path";
const photoColumns = "id,actor,slot,ai_saved_at,ai_title,moved_at,library_path";
const objectPath = (id: string) => id + ".jpg";
const previewTTL = 600;
type Row = {
  id: string; actor: string; slot: string; ai_title: string | null;
  ai_saved_at: string | null; moved_at: string | null; library_path: string | null;
};
export type ResultJob = Row & { tag: string; stage: string; content: string | null };

function canSee(row: Row, actor: string) {
  return row.slot === "team" || (row.slot === actor && row.actor === actor);
}
export function imageTitle(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 130) || null : null;
}
const titleOf = (r: Row) => r.ai_title || "Higgsfield photo " + r.id.slice(0, 8);

export async function previews(rows: Row[]): Promise<AIPhoto[]> {
  if (!rows.length) return [];
  const { data, error } = await db.storage.from(PRIVATE).createSignedUrls(rows.map(r => objectPath(r.id)), previewTTL);
  if (error) throw error;
  const urls = new Map(data?.map(item => [item.path, item.signedUrl]));
  return rows.map(row => ({
    id: row.id, title: titleOf(row), scope: row.slot === "team" ? "team" : "personal",
    savedAt: row.ai_saved_at!, preview: urls.get(objectPath(row.id)) ?? null,
  }));
}

export async function gallery(actor: string, page: number, search: string): Promise<AIGallery> {
  const first = page * AI_PAGE_SIZE;
  // The only interpolated identity is supplied by requireCatalogEditor.
  let q = db.from(JOBS).select(photoColumns, { count: "exact" })
    .not("ai_saved_at", "is", null).is("moved_at", null).or("slot.eq.team,slot.eq." + actor);
  if (search) q = q.ilike("ai_title", "%" + search.replace(/[\\%_]/g, "\\$&") + "%");
  const { data, error, count } = await q.order("ai_saved_at", { ascending: false }).order("id")
    .range(first, first + AI_PAGE_SIZE - 1);
  if (error) throw error;
  const rows = (data as Row[]).filter(r => canSee(r, actor));
  return { images: await previews(rows), count: count ?? 0, hasMore: (count ?? 0) > first + AI_PAGE_SIZE };
}

async function photo(actor: string, id: string): Promise<Row> {
  const { data, error } = await db.from(JOBS).select(photoColumns).eq("id", id).maybeSingle();
  if (error) throw error;
  check(data && data.ai_saved_at && canSee(data, actor), "This image is unavailable.", 404);
  return data as Row;
}

export async function privatePreview(actor: string, id: string) {
  const row = await photo(actor, id);
  check(!row.moved_at, "This photo has already moved to the Image Library.", 409);
  return (await previews([row]))[0];
}

// Only the result of an already submitted generation can be collected here.
// A cron run can never reserve a slot, upload references, or submit a prompt.
export async function collectResult(job: ResultJob) {
  const { id, actor, slot, tag, stage, content } = job;
  if (job.ai_saved_at) return "archived";
  check((slot === "team" || slot === actor) && (stage === "poll" || stage === "ready") && content,
    "This request has already changed.", 409);
  const { data, error } = await db.from("higgsfield_connections").select("key_box").eq("slot", slot).eq("tag", tag).maybeSingle();
  if (error) throw error;
  check(data, "The connection changed. Check Higgsfield history before starting again.", 409);
  const client = provider(openBox(data.key_box, "key/" + slot + "/" + tag));
  const status = openBox(content, "job/" + actor + "/" + id + "/" + stage);
  const output = await client.poll(status);
  if (output === "pending") return "poll";
  if (output === "failed") {
    const failed = await db.from(JOBS).update({ stage: "failed", content: null }).eq("id", id).eq("stage", stage);
    if (failed.error) throw failed.error;
    return "failed";
  }

  // A simultaneous browser and cron poll use the same immutable object.
  // Keep the status handle until both storage and the library record succeed.
  const bucket = db.storage.from(PRIVATE);
  const path = objectPath(id);
  const uploaded = await bucket.upload(path, output, { upsert: false, contentType: "image/jpeg", cacheControl: "0" });
  if (uploaded.error) {
    const exists = await bucket.exists(path);
    check(!exists.error && exists.data, "FMG could not save this result yet. Resume the same request.", 503);
  }
  const saved = await db.from(JOBS).update({
    stage: "closed", content: null, ai_title: titleOf(job), ai_saved_at: new Date().toISOString(),
  }).eq("id", id).eq("actor", actor).eq("stage", stage).select("id").maybeSingle();
  if (saved.error) throw saved.error;
  if (!saved.data) {
    const current = await db.from(JOBS).select("ai_saved_at,moved_at,stage").eq("id", id).single();
    if (current.error) throw current.error;
    // A discarded request or a move may have won the race against this poll.
    if (current.data.moved_at || (!current.data.ai_saved_at && current.data.stage === "closed")) {
      await bucket.remove([path]);
    }
    check(current.data.ai_saved_at, "This request was closed.", 409);
  }
  return "archived";
}

async function removeMovedCopy(id: string) {
  const removal = await db.storage.from(PRIVATE).remove([objectPath(id)]);
  if (removal.error) return;
  await db.from(JOBS).update({ private_removed_at: new Date().toISOString() }).eq("id", id).not("moved_at","is",null);
}

// Only a confirmed staff action calls this. The regular library is publicly
// addressable by link. Nothing writes there during generation or preview.
export async function moveToLibrary(actor: string, id: string) {
  const row = await photo(actor, id);
  if (row.moved_at) return { alreadyMoved: true, deduped: true };
  const source = await db.storage.from(PRIVATE).download(objectPath(id));
  check(!source.error && source.data, "Could not read the private original. Try again.", 503);
  const stored = await storeImage({
    bytes: Buffer.from(await source.data.arrayBuffer()), contentType: "image/jpeg",
    bucket: LIBRARY_BUCKET, dir: "higgsfield", baseName: "higgsfield-" + id,
    extraMeta: { title: titleOf(row), uploaded_by: actor, updated_by: actor, share_scope: "internal" },
  });
  // storeImage reuses existing files without replacing their metadata.
  // Confirm both halves of the destination before releasing the private copy.
  const [file, meta] = await Promise.all([
    db.storage.from(LIBRARY_BUCKET).exists(stored.path),
    db.from("email_asset_meta").select("path").eq("path", stored.path).eq("sha256", stored.sha).maybeSingle(),
  ]);
  check(!file.error && file.data && !meta.error && meta.data, "Could not verify the move. Your AI image was kept. Retry the move.", 503);
  const moved = await db.from(JOBS).update({
    moved_at: new Date().toISOString(), moved_by: actor, library_path: stored.path,
  }).eq("id", id).is("moved_at", null).select("id").maybeSingle();
  if (moved.error) throw moved.error;
  if (moved.data) await removeMovedCopy(id).catch(() => undefined);
  return { alreadyMoved: !moved.data, deduped: stored.deduped };
}

export async function collectPending() {
  const pending = await db.from(JOBS).select(columns).in("stage", ["poll", "ready"])
    .gt("created_at", new Date(Date.now() - 48 * 3600000).toISOString())
    .lt("created_at", new Date(Date.now() - 60000).toISOString())
    .order("created_at", { ascending: false }).limit(20);
  if (pending.error) throw pending.error;
  const rows = pending.data as ResultJob[];
  const summary = { checked: rows.length, archived: 0, failed: 0, deferred: 0 };
  for (let i = 0; i < rows.length; i += 4) {
    await Promise.all(rows.slice(i, i + 4).map(async job => {
      try {
        const state = await collectResult(job);
        if (state === "archived" || state === "failed") summary[state]++;
        else summary.deferred++;
      } catch { summary.deferred++; }
    }));
  }
  const cleanup = await db.from(JOBS).select("id").not("moved_at","is",null).is("private_removed_at",null).limit(10);
  if (cleanup.error) throw cleanup.error;
  await Promise.all(cleanup.data.map(row => removeMovedCopy(row.id)));
  return summary;
}
