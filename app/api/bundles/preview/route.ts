import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { sitePagePreviewUrl } from "@/lib/site/preview";
import { isId } from "@/lib/bundlesServer";

export const runtime = "nodejs";

/** GET ?id=… — the signed link to a bundle's page on the store, unpublished
 *  edits included. Only the NI store has bundle pages. */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id");
  if (!isId(id)) return NextResponse.json({ error: "Unknown bundle." }, { status: 400 });
  const url = sitePagePreviewUrl("NI", `bundle~${id}`);
  if (!url) return NextResponse.json({ error: "Preview isn't set up (the signing key is missing)." }, { status: 500 });
  return NextResponse.json({ url });
}
