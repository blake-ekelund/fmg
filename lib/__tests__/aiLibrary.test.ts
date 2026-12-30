import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { gallery, collectPending, collectResult, moveToLibrary, type ResultJob } from "../images/aiLibrary";
import { POST, GET } from "../../app/api/images/ai-library/route";
import { GET as collectCron } from "../../app/api/cron/higgsfield-results/route";

const { auth, db, upload, exists, download, remove, sign, store, poll, submit } = vi.hoisted(() => ({
  auth: vi.fn(), db: { from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } },
  upload: vi.fn(), exists: vi.fn(), download: vi.fn(), remove: vi.fn(), sign: vi.fn(),
  store: vi.fn(), poll: vi.fn(), submit: vi.fn(),
}));
vi.mock("@/lib/email/server-auth", () => ({ requireCatalogEditor: auth }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: db }));
vi.mock("../images/registry", () => ({
  storeImage: store, LIBRARY_BUCKET: "email-assets", PRODUCT_BUCKET: "media-kit",
  productInfo: (part: string) => part === "TEST" ? { part } : null, productNaming: () => ({ baseName: "demo" }),
}));
vi.mock("../images/higgsfieldProvider", async importOriginal => ({
  ...await importOriginal<typeof import("../images/higgsfieldProvider")>(),
  openBox: () => "dummy", provider: () => ({ poll, submit }),
}));

const me = "a3348630-1e61-42b6-9883-000000000000";
const other = "a3348630-1e61-42b6-9883-000000000001";
const id = "b3348630-1e61-42b6-9883-000000000002";
const route = "https://fmg.example/api/images/ai-library";
const request = (body: object) => POST(new Request(route, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
}));
const job = (): ResultJob => ({
  id, actor: me, slot: "team", stage: "poll", content: "encrypted status", tag: "v1",
  ai_saved_at: null, ai_title: "Cedar", moved_at: null, library_path: null,
});
let rows: ResultJob[];
const snapshot = () => ({ ...rows[0] });

// Rehearse storage and database operations with no outbound requests.
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("CRON_SECRET", "test-cron");
  rows = [job()];
  auth.mockResolvedValue({ profile: { id: me, access: "admin" } });
  db.storage.from.mockImplementation(bucket => {
    if (bucket === "higgsfield-images") return { upload, exists, download, remove, createSignedUrls: sign };
    if (bucket === "email-assets" || bucket === "media-kit") return { exists };
    throw Error("Unexpected storage location");
  });
  sign.mockImplementation((paths: string[]) => ({ data: paths.map(path => ({ path, signedUrl: "signed-" + path })) }));
  upload.mockResolvedValue({ error: null });
  poll.mockResolvedValue(Buffer.from("photo"));
  exists.mockResolvedValue({ data: true });
  download.mockResolvedValue({ data: new Blob(["photo"]) });
  remove.mockResolvedValue({ error: null });
  store.mockResolvedValue({ path: "higgsfield/f.jpg", sha: "hash", deduped: false });
  db.from.mockImplementation((table: string) => {
    let list: Record<string, unknown>[] = table === "higgsfield_jobs" ? rows :
      table === "higgsfield_connections" ? [{ slot: "team", tag: "v1", key_box: "sealed" }] :
      table === "storefront_products" ? [{ part: "TEST" }] :
      table === "email_asset_meta" ? [{ path: "higgsfield/f.jpg", sha256: "hash" }, { path: "media-kit:higgsfield/f.jpg", sha256: "hash" }] : [];
    let changes: Record<string, unknown> | null = null;
    const run = () => {
      if (changes) list.forEach(r => Object.assign(r, changes));
      return { data: list, count: list.length };
    };
    const q = {
      select: () => q, order: () => q, range: () => q, limit: () => q, gt: () => q, lt: () => q,
      or: () => q, // Return even disallowed rows to exercise the secondary per-photo filter.
      update: (v: Record<string, unknown>) => { changes = v; return q; },
      eq: (k: string, v: unknown) => { list = list.filter(r => r[k] === v); return q; },
      in: (k: string, v: string[]) => { list = list.filter(r => v.includes(String(r[k]))); return q; },
      is: (k: string) => { list = list.filter(r => r[k] == null); return q; },
      not: (k: string) => { list = list.filter(r => r[k] != null); return q; },
      maybeSingle: async () => ({ data: run().data[0] ?? null }),
      single: async () => ({ data: run().data[0] ?? null }),
      then: (next: (v: ReturnType<typeof run>) => void) => next(run()),
    };
    return q;
  });
});
afterEach(() => { vi.unstubAllEnvs(); });

