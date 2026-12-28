import { requireInternalUser } from "@/lib/email/server-auth";
import { addSecurityRecord, InvalidRecord, securityOverview } from "@/lib/amazonSecurityStore";

export const runtime = "nodejs";

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET(request: Request) {
  const me = await requireInternalUser(request);
  if (!me) return reply({ error: "Finish staff sign-in first." }, 401);
  try {
    return reply(await securityOverview(me));
  } catch {
    return reply({ error: "Could not load security records. Please retry." }, 503);
  }
}

export async function POST(request: Request) {
  const me = await requireInternalUser(request);
  if (!me) return reply({ error: "Finish staff sign-in first." }, 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.action !== "string") return reply({ error: "Choose an action." }, 400);
  if (body.action !== "ack" && me.access !== "owner")
    return reply({ error: "Owner access is required." }, 403);
  try {
    await addSecurityRecord(me, body);
    return reply({ saved: true });
  } catch (e) {
    if (e instanceof InvalidRecord) return reply({ error: e.message }, 400);
    return reply(
      { error: "Could not confirm the save. Refresh and check the history before retrying." },
      503,
    );
  }
}
