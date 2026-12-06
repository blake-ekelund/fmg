import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { OffboardRefused, listOffboardings, offboard, restoreAccess, setOffboardItem } from "@/lib/offboarding";

export const runtime = "nodejs";

/**
 * Offboarding (lib/offboarding.ts). Owners and admins, the same people who can manage the Team list.
 *
 * GET  /api/auth/offboarding                                         { ready, open, closed }
 * POST /api/auth/offboarding { action: "start", userId, leftAt?, notes? }   remove someone's access now and open their checklist
 * POST /api/auth/offboarding { action: "item", id, key, state }             mark a checklist item: "done", "na" or null
 * POST /api/auth/offboarding { action: "restore", id, role? }               give a removed person a role again
 */
async function manager(request: Request) {
  const me = await requireInternalUser(request);
  return me && (me.access === "owner" || me.access === "admin") ? me : null;
}

const REFUSED = "Only an owner or admin can remove people from the team.";
const UUID = /^[0-9a-f-]{36}$/i;

export async function GET(request: Request) {
  if (!(await manager(request))) return NextResponse.json({ error: REFUSED }, { status: 403 });
  return NextResponse.json(await listOffboardings());
}

export async function POST(request: Request) {
  const me = await manager(request);
  if (!me) return NextResponse.json({ error: REFUSED }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { action?: string; userId?: unknown; leftAt?: unknown; notes?: unknown; id?: unknown; key?: unknown; state?: unknown; role?: unknown } | null;

  try {
    const { data: profile } = await supabaseServer.from("profiles").select("*").eq("id", me.id).maybeSingle();
    const p = (profile ?? {}) as { first_name?: string | null; last_name?: string | null };
    const name = [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || me.email || "A manager";

    if (body?.action === "start") {
      if (typeof body.userId !== "string" || !UUID.test(body.userId)) return NextResponse.json({ error: "Choose who to remove." }, { status: 400 });
      const result = await offboard({
        userId: body.userId,
        by: { id: me.id, name, access: me.access! },
        leftAt: typeof body.leftAt === "string" ? body.leftAt : null,
        notes: typeof body.notes === "string" ? body.notes.slice(0, 2000) : null,
        source: "team",
      });
      return NextResponse.json(result);
    }
    if (body?.action === "item") {
      if (typeof body.id !== "string" || !UUID.test(body.id) || typeof body.key !== "string") return NextResponse.json({ error: "Choose an item on the checklist." }, { status: 400 });
      const state = body.state === "done" || body.state === "na" ? body.state : null;
      return NextResponse.json({ record: await setOffboardItem({ id: body.id, key: body.key, state, by: name }) });
    }
    if (body?.action === "restore") {
      if (typeof body.id !== "string" || !UUID.test(body.id)) return NextResponse.json({ error: "Choose who to give access back to." }, { status: 400 });
      return NextResponse.json({ record: await restoreAccess({ id: body.id, role: typeof body.role === "string" ? body.role : null, by: { id: me.id, name } }) });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    if (e instanceof OffboardRefused) return NextResponse.json({ error: e.message }, { status: 400 });
    return NextResponse.json({ error: e instanceof Error ? e.message : "That didn't go through. Try again." }, { status: 500 });
  }
}
