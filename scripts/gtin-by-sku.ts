/**
 * One row per FMG Portal product with its GTIN in each place:
 * FMG Portal, GS1, MarketTime and Faire.
 *
 *   npx tsx scripts/gtin-by-sku.ts
 *
 * READS ONLY. Portal, MarketTime and Faire are read live. GS1 has no API for
 * us, so it comes from the GS1 columns of "GS1 SKU alignment 2026-12-06.xlsx".
 * Writes "GTIN by SKU <today>.xlsx" in the repo folder.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";

for (const line of readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const GS1_FILE = "GS1 SKU alignment 2026-12-06.xlsx";
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
/** Same product code whatever the zero padding (UPC-12 vs GTIN-14). */
const norm = (v: unknown) => digits(v).replace(/^0+/, "");
const show = (v: unknown) => {
  const d = norm(v);
  return d ? d.padStart(12, "0") : "";
};
const key = (s: unknown) => String(s ?? "").trim().toUpperCase();

type Gs1 = { gtin: string; status: string; level: string };

function loadGs1() {
  const wb = XLSX.readFile(path.join(process.cwd(), GS1_FILE));
  const rows = (n: string) => XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets[n], { defval: "", raw: false });
  const bySku = new Map<string, Map<string, Gs1>>();
  const byGtin = new Map<string, { sku: string; status: string }>();
  const add = (sku: string, g: Gs1) => {
    if (!sku || !g.gtin) return;
    const m = bySku.get(key(sku)) ?? new Map<string, Gs1>();
    const had = m.get(g.gtin);
    m.set(g.gtin, { gtin: g.gtin, status: g.status || had?.status || "", level: g.level || had?.level || "" });
    bySku.set(key(sku), m);
    if (!byGtin.has(g.gtin)) byGtin.set(g.gtin, { sku: sku.trim(), status: g.status });
  };
  for (const r of rows("All SKUs")) {
    if (r["GS1 barcode (matched)"]) add(r["GS1 SKU on it"], { gtin: norm(r["GS1 barcode (matched)"]), status: r["GS1 status"], level: "" });
    for (const part of String(r["GS1 barcodes under this SKU"]).split(";")) {
      const m = part.match(/(\d{8,14})\s*\[([^,\]]*),?\s*([^\]]*)\]/);
      if (m) add(r.SKU, { gtin: norm(m[1]), status: m[2].trim(), level: m[3].trim() });
    }
  }
  for (const r of rows("GS1 only")) add(r["GS1 SKU"], { gtin: norm(r["GS1 barcode"]), status: r["GS1 status"], level: r["Packaging level"] });
  return { bySku, byGtin };
}

