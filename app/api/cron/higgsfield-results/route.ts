import { collectPending } from "@/lib/images/aiLibrary";

export const runtime = "nodejs";
export const maxDuration = 300;

// Poll only. No generation, promotion or customer-facing writes.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return Response.json(await collectPending(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Could not check pending images." }, { status: 503 });
  }
}
