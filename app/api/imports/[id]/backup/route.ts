import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { requireInternalUser } from "@/lib/email/server-auth";
import { getBatch, mayAct } from "@/lib/imports/store";

export const runtime = "nodejs";

/** Excel won't hold more than this in one cell. */
const CELL_MAX = 32000;

const cellText = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

/**
 * GET /api/imports/:id/backup — the safety copy of an import: every record it
 * changed, with every column, exactly as it was just before Apply. One sheet
 * per table. Add ?format=json for the untouched values (nothing clipped).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  try {
    const batch = await getBatch((await params).id);
    if (!batch) return NextResponse.json({ error: "That import wasn't found." }, { status: 404 });
    const denied = mayAct(batch, user);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });

    const tables = new Map<string, Record<string, unknown>[]>();
    for (const r of batch.rows) {
      for (const [table, row] of Object.entries(r.backup ?? {})) tables.set(table, [...(tables.get(table) ?? []), row]);
    }
    if (!tables.size) return NextResponse.json({ error: "This import has no backup copy. One is made when you click Apply." }, { status: 404 });

    const name = `import-backup-${batch.kind}-${batch.created_at.slice(0, 10)}`;
    if (new URL(request.url).searchParams.get("format") === "json") {
      return new Response(JSON.stringify({ import: batch.id, kind: batch.kind, file: batch.file_name, tables: Object.fromEntries(tables) }, null, 2), {
        headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${name}.json"`, "Cache-Control": "no-store" },
      });
    }

    const book = XLSX.utils.book_new();
    for (const [table, records] of tables) {
      const cols = [...new Set(records.flatMap((r) => Object.keys(r)))];
      const cells = [cols, ...records.map((r) => cols.map((c) => cellText(r[c]).slice(0, CELL_MAX)))];
      const sheet = XLSX.utils.aoa_to_sheet(cells);
      // Everything is text, so zips and UPCs keep their leading zeros.
      for (const ref of Object.keys(sheet)) {
        if (ref[0] === "!") continue;
        const cell = sheet[ref] as XLSX.CellObject;
        cell.t = "s";
        cell.v = String(cell.v ?? "");
      }
      sheet["!cols"] = cols.map((h) => ({ wch: Math.min(40, Math.max(12, h.length + 4)) }));
      XLSX.utils.book_append_sheet(book, sheet, table.slice(0, 31));
    }
    const body = XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The backup file couldn't be made. Please try again." }, { status: 500 });
  }
}
