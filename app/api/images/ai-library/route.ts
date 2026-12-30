import { requireCatalogEditor } from "@/lib/email/server-auth";
import { canGenerate } from "@/lib/images/higgsfield";
import { changeTrash, gallery, moveToLibrary, productOptions } from "@/lib/images/aiLibrary";
import { check, StudioError } from "@/lib/images/higgsfieldProvider";

export const runtime = "nodejs";
export const maxDuration = 60;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function handle(req: Request) {
  try {
    const { profile, denied } = await requireCatalogEditor(req);
    if (denied) return denied;
    check(canGenerate(profile.access), "AI Images requires marketing or administrator access.", 403);
    if (req.method === "GET") {
      const params = new URL(req.url).searchParams;
      if (params.has("products")) return json({ products: await productOptions(params.get("products") ?? "") });
      const page = Number(params.get("page") ?? "0");
      check(Number.isSafeInteger(page) && page >= 0 && page < 100000, "Invalid page.");
      return json(await gallery(profile.id, page, (params.get("q") ?? "").trim().slice(0, 130), params.get("view") === "trash"));
    }
    check(req.headers.get("content-type")?.split(";")[0] === "application/json", "Invalid format.");
    const input = await req.json().catch(() => null);
    check(input?.confirmed === true && ["move","product","trash","restore","purge"].includes(input.action), "Confirm the action for this image.");
    check(typeof input.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id), "Choose an AI image.");
    if (input.action === "move") return json(await moveToLibrary(profile.id, input.id));
    if (input.action === "product") {
      check(typeof input.part === "string" && input.part.trim().length > 0 && input.part.length <= 150, "Select a product.");
      return json(await moveToLibrary(profile.id, input.id, input.part, input.liveConfirmed === true));
    }
    check(input.action !== "purge" || input.permanent === true, "Confirm permanent deletion.");
    return json(await changeTrash(profile.id, input.id, input.action));
  } catch (e) {
    if (e instanceof StudioError) return json({ error: e.message }, e.status);
    return json({ error: "Could not finish this action. Refresh AI Images and try again." }, 503);
  }
}
export const GET = handle;
export const POST = handle;
