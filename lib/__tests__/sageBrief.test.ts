import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "../../app/api/images/higgsfield/route";

const { create, auth, read, download, rpc } = vi.hoisted(() => ({
  create: vi.fn(), auth: vi.fn(), read: vi.fn(), download: vi.fn(), rpc: vi.fn(),
}));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { beta = { messages: { create } }; } }));
vi.mock("@/lib/email/server-auth", () => ({ requireCatalogEditor: auth }));
vi.mock("@/lib/supabaseServer", () => ({
  supabaseServer: { from: read, rpc, storage: { from: () => ({ download }) } },
}));
vi.mock("../images/optimize", () => ({ previewForVision: (b: Buffer) => b.toString("base64") }));
vi.mock("../images/higgsfieldProvider", async original => ({
  ...await original<typeof import("../images/higgsfieldProvider")>(), cleanPhoto: (b: Buffer) => b,
  provider: () => { throw new Error("Must not contact Higgsfield"); },
}));

const url = "https://fmg.example/api/images/higgsfield";
const paths = ["media-kit:inventory_products/102-00-07/front.jpg", "styles/tile.webp"];
const send = (photos = paths) => POST(new Request(url, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ action: "draft", ratio: "4:5", photos }),
}));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ANTHROPIC_API_KEY", "test-only");
  auth.mockResolvedValue({ profile: { id: "a", access: "marketing" } });
  download.mockImplementation((path: string) => ({ data: new Blob([path]) }));
  read.mockImplementation(name => {
    if (name === "sage_brain_current") {
      return { select: () => ({ not: () => ({ abortSignal: () => ({ data: [
        { topic: "ni", approved: "Approved NI lighting" },
        { topic: "sassy", approved: "Sassy-only styling" },
        { topic: "photo", approved: null, content: "Unapproved photo instructions" },
      ] }) }) }) };
    }
    const data = name === "inventory_products" ? [{ part: "102-00-07", brand: "NI", display_name: "Hand Wash", fragrance: "Agave Pear" }]
      : name === "media_kit_assets" ? [{ part: "102-00-07", storage_path: paths[0].slice(10), asset_type: "front" }]
      : [{ path: paths[1], title: "Ivory tile" }];
    return { select: () => ({ in: () => ({ data }) }) };
  });
});
afterEach(() => { vi.unstubAllEnvs(); });

it("uses ordered photo previews, catalog facts and crop for editable copy without a paid image reservation", async () => {
  create.mockResolvedValue({ content: [{ type: "text", text: JSON.stringify({ title: "Morning on Tile", direction: "Light from the left" }) }] });
  const result = await send();
  expect(await result.json()).toEqual({ title: "102-00-07 · Morning on Tile", prompt: "Light from the left" });
  const blocks = create.mock.calls[0][0].messages[0].content;
  expect(create.mock.calls[0][0].system).toContain("Approved NI lighting");
  expect(create.mock.calls[0][0].system).not.toMatch(/Sassy-only styling|Unapproved photo instructions/);
  expect(blocks[0].text).toContain("4:5");
  expect(blocks[1].text).toContain("Natural Inspirations");
  expect(blocks[1].text).toContain("Agave Pear");
  expect(blocks[2].source.data).toBe(Buffer.from(paths[0].slice(10)).toString("base64"));
  expect(blocks[3].text).toContain("Ivory tile");
  expect(blocks[4].source.data).toBe(Buffer.from(paths[1]).toString("base64"));
  expect(rpc).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalledWith("higgsfield_connections");
  expect(read).not.toHaveBeenCalledWith("higgsfield_jobs");
});
it("rejects disallowed users, external URLs and excess references before drafting", async () => {
  auth.mockResolvedValueOnce({ profile: { id: "a", access: "sales" } });
  expect((await send()).status).toBe(403);
  for (const photos of [[], ["https://outside.example/photo.jpg"], ["../bad.jpg"], Array.from({ length: 11 }, (_, i) => i + ".jpg")]) {
    expect((await send(photos)).status).toBe(400);
  }
  expect(create).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
});
it("surfaces a safe failure when Sage is offline or returns unusable copy", async () => {
  create.mockRejectedValueOnce(Error("not for the browser")).mockResolvedValueOnce({ content: [{ type: "text", text: "{}" }] });
  for (let i = 0; i < 2; i++) {
    const result = await send();
    expect(result.status).toBe(503);
    expect(await result.text()).not.toContain("not for the browser");
  }
  expect(rpc).not.toHaveBeenCalled();
});
