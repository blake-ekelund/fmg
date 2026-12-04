import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { requireInternalUser } from "@/lib/email/server-auth";
import { helpAssistantConfigured } from "@/lib/assistant/helpAgent";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * POST /api/help/read-file — turn a photo or PDF of a list into text Sage's
 * tools can read (comma-separated, headings on the first line).
 *
 * Body: { name, mediaType, data } with data as base64. Staff only. The file is
 * not stored: it is read once and the text goes back to the chat widget,
 * which attaches it like any other text file.
 *
 * Reading a picture is less sure than reading a spreadsheet, so anything
 * imported from the result is marked for a human look (the attachment's name
 * says where it came from, see READ_FROM in lib/imports/readFrom.ts).
 */

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
const MAX_BASE64 = 5_500_000; // ~4 MB of file, under the request size limit

const PROMPT = `Copy the table or list in this file into CSV text so it can be imported.

Rules:
- First line: the column headings as written. If there are none, write sensible ones (Name, Street address, City, State, Zip, Email, Phone, Part number, UPC, …).
- One line per row. Put a value in double quotes if it has a comma in it.
- Copy exactly what is written. Do not correct spelling, fill gaps or guess.
- If you cannot read a cell, write ? for it. If a cell is empty, leave it empty.
- If an address is written on one line, split it into Street address, City, State and Zip columns.
- If the file has no table or list at all, reply with exactly: NO_TABLE
- Reply with the CSV only. No explanation, no code fence.`;

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!helpAssistantConfigured()) return NextResponse.json({ error: "Sage isn't switched on yet. Ask Blake to enable it." }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as { name?: unknown; mediaType?: unknown; data?: unknown };
  const mediaType = typeof body.mediaType === "string" ? body.mediaType : "";
  const data = typeof body.data === "string" ? body.data : "";
  const isPdf = mediaType === "application/pdf";
  const isImage = (IMAGE_TYPES as readonly string[]).includes(mediaType);
  if (!data || (!isPdf && !isImage)) {
    return NextResponse.json({ error: "Sage can read photos (JPG, PNG) and PDFs. Try saving the file as one of those." }, { status: 400 });
  }
  if (data.length > MAX_BASE64) {
    return NextResponse.json({ error: "That file is too large to read (4 MB max). Try a smaller photo, or split the PDF." }, { status: 413 });
  }

  try {
    const client = new Anthropic();
    const source = isPdf
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data } } as const)
      : ({ type: "image", source: { type: "base64", media_type: mediaType as (typeof IMAGE_TYPES)[number], data } } as const);
    const res = await client.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      messages: [{ role: "user", content: [source, { type: "text", text: PROMPT }] }],
    });
    const text = res.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .replace(/^```[a-z]*\n?|\n?```$/g, "")
      .trim();
    if (!text || text === "NO_TABLE") {
      return NextResponse.json({ error: "Sage couldn't find a list or table in that file. Try a clearer photo, or type the details into the chat." }, { status: 422 });
    }
    return NextResponse.json({ text, truncated: res.stop_reason === "max_tokens" });
  } catch (e) {
    console.error("[help/read-file]", e);
    return NextResponse.json({ error: "Sage couldn't read that file. Please try again; if it keeps failing, tell Blake." }, { status: 502 });
  }
}