async function main() {
  const { loadFmg, faireHitsBySku } = await import("../lib/marketplaceCompare");
  const { listFaireProductsRaw } = await import("../lib/faireInventory");
  const { listMarketTimeItems } = await import("../lib/markettimeInventory");

  const gs1 = loadGs1();
  const [fmg, mtItems, faireProducts] = await Promise.all([loadFmg(), listMarketTimeItems(), listFaireProductsRaw()]);
  const mt = new Map(mtItems.map((i) => [key(i.itemNumber), i as Record<string, unknown>]));
  const faire = faireHitsBySku(faireProducts);
  console.log(`Portal ${fmg.size} products, MarketTime ${mt.size} items, Faire ${faire.size} SKUs`);

  type Row = {
    sku: string; product: string; brand: string; portal: string; gs1: string; gs1Note: string;
    mt: string; faire: string; result: string; notes: string;
  };
  const out: Row[] = [];
  for (const [k, f] of [...fmg].sort((a, b) => a[1].part.localeCompare(b[1].part, "en", { numeric: true }))) {
    const portal = norm(f.upc);
    const notes: string[] = [];

    // GS1: what it has under this SKU; failing that, what it says about our barcode.
    const under = [...(gs1.bySku.get(k)?.values() ?? [])];
    const live = under.filter((g) => g.status !== "Archived");
    const pick = under.find((g) => g.gtin === portal) ?? live[0] ?? under[0];
    let gs1Gtin = pick?.gtin ?? "";
    let gs1Note = "";
    if (pick) {
      gs1Note = `Under this SKU (${pick.status || "status unknown"})`;
      const others = under.filter((g) => g.gtin !== pick.gtin);
      if (others.length) notes.push(`GS1 also has this SKU on ${others.map((g) => `${show(g.gtin)} [${g.status}]`).join(", ")}`);
    } else if (portal && gs1.byGtin.has(portal)) {
      const owner = gs1.byGtin.get(portal)!;
      gs1Gtin = portal;
      gs1Note = `Under GS1 SKU ${owner.sku} (${owner.status || "status unknown"})`;
      notes.push(`GS1 has the barcode but under SKU ${owner.sku}`);
    } else {
      gs1Note = portal ? "Not in GS1" : "Nothing in GS1 for this SKU";
    }

    const mtItem = mt.get(k);
    const mtGtin = mtItem ? norm(mtItem.upc1) : "";
    const hits = faire.get(k) ?? [];
    const faireGtin = hits.length ? norm(hits[0].variant.gtin) : "";
    const otherFaire = [...new Set(hits.slice(1).map((h) => norm(h.variant.gtin)))].filter((g) => g !== faireGtin);
    if (otherFaire.length) notes.push(`Another Faire listing of this SKU has ${otherFaire.map((g) => (g ? show(g) : "no GTIN")).join(", ")}`);

    // Verdict: every place that has the product should carry the portal's GTIN.
    const problems: string[] = [];
    if (!portal) problems.push("No GTIN in the portal");
    if (!gs1Gtin) problems.push(portal ? "Not in GS1" : "No GTIN in GS1");
    else if (portal && gs1Gtin !== portal) problems.push("GS1 differs");
    if (mtItem && !mtGtin) problems.push("Missing on MarketTime");
    else if (mtItem && portal && mtGtin !== portal) problems.push("MarketTime differs");
    if (hits.length && !faireGtin) problems.push("Missing on Faire");
    else if (hits.length && portal && faireGtin !== portal) problems.push("Faire differs");

    out.push({
      sku: f.part,
      product: f.name,
      brand: f.brand ?? "",
      portal: show(portal),
      gs1: show(gs1Gtin),
      gs1Note,
      mt: mtItem ? show(mtGtin) || "(blank)" : "Not listed",
      faire: hits.length ? show(faireGtin) || "(blank)" : "Not listed",
      result: problems.length ? problems.join("; ") : "All match",
      notes: notes.join(". "),
    });
  }

  /* ── Workbook ───────────────────────────────────────────────────────── */
  const wb = new ExcelJS.Workbook();
  const cols = [
    { header: "SKU", key: "sku", width: 16 },
    { header: "Product", key: "product", width: 52 },
    { header: "Brand", key: "brand", width: 20 },
    { header: "FMG Portal GTIN", key: "portal", width: 17 },
    { header: "GS1 GTIN", key: "gs1", width: 17 },
    { header: "MarketTime GTIN", key: "mt", width: 17 },
    { header: "Faire GTIN", key: "faire", width: 17 },
    { header: "Result", key: "result", width: 38 },
    { header: "Where GS1 has it", key: "gs1Note", width: 34 },
    { header: "Notes", key: "notes", width: 70 },
  ];
  const RED = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFDE2E2" } };
  const AMBER = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFFF2CC" } };
  const sheet = (name: string, rows: Row[]) => {
    const ws = wb.addWorksheet(name);
    ws.columns = cols;
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDEDED" } };
    ws.views = [{ state: "frozen", xSplit: 1, ySplit: 1 }];
    ws.autoFilter = { from: "A1", to: { row: 1, column: cols.length } };
    for (const r of rows) {
      const row = ws.addRow(r);
      for (const c of ["portal", "gs1", "mt", "faire"] as const) {
        const cell = row.getCell(c);
        cell.numFmt = "@";
        cell.font = { name: "Consolas", size: 10 };
        const v = String(r[c]);
        if (c === "portal") {
          if (!v) cell.fill = RED;
        } else if (v === "(blank)" || (c === "gs1" && !v)) cell.fill = AMBER;
        else if (v !== "Not listed" && r.portal && v !== r.portal) cell.fill = RED;
      }
      if (r.result !== "All match") row.getCell("result").font = { bold: true };
    }
    return ws;
  };

  const count = (test: (r: Row) => boolean) => out.filter(test).length;
  const sum = wb.addWorksheet("Summary");
  sum.columns = [{ width: 58 }, { width: 12 }];
  const line = (a: string, b: string | number = "", bold = false) => {
    const r = sum.addRow([a, b]);
    if (bold) r.font = { bold: true };
  };
  line("GTIN by SKU, for every product in the FMG Portal", "", true);
  line(`Portal, MarketTime and Faire read live on ${new Date().toLocaleDateString("en-CA")}. GS1 from "${GS1_FILE}".`);
  line("");
  line("Products in the FMG Portal", out.length, true);
  line("All match everywhere the product exists", count((r) => r.result === "All match"));
  line("Need attention", count((r) => r.result !== "All match"));
  line("");
  line("By place", "", true);
  line("Portal: no GTIN", count((r) => !r.portal));
  line("GS1: no GTIN for the SKU or its barcode", count((r) => !r.gs1));
  line("GS1: differs from the portal", count((r) => /GS1 differs/.test(r.result)));
  line("GS1: same barcode, but under a different SKU number", count((r) => /^Under GS1 SKU/.test(r.gs1Note)));
  line("MarketTime: listed", count((r) => r.mt !== "Not listed"));
  line("MarketTime: listed with no GTIN", count((r) => r.mt === "(blank)"));
  line("MarketTime: differs from the portal", count((r) => /MarketTime differs/.test(r.result)));
  line("Faire: listed", count((r) => r.faire !== "Not listed"));
  line("Faire: listed with no GTIN", count((r) => r.faire === "(blank)"));
  line("Faire: differs from the portal", count((r) => /Faire differs/.test(r.result)));
  line("");
  line("Colours", "", true);
  line("Red: differs from the portal's GTIN (or the portal has none)");
  line("Amber: the product is there but the GTIN is blank");
  sum.getCell("A21").fill = RED;
  sum.getCell("A22").fill = AMBER;

  sheet("Needs attention", out.filter((r) => r.result !== "All match"));
  sheet("All portal SKUs", out);

  const name = `GTIN by SKU ${new Date().toLocaleDateString("en-CA")}.xlsx`;
  await wb.xlsx.writeFile(path.join(process.cwd(), name));
  console.log(`Wrote ${name}: ${out.length} rows, ${count((r) => r.result !== "All match")} need attention`);
  const tally = new Map<string, number>();
  for (const r of out) tally.set(r.result, (tally.get(r.result) ?? 0) + 1);
  for (const [k2, n] of [...tally].sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(4), k2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
