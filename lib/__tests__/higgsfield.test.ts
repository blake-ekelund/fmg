import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { canGenerate, isReference, managesTeam } from "../images/higgsfield";
import { cleanPhoto, openBox, parseBrief, provider, renderBody, seal, vaultReady } from "../images/higgsfieldProvider";

const { guard, database } = vi.hoisted(() => ({ guard: vi.fn(), database: { from: vi.fn(), rpc: vi.fn() } }));
vi.mock("@/lib/email/server-auth", () => ({ requireCatalogEditor: guard }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: database }));
import { GET, POST } from "../../app/api/images/higgsfield/route";

const api = "https://api.higgsfield.ai";
const path = "/requests/EXAMPLE_123/status";
const model = "/meta/muse-image-2.0/edit";
const fetcher = vi.fn<typeof fetch>();
const key = "sample:private";
const service = provider(key);
const ticket = () => Response.json({
  upload_url: "https://storage.example.com/upload?signature=123",
  public_url: "https://cdn.example.com/input",
  upload_headers: { "x-amz-tagging": "required", Authorization: "never-copy" },
});
const image = () => sharp({ create: { width: 4, height: 6, channels: 3, background: "white" } }).png().toBuffer();
const post = (body: object) => POST(new Request("https://portal.example.com/api/images/higgsfield", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("HIGGSFIELD_VAULT_KEY", "42".repeat(32));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("FMG Higgsfield permissions", () => {
  it("limits paid access and shared key management separately", () => {
    expect(["owner", "admin", "marketing", "rep", "sales", "operations", "user", "investor", "", null].map(canGenerate))
      .toEqual([true, true, true, false, false, false, false, false, false, false]);
    expect(["owner", "admin", "marketing", "sales"].map(managesTeam)).toEqual([true, true, false, false]);
  });
  it("requires secure FMG access even for status and enforces roles before storage", async () => {
    guard.mockResolvedValueOnce({ denied: new Response(null, { status: 401 }) });
    expect((await GET(new Request("https://portal.example.com"))).status).toBe(401);
    guard.mockResolvedValueOnce({ profile: { id: "U", access: "sales" } });
    expect((await post({ action: "advance" })).status).toBe(403);
    guard.mockResolvedValue({ profile: { id: "U", access: "marketing" } });
    for (const action of ["connect", "disconnect", "limit"]) {
      expect((await post({ action, scope: "team" })).status).toBe(403);
    }
    expect(database.from).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("seals credentials under their own slot and version and refuses an invalid vault key", () => {
    const box = seal(key, "personal/version1");
    expect(box).not.toContain(key);
    expect(seal(key, "personal/version1")).not.toBe(box);
    expect(openBox(box, "personal/version1")).toBe(key);
    expect(() => openBox(box, "team/version1")).toThrow();
    vi.stubEnv("HIGGSFIELD_VAULT_KEY", "");
    expect(vaultReady()).toBe(false);
    expect(() => seal(key, "personal/version1")).toThrow();
  });
  it("does not expose raw credentials or provider errors on failure", async () => {
    fetcher.mockResolvedValueOnce(new Response(key, { status: 403 }));
    await expect(service.verify()).rejects.toThrow(/^Access denied\. Check the Higgsfield key pair and model access\.$/);
  });
  it("does not accept remote URLs or stock images as local references", () => {
    for (const invalid of ["../photo.jpg", "a//b.jpg", "https://example.com/p.jpg", "unsplash:123.jpg", "q.svg", "a/%2e%2e/p.png", "a\\foo.jpg"]) {
      expect(isReference(invalid)).toBe(false);
    }
    const brief = { prompt: "  green  ", ratio: "1:1", photos: ["media-kit:products/ni.jpg", "library/test.webp"] };
    expect(parseBrief(brief).prompt).toBe("green");
    const ten = Array.from({ length: 10 }, (_, i) => "ref-" + i + ".jpg");
    expect(parseBrief({ ...brief, photos: ten }).photos).toEqual(ten);
    for (const patch of [{ photos: [] }, { photos: ["a.jpg","a.jpg"] }, { photos: [...ten, "b.jpg"] }, { ratio: "bogus" }, { prompt: " " }]) {
      expect(() => parseBrief({ ...brief, ...patch })).toThrow();
    }
  });
});

describe("Higgsfield Muse Edit protocol", () => {
  it("tests access with a ticket only, without uploading a file or generating", async () => {
    fetcher.mockResolvedValueOnce(ticket());
    await service.verify();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(api + "/files/generate-upload-url", expect.objectContaining({
      method: "POST", headers: expect.objectContaining({ Authorization: "Key " + key }),
      redirect: "error", cache: "no-store", body: '{"content_type":"image/jpeg"}',
    }));
  });
  it("uses signed uploads without forwarding account authorization", async () => {
    fetcher.mockResolvedValueOnce(ticket()).mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await service.upload(Buffer.from([1, 2]))).toBe("https://cdn.example.com/input");
    const opts = fetcher.mock.calls[1][1];
    expect(opts?.method).toBe("PUT");
    expect(opts?.headers).toEqual({ "content-type": "image/jpeg", "x-amz-tagging": "required" });
    expect(opts?.redirect).toBe("error");
  });
  it("submits a fixed image model and the same payload and idempotency token on retry", async () => {
    const body = renderBody("teak background", "4:5", ["https://cdn.example.com/input"]);
    expect(JSON.parse(body)).toMatchObject({ resolution: "1k", aspect_ratio: "4:5", prompt: expect.stringContaining("teak background") });
    fetcher.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(Response.json({ request_id: "EXAMPLE_123", status_url: api + path }));
    await expect(service.submit(body, "request")).rejects.toThrow("Retry");
    expect(await service.submit(body, "request")).toBe(path);
    for (const [url, init] of fetcher.mock.calls) {
      expect(url).toBe(api + model);
      expect(init?.headers).toMatchObject({ "Idempotency-Key": "request" });
      expect(init?.body).toBe(body);
    }
  });
  it("rejects an unexpected status link or unsafe result location", async () => {
    fetcher.mockResolvedValueOnce(Response.json({ request_id: "EXAMPLE_123", status_url: "https://elsewhere.example.com/status" }));
    await expect(service.submit("{}", "x")).rejects.toThrow("Unexpected");
    await expect(service.poll("https://example.com")).rejects.toThrow();
    for (const url of ["http://cdn.example.com/p.png", "https://localhost/p.png", "https://127.0.0.1/x", "https://a:b@example.com/file"]) {
      fetcher.mockResolvedValueOnce(Response.json({ status: "completed", images: [{ url }] }));
      await expect(service.poll(path)).rejects.toThrow();
    }
    expect(fetcher).toHaveBeenCalledTimes(5);
  });
  it("handles pending, refused and completed results without sending credentials to the CDN", async () => {
    fetcher.mockResolvedValueOnce(Response.json({ status: "in_progress" }))
      .mockResolvedValueOnce(Response.json({ status: "nsfw" }))
      .mockResolvedValueOnce(Response.json({ status: "completed", images: [{ url: "https://cdn.example.com/result" }] }))
      .mockResolvedValueOnce(new Response(new Uint8Array(await image())));
    expect(await service.poll(path)).toBe("pending");
    expect(await service.poll(path)).toBe("failed");
    const output = await service.poll(path);
    expect(Buffer.isBuffer(output)).toBe(true);
    expect((await sharp(output as Buffer).metadata()).format).toBe("jpeg");
    expect(fetcher.mock.calls[3][1]?.headers).toBeUndefined();
  });
  it("refuses oversized or non-image previews", async () => {
    await expect(cleanPhoto(Buffer.from("not an image"), true)).rejects.toThrow();
    await expect(cleanPhoto(Buffer.alloc(6000001), true)).rejects.toThrow();
  });
});