it("keeps prompts, credentials and the normal library out of completed AI previews", async () => {
  expect(await collectResult(snapshot())).toBe("archived");
  expect(upload).toHaveBeenCalledWith(id + ".jpg", expect.any(Buffer), expect.objectContaining({ upsert: false }));
  expect(rows[0]).toMatchObject({ stage: "closed", content: null, moved_at: null });
  const page = await gallery(other, 0, "");
  expect(page.images).toEqual([{ id, savedAt: expect.any(String), title: "Cedar", scope: "team", preview: "signed-" + id + ".jpg" }]);
  expect(sign).toHaveBeenCalledWith([id + ".jpg"], 600);
  expect(store).not.toHaveBeenCalled();
  expect(db.storage.from).not.toHaveBeenCalledWith("email-assets");
  expect(db.from).not.toHaveBeenCalledWith("email_asset_meta");
  expect(submit).not.toHaveBeenCalled();
});

it("does not lose the status handle when storage is unavailable", async () => {
  upload.mockResolvedValueOnce({ error: Error("storage down") });
  exists.mockResolvedValueOnce({ data: false });
  await expect(collectResult(snapshot())).rejects.toThrow("Resume");
  expect(rows[0]).toEqual(job());
  await collectResult(snapshot());
  expect(rows[0].ai_saved_at).toBeTruthy();
  expect(store).not.toHaveBeenCalled();
});

it("handles concurrent polls and a replay without duplicate files or a second submission", async () => {
  const competing = snapshot();
  await collectResult(snapshot());
  upload.mockResolvedValueOnce({ error: Error("already exists") });
  expect(await collectResult(competing)).toBe("archived");
  expect(await collectResult(snapshot())).toBe("archived");
  expect(poll).toHaveBeenCalledTimes(2);
  expect(submit).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  expect(upload.mock.calls.map(c => c[0])).toEqual([id + ".jpg", id + ".jpg"]);
});

it("requires catalog and generation access, confirmation and a specific image", async () => {
  auth.mockResolvedValueOnce({ denied: new Response(null, { status: 401 }) });
  expect((await GET(new Request(route))).status).toBe(401);
  auth.mockResolvedValueOnce({ profile: { id: me, access: "sales" } });
  expect((await request({ action: "move", confirmed: true, id })).status).toBe(403);
  for (const input of [{ id, action: "move" }, { id, action: "save", confirmed: true }, { id: "../x", action: "move", confirmed: true }]) {
    expect((await request(input)).status).toBe(400);
  }
  expect((await request({ id, action: "move", confirmed: true })).status).toBe(404);
  expect(store).not.toHaveBeenCalled();
});

it("does not expose or move another person's personal results", async () => {
  rows[0] = { ...job(), slot: other, actor: other, stage: "closed", content: null, ai_saved_at: new Date().toISOString() };
  expect((await gallery(me, 0, "")).images).toEqual([]);
  await expect(moveToLibrary(me, id)).rejects.toThrow("unavailable");
  expect(sign).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
  expect((await gallery(other, 0, "")).images).toHaveLength(1);
});

it("moves only after confirmation, hides moved photos and makes retries idempotent", async () => {
  await collectResult(snapshot());
  const body = { id, action: "move", confirmed: true };
  expect((await request(body)).status).toBe(200);
  expect(rows[0]).toMatchObject({ moved_by: me, library_path: "higgsfield/f.jpg", moved_at: expect.any(String) });
  expect(store).toHaveBeenCalledWith(expect.objectContaining({ dir: "higgsfield", bucket: "email-assets",
    extraMeta: expect.objectContaining({ share_scope: "internal", title: "Cedar" }) }));
  expect(remove).toHaveBeenCalledWith([id + ".jpg"]);
  expect((await gallery(me, 0, "")).images).toHaveLength(0);
  expect(await (await request(body)).json()).toMatchObject({ alreadyMoved: true });
  expect(store).toHaveBeenCalledTimes(1);
});

it("retains the private original until the destination is verified", async () => {
  await collectResult(snapshot());
  exists.mockResolvedValueOnce({ data: false });
  await expect(moveToLibrary(me, id)).rejects.toThrow("kept");
  expect(remove).not.toHaveBeenCalled();
  expect(rows[0].moved_at).toBeNull();
  expect((await gallery(me, 0, "")).images).toHaveLength(1);
});

