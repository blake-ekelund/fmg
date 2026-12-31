import { randomUUID } from "node:crypto";
import { supabaseServer as db } from "@/lib/supabaseServer";
import { BRAND_NAMES, productName } from "@/lib/productImageNames";
import { AI_PAGE_SIZE, type AIGallery, type AIPhoto, type AIProduct } from "./higgsfield";
import { check, openBox, provider } from "./higgsfieldProvider";
import { LIBRARY_BUCKET, PRODUCT_BUCKET, storeImage, productInfo, productNaming, type ProductInfo } from "./registry";

const JOBS = "higgsfield_jobs";
const PRIVATE = "higgsfield-images";
const columns = "id,actor,slot,tag,stage,content,ai_saved_at,ai_title,moved_at,library_path";
const photoColumns = "id,actor,slot,ai_saved_at,ai_title,moved_at,library_path,ai_deleted_at,ai_purged_at,ai_product_part";
const objectPath = (id: string) => id + ".jpg";
const previewTTL = 600;
type Row = {
  id: string; actor: string; slot: string; ai_title: string | null;
  ai_saved_at: string | null; moved_at: string | null; library_path: string | null;
  ai_deleted_at?: string | null; ai_purged_at?: string | null; ai_product_part?: string | null;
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

export async function gallery(actor: string, page: number, search: string, trash = false): Promise<AIGallery> {
  const first = page * AI_PAGE_SIZE;
  // The only interpolated identity is supplied by requireCatalogEditor.
  let q = db.from(JOBS).select(photoColumns, { count: "exact" })
    .not("ai_saved_at", "is", null).is("moved_at", null).is("ai_purged_at", null).or("slot.eq.team,slot.eq." + actor);
  q = trash ? q.not("ai_deleted_at", "is", null) : q.is("ai_deleted_at", null);
  if (search) q = q.ilike("ai_title", "%" + search.replace(/[\\%_]/g, "\\$&") + "%");
  const { data, error, count } = await q.order(trash ? "ai_deleted_at" : "ai_saved_at", { ascending: false }).order("id")
    .range(first, first + AI_PAGE_SIZE - 1);
  if (error) throw error;
  const rows = (data as Row[]).filter(r => canSee(r, actor));
  return { images: await previews(rows), count: count ?? 0, hasMore: (count ?? 0) > first + AI_PAGE_SIZE };
}

async function photo(actor: string, id: string): Promise<Row> {
  const { data, error } = await db.from(JOBS).select(photoColumns).eq("id", id).maybeSingle();
  if (error) throw error;
  check(data && data.ai_saved_at && !data.ai_purged_at && canSee(data, actor), "This image is unavailable.", 404);
  return data as Row;
}

export async function privatePreview(actor: string, id: string) {
  const row = await photo(actor, id);
  check(!row.ai_deleted_at, "This photo is in Trash.", 409);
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
    const current = await db.from(JOBS).select("ai_saved_at,moved_at,stage,ai_purged_at").eq("id", id).single();
    if (current.error) throw current.error;
    // A discarded request or a move may have won the race against this poll.
    if (current.data.moved_at || current.data.ai_purged_at || (!current.data.ai_saved_at && current.data.stage === "closed")) {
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

async function liveParts(parts: string[]) {
  if (!parts.length) return new Set<string>();
  const { data, error } = await db.from("storefront_products").select("part").in("part", parts);
  if (error) throw error;
  return new Set((data as { part: string }[]).map(p => p.part));
}

export async function productOptions(term: string): Promise<AIProduct[]> {
  const words = term.slice(0, 90).replace(/[^\p{L}\p{N} -]/gu, " ").trim().split(/\s+/).slice(0, 6);
  if (words.join("").length < 2) return [];
  let q = db.from("inventory_products").select("part,brand,display_name,fragrance");
  for (const w of words) q = q.or(["part","display_name","fragrance","brand"].map(k => k + ".ilike.*" + w + "*").join(","));
  const { data, error } = await q.order("part").limit(30);
  if (error) throw error;
  const products = data as ProductInfo[];
  const live = await liveParts(products.map(p => p.part));
  return products.map(p => ({
    part: p.part, brand: p.brand ? (BRAND_NAMES[p.brand] || p.brand) : "",
    label: productName(p.display_name, p.fragrance, p.part), live: live.has(p.part),
  }));
}

async function purgeCopy(id: string) {
  const result = await db.storage.from(PRIVATE).remove([objectPath(id)]);
  if (result.error) return false;
  const { error } = await db.from(JOBS).update({ ai_purge_pending: false }).eq("id", id).not("ai_purged_at","is",null);
  return !error;
}
const unlocked = () => "ai_move_token.is.null,ai_move_started_at.lt." + new Date(Date.now() - 180000).toISOString();
const changed = "This photo changed or is being moved. Refresh AI Images and try again.";
export async function changeTrash(actor: string, id: string, action: "trash" | "restore" | "purge") {
  const row = await photo(actor, id);
  check(!row.moved_at && Boolean(row.ai_deleted_at) === (action !== "trash"), changed, 409);
  const now = new Date().toISOString();
  const fields = action === "purge" ? { ai_purged_at: now, ai_purged_by: actor, ai_purge_pending: true }
    : { ai_deleted_at: action === "trash" ? now : null, ai_deleted_by: action === "trash" ? actor : null };
  let q = db.from(JOBS).update({ ...fields, ai_move_token: null, ai_move_started_at: null }).eq("id", id)
    .is("moved_at", null).is("ai_purged_at", null).or(unlocked());
  q = row.ai_deleted_at ? q.eq("ai_deleted_at", row.ai_deleted_at) : q.is("ai_deleted_at", null);
  const { data, error } = await q.select("id").maybeSingle();
  if (error) throw error;
  check(data, changed, 409);
  const pending = action === "purge" && !await purgeCopy(id).catch(() => false);
  return { action, pending };
}

// Claim the image before any publicly accessible upload. Two tabs cannot
// simultaneously trash it or move it to different destinations.
export async function moveToLibrary(actor: string, id: string, part?: string, liveConfirmed = false) {
  const row = await photo(actor, id);
  check(!row.ai_deleted_at, "Restore the image from Trash first.", 409);
  if (row.moved_at) {
    check((row.ai_product_part ?? null) === (part ?? null), "Already moved to a different destination.", 409);
    return { alreadyMoved: true, deduped: true, libraryPath: part ? undefined : row.library_path };
  }
  let product: ProductInfo | null = null;
  if (part !== undefined) {
    product = await productInfo(part);
    check(product && product.part === part && !/[\\/:?#\x00-\x1f]/.test(part) && !/^\.{1,2}$/.test(part), "Choose an existing product.", 404);
    check(liveConfirmed || !(await liveParts([part])).has(part), "This product is live. Review the storefront warning first.", 409);
  }
  const token = randomUUID();
  const claim = await db.from(JOBS).update({ ai_move_token: token, ai_move_started_at: new Date().toISOString() })
    .eq("id", id).is("moved_at", null).is("ai_deleted_at",null).is("ai_purged_at", null)
    .or(unlocked()).select("id").maybeSingle();
  if (claim.error) throw claim.error;
  check(claim.data, changed, 409);
  try {
    return await transfer(actor, row, token, product, liveConfirmed);
  } catch (error) {
    await db.from(JOBS).update({ ai_move_token: null, ai_move_started_at: null }).eq("id", id).eq("ai_move_token", token);
    throw error;
  }
}

async function transfer(actor: string, row: Row, token: string, product: ProductInfo | null, liveConfirmed: boolean) {
  const id = row.id;
  const source = await db.storage.from(PRIVATE).download(objectPath(id));
  check(!source.error && source.data, "Could not read the private original. Try again.", 503);
  const stored = await storeImage({
    bytes: Buffer.from(await source.data.arrayBuffer()), contentType: "image/jpeg",
    bucket: product ? PRODUCT_BUCKET : LIBRARY_BUCKET,
    dir: product ? "inventory_products/" + product.part + "/lifestyle" : "higgsfield",
    baseName: product ? productNaming(product, "lifestyle").baseName : "higgsfield-" + id,
    extraMeta: { title: titleOf(row), uploaded_by: actor, updated_by: actor, share_scope: "internal" },
  });
  // storeImage reuses existing files without replacing their metadata.
  // Confirm both halves of the destination before releasing the private copy.
  const [file, meta] = await Promise.all([
    db.storage.from(product ? PRODUCT_BUCKET : LIBRARY_BUCKET).exists(stored.path),
    db.from("email_asset_meta").select("path").eq("path", product ? "media-kit:" + stored.path : stored.path).eq("sha256", stored.sha).maybeSingle(),
  ]);
  check(!file.error && file.data && !meta.error && meta.data, "Could not verify the move. Your AI image was kept. Retry the move.", 503);
  if (product) {
    const { data, error } = await db.rpc("finish_higgsfield_product_move", {
      p_job: id, p_actor: actor, p_token: token, p_part: product.part, p_path: stored.path, p_hash: stored.sha,
      p_live_confirmed: liveConfirmed,
    });
    if (error) throw error;
    check(data === "moved", "The product changed. Refresh and confirm the destination again.", 409);
  } else {
    const moved = await db.from(JOBS).update({
      moved_at: new Date().toISOString(), moved_by: actor, library_path: stored.path,
      ai_move_token: null, ai_move_started_at: null,
    }).eq("id", id).eq("ai_move_token", token).is("moved_at", null).select("id").maybeSingle();
    if (moved.error) throw moved.error;
    check(moved.data, changed, 409);
  }
  await removeMovedCopy(id).catch(() => undefined);
  return { alreadyMoved: false, deduped: stored.deduped, libraryPath: product ? undefined : stored.path };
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
  const purged = await db.from(JOBS).select("id").eq("ai_purge_pending",true).not("ai_purged_at","is",null).limit(10);
  if (purged.error) throw purged.error;
  await Promise.all(purged.data.map(row => purgeCopy(row.id)));
  return summary;
}
