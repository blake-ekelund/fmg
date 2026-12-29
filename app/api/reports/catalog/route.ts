import { NextResponse } from "next/server";
import { catalogForRole } from "@/lib/assistant/dataCatalog";
import { requireReportsUser } from "@/lib/reports/store";

export const runtime = "nodejs";

/**
 * GET /api/reports/catalog — the datasets the caller's role can build report
 * tiles on, each column with its kind (date / number / category…). Feeds the
 * tile editor's shelves.
 */
export async function GET(request: Request) {
  const auth = await requireReportsUser(request);
  if ("res" in auth) return auth.res;
  return NextResponse.json({ datasets: catalogForRole(auth.user.role, auth.user.id) });
}
