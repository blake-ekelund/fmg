import { requireCatalogEditor } from "@/lib/email/server-auth";
import { canGenerate } from "@/lib/images/higgsfield";
import { gallery, moveToLibrary } from "@/lib/images/aiLibrary";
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
      const page = Number(params.get("page") ?? "0");
      check(Number.isSafeInteger(page) && page >= 0 && page < 100000, "Invalid page.");
      return json(await gallery(profile.id, page, (params.get("q") ?? "").trim().slice(0, 130)));
    }
    check(req.headers.get("content-type")?.split(";")[0] === "application/json", "Invalid format.");
    const input = await req.json().catch(() => null);
    check(input?.action === "move" && input?.confirmed === true, "Confirm the move to the Image Library.");
    check(typeof input.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id), "Choose an AI image.");
    return json(await moveToLibrary(profile.id, input.id));
  } catch (e) {
    if (e instanceof StudioError) return json({ error: e.message }, e.status);
    return json({ error: "Could not finish this action. Refresh AI Images and try again." }, 503);
  }
}
export const GET = handle;
export const POST = handle;
