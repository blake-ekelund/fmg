import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "../../app/api/images/higgsfield/route";
import { requestedCount } from "../images/higgsfieldProvider";

const { db, auth, submit, upload, poll, save, preview, download } = vi.hoisted(() => ({
  db: { from: vi.fn(), storage: { from: vi.fn() }, rpc: vi.fn() }, auth: vi.fn(),
  submit: vi.fn(), upload: vi.fn(), poll: vi.fn(), save: vi.fn(), preview: vi.fn(), download: vi.fn(),
}));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: db }));
vi.mock("@/lib/email/server-auth", () => ({ requireCatalogEditor: auth }));
vi.mock("../images/higgsfieldProvider", async original => ({
  ...await original<typeof import("../images/higgsfieldProvider")>(),
  provider: () => ({ upload, submit, poll }),
  cleanPhoto: async (v: Buffer) => v,
  openBox: (v: string, scope: string) => {
    if (!v.startsWith(scope + "|")) throw Error("Wrong owner or stage");
    return v.slice(scope.length + 1);
  },
  seal: (v: string, scope: string) => scope + "|" + v,
}));

const actor = crypto.randomUUID(), id = crypto.randomUUID(), tag = crypto.randomUUID();
const url = "https://fmg.example/api/images/higgsfield";
const post = (input: object) => POST(new Request(url, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
}));
const status = async () => (await GET(new Request(url))).json();
const go = () => post({ action: "advanceBatch", id });
const brief = {
  action: "start", id, tag, prompt: "Cool morning light", ratio: "4:5", title: "Botanical",
  photos: Array.from({ length: 10 }, (_, n) => "image-" + n + ".jpg"), count: 10, confirmedCount: 10,
};
type Row = Record<string, unknown>;
let jobs: Row[];
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn(() => { throw Error("unexpected network"); }));
  auth.mockResolvedValue({ profile: { id: actor, access: "marketing" } });
  jobs = [];
  const keys = [{ slot: "team", tag, key_box: "key/team/" + tag + "|fixture", daily_limit: 10 }];
  db.rpc.mockImplementation(async (name, p) => {
    expect(name).toBe("reserve_higgsfield_batch");
    for (let n = 0; n < p.p_count; n++) jobs.push({
      id: n ? crypto.randomUUID() : p.p_id, actor, slot: "team", tag, stage: "prepare",
      batch_id: p.p_count > 1 ? id : null, ai_title: p.p_count > 1 ? "Botanical " + (n + 1) : null,
      content: n ? null : p.p_content, created_at: new Date().toISOString(), usage_day: new Date().toISOString().slice(0, 10),
    });
    return { data: "reserved" };
  });
  db.from.mockImplementation(name => {
    let list: Row[] = name === "higgsfield_jobs" ? jobs : keys;
    let patch: Row | null = null;
    const finish = () => {
      if (patch) list.forEach(r => Object.assign(r, patch));
      return { data: list.map(r => ({ ...r })), count: list.length };
    };
    const builder = {
      select: () => builder, order: () => builder,
      update: (v: Row) => { patch = v; return builder; },
      limit: (n: number) => { list = list.slice(0,n); return builder; },
      eq: (k: string,v: unknown) => { list = list.filter(r => r[k] === v); return builder; },
      is: (k: string) => { list = list.filter(r => r[k] == null); return builder; },
      in: (k: string,vs: unknown[]) => { list = list.filter(r => vs.includes(r[k])); return builder; },
      maybeSingle: async () => ({ data: finish().data[0] ?? null }),
      then: (resolve: (v: ReturnType<typeof finish>) => void) => resolve(finish()),
    };
    return builder;
  });
  db.storage.from.mockImplementation(name => {
    if (name === "email-assets") return { download };
    if (name === "higgsfield-images") return { upload: save, createSignedUrls: preview };
    throw Error("Unexpected storage");
  });
  download.mockImplementation((name: string) => ({ data: new Blob([name]) }));
  upload.mockImplementation(async (data: Buffer) => "https://cdn.example/" + data.toString());
  submit.mockImplementation(async (_body: string, key: string) => "/requests/" + key + "/status");
  poll.mockResolvedValue(Buffer.from("output"));
  save.mockResolvedValue({ error: null });
  preview.mockImplementation((paths: string[]) => ({ data: paths.map(path => ({ path, signedUrl: "signed-" + path })) }));
});
afterEach(() => vi.unstubAllGlobals());