it("does not cancel an unfinished job or expose a failed result", async () => {
  poll.mockResolvedValueOnce("pending").mockResolvedValueOnce("failed");
  expect(await collectResult(snapshot())).toBe("poll");
  expect(rows[0].stage).toBe("poll");
  expect(await collectResult(snapshot())).toBe("failed");
  expect(rows[0].stage).toBe("failed");
  expect(upload).not.toHaveBeenCalled();
  expect(store).not.toHaveBeenCalled();
});

it("protects the scheduler and only collects results for submitted jobs", async () => {
  rows.push({ ...job(), id: other, stage: "submit" });
  expect((await collectCron(new Request(route))).status).toBe(401);
  expect(poll).not.toHaveBeenCalled();
  const r = await collectCron(new Request(route, { headers: { authorization: "Bearer test-cron" } }));
  expect(await r.json()).toMatchObject({ checked: 1, archived: 1 });
  expect(submit).not.toHaveBeenCalled();
  expect(store).not.toHaveBeenCalled();
  expect(rows[1].stage).toBe("submit");
  expect((await collectPending()).checked).toBe(0);
});

it("allows marketing staff to trash and restore shared photos, never private photos of others", async () => {
  await collectResult(snapshot());
  auth.mockResolvedValue({ profile: { id: other, access: "marketing" } });
  const trash = { id, action: "trash", confirmed: true };
  expect((await request({ ...trash, confirmed: false })).status).toBe(400);
  expect((await request(trash)).status).toBe(200);
  expect((await gallery(me, 0, "")).count).toBe(0);
  expect((await gallery(me, 0, "", true)).count).toBe(1);
  expect((await request({ ...trash, action: "move" })).status).toBe(409);
  expect((await request({ ...trash, action: "restore" })).status).toBe(200);
  expect((await gallery(me, 0, "")).count).toBe(1);
  rows[0].slot = me;
  expect((await request(trash)).status).toBe(404);
  expect(remove).not.toHaveBeenCalled();
  expect(store).not.toHaveBeenCalled();
});

it("permanent deletion only works from Trash with separate confirmation and retries cleanup privately", async () => {
  await collectResult(snapshot());
  const purge = { id, confirmed: true, action: "purge", permanent: true };
  expect((await request(purge)).status).toBe(409);
  await request({ id, confirmed: true, action: "trash" });
  expect((await request({ ...purge, permanent: false })).status).toBe(400);
  expect(remove).not.toHaveBeenCalled();
  remove.mockResolvedValueOnce({ error: Error("offline") });
  expect((await (await request(purge)).json()).pending).toBe(true);
  expect((await gallery(me, 0, "", true)).count).toBe(0);
  expect((await request({ id, confirmed: true, action: "restore" })).status).toBe(404);
  await collectPending();
  expect(remove).toHaveBeenCalledTimes(2);
  expect(remove).toHaveBeenLastCalledWith([id + ".jpg"]);
  expect(store).not.toHaveBeenCalled();
});

it("requires a specific SKU and live acknowledgement, and verifies the product link before cleanup", async () => {
  await collectResult(snapshot());
  const move = { id, action: "product", confirmed: true, part: "TEST" };
  expect((await request({ ...move, part: "" })).status).toBe(400);
  expect((await request({ ...move, part: "unknown" })).status).toBe(404);
  expect((await request(move)).status).toBe(409);
  expect(store).not.toHaveBeenCalled();
  db.rpc.mockResolvedValueOnce({ data: "changed" }).mockResolvedValueOnce({ data: "moved" });
  const confirmed = { ...move, liveConfirmed: true };
  expect((await request(confirmed)).status).toBe(409);
  expect(remove).not.toHaveBeenCalled();
  expect((await request(confirmed)).status).toBe(200);
  expect(store).toHaveBeenCalledWith(expect.objectContaining({ bucket: "media-kit", dir: "inventory_products/TEST/lifestyle" }));
  expect(db.rpc).toHaveBeenCalledWith("finish_higgsfield_product_move",
    expect.objectContaining({ p_job: id, p_part: "TEST", p_live_confirmed: true, p_actor: me }));
  expect(remove).toHaveBeenCalledTimes(1);
});
