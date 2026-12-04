import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { requireInternalUser } from "@/lib/email/server-auth";
import { adapterFor } from "@/lib/imports/adapters";
import { reviewSheet } from "@/lib/imports/engine";
import { getBatch, mayAct } from "@/lib/imports/store";

export const runtime = "nodejs";

/**
 * GET /api/imports/:id/review — the review spreadsheet for an import Sage
 * proposed: every line, what's on file now beside what the file says. A
 * corrected copy can be attached back to Sage.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  try {
    const batch = await getBatch((await params).id);
    if (!batch) return NextResponse.json({ error: "That import wasn't found. Send the file to Sage again." }, { status: 404 });
    const denied = mayAct(batch, user);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });
    const adapter = adapterFor(batch.kind)!;
    const cells = reviewSheet(batch.rows, adapter.fields, await adapter.load());
    const sheet = XLSX.utils.aoa_to_sheet(cells);
    // Everything is text, so zips and UPCs keep their leading zeros.
    for (const ref of Object.keys(sheet)) {
      if (ref[0] === "!") continue;
      const cell = sheet[ref] as XLSX.CellObject;
      cell.t = "s";
      cell.v = String(cell.v ?? "");
    }
    sheet["!cols"] = cells[0].map((h, i) => ({ wch: i === cells[0].length - 1 ? 60 : Math.min(40, Math.max(10, h.length + 4)) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Review");
    const body = XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="import-review-${batch.kind}-${batch.created_at.slice(0, 10)}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The review file couldn't be made. Please try again." }, { status: 500 });
  }
}