it("requires a deliberate paid count and rejects malformed or over-limit batches before uploading", async () => {
  expect(requestedCount({})).toBe(1);
  for (const count of [null, true, "10", 0, -1, 2.5, 11, 999]) {
    expect((await post({ ...brief, count, confirmedCount: count })).status).toBe(400);
  }
  expect((await post({ ...brief, confirmedCount: 9 })).status).toBe(400);
  expect(db.rpc).not.toHaveBeenCalled();
  db.rpc.mockResolvedValueOnce({ data: "limit" });
  expect((await post(brief)).status).toBe(429);
  expect(upload).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

it("handles ten references and ten variations, a lost response and a failed result without replacing or duplicating it", async () => {
  expect((await (await post(brief)).json()).job.batch.total).toBe(10);
  expect((await (await go()).json()).stage).toBe("submit");
  expect(upload).toHaveBeenCalledTimes(10);
  expect(submit).not.toHaveBeenCalled();
  submit.mockRejectedValueOnce(Error("lost response"));
  expect((await go()).status).toBe(503);
  expect((await status()).job.batch.remaining).toBe(8);
  expect(submit).toHaveBeenCalledTimes(3);
  for (let i = 0; i < 3; i++) expect((await go()).status).toBe(200);
  expect((await status()).job.stage).toBe("poll");
  expect(upload).toHaveBeenCalledTimes(10);
  expect(submit).toHaveBeenCalledTimes(11);
  expect(submit.mock.calls[0]).toEqual(submit.mock.calls[3]);
  expect(new Set(submit.mock.calls.map(c => c[1])).size).toBe(10);
  expect(JSON.parse(submit.mock.calls[0][0]).image_urls).toEqual(brief.photos.map(p => "https://cdn.example/" + p));
  poll.mockResolvedValueOnce("failed").mockResolvedValueOnce("pending");
  expect((await (await go()).json()).batch).toEqual({ total: 10, saved: 8, failed: 1, remaining: 0 });
  const done = await (await go()).json();
  expect(done.stage).toBe("finished");
  expect(done.batch.saved).toBe(9);
  expect(done.images).toHaveLength(9);
  expect(done.images.every((photo: { preview: string }) => photo.preview.startsWith("signed-"))).toBe(true);
  expect((await status()).job).toBeNull();
  expect(jobs.every(j => j.content === null && !j.moved_at)).toBe(true);
  expect((await go()).status).toBe(200);
  expect(submit).toHaveBeenCalledTimes(11);
  expect(save).toHaveBeenCalledTimes(9);
});

it("isolates batches by user and blocks single-image calls against a batch", async () => {
  await post(brief);
  expect((await post({ action: "advance", id })).status).toBe(409);
  auth.mockResolvedValue({ profile: { id: crypto.randomUUID(), access: "owner" } });
  expect((await go()).status).toBe(409);
  await post({ action: "dismiss", batch: true, id });
  expect(jobs.every(j => j.stage === "prepare")).toBe(true);
  expect(upload).not.toHaveBeenCalled();
});

it("still supports an older single-image form and returns its private preview", async () => {
  await post({ ...brief, count: undefined, confirmedCount: undefined });
  expect(jobs).toHaveLength(1);
  const next = async () => (await post({ action: "advance", id })).json();
  expect((await next()).stage).toBe("submit");
  expect((await next()).stage).toBe("poll");
  expect((await next()).image.preview).toBe("signed-" + id + ".jpg");
  expect(submit).toHaveBeenCalledTimes(1);
});
