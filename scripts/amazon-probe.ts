/**
 * Phase 1 of the Amazon listings project: is the connection working, and how do
 * Amazon's listings line up with FMG's products? READ-ONLY: nothing is written
 * to Amazon or to FMG.
 *
 *   npx tsx scripts/amazon-probe.ts                 sign in, read listings, match to FMG, list settlements
 *   npx tsx scripts/amazon-probe.ts --max 20        only the first listings (quick check)
 *   npx tsx scripts/amazon-probe.ts --raw           also print the first listing in full (to see Amazon's field names)
 *   npx tsx scripts/amazon-probe.ts --settlement    also download the newest settlement and run it through our parser
 *
 * Keys come from .env.local and are never printed.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

for (const line of readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const max = args.includes("--max") ? Number(args[args.indexOf("--max") + 1]) : undefined;

async function main() {
  const amazon = await import("../lib/amazonSpApi");
  const missing = amazon.amazonMissingEnv();
  if (missing.length) {
    console.log(`Amazon isn't connected yet. Add to .env.local (and Vercel):\n  ${missing.join("\n  ")}`);
    process.exit(1);
  }

  /* Listings */
  console.log("Reading Amazon listings…");
  const { items, reported } = await amazon.listAmazonListings({ max });
  console.log(`  ${items.length} listings read (Amazon reports ${reported ?? "?"} in total).`);
  if (flag("raw") && items[0]) console.log(JSON.stringify(items[0], null, 2));

  const attrNames = new Map<string, number>();
  const types = new Map<string, number>();
  let active = 0;
  for (const it of items) {
    for (const k of Object.keys(it.attributes ?? {})) attrNames.set(k, (attrNames.get(k) ?? 0) + 1);
    const s = it.summaries?.[0];
    types.set(s?.productType ?? "(none)", (types.get(s?.productType ?? "(none)") ?? 0) + 1);
    if (s?.status?.includes("BUYABLE")) active++;
  }
  console.log(`  ${active} buyable, ${items.length - active} not.`);
  console.log(`  Product types: ${[...types].map(([k, n]) => `${k} ×${n}`).join(", ")}`);
  console.log(`  Attributes seen: ${[...attrNames].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}(${n})`).join(" ")}`);

  /* Match to FMG: seller SKU = part number first, then UPC. */
  const { loadFmg } = await import("../lib/marketplaceCompare");
  const fmg = await loadFmg();
  const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const byUpc = new Map<string, string>();
  for (const f of fmg.values()) if (digits(f.upc)) byUpc.set(digits(f.upc), f.part);

  let bySku = 0;
  let byCode = 0;
  const unmatched: string[] = [];
  for (const it of items) {
    if (fmg.has(it.sku.trim().toUpperCase())) {
      bySku++;
      continue;
    }
    const codes = (it.attributes?.externally_assigned_product_identifier ?? []).map((a) => digits(a.value));
    const hit = codes.map((c) => byUpc.get(c)).find(Boolean);
    if (hit) byCode++;
    else unmatched.push(`${it.sku}  ${it.summaries?.[0]?.asin ?? ""}  ${it.summaries?.[0]?.itemName ?? ""}`.slice(0, 110));
  }
  console.log(`\nMatched to FMG: ${bySku} by SKU = part number, ${byCode} more by UPC. Unmatched: ${unmatched.length}.`);
  for (const u of unmatched.slice(0, 40)) console.log(`  ${u}`);
  if (unmatched.length > 40) console.log(`  … and ${unmatched.length - 40} more`);

  /* Settlements */
  console.log("\nReading settlement reports (last 90 days)…");
  try {
    const reports = await amazon.listSettlementReports();
    console.log(`  ${reports.length} found.`);
    for (const r of reports) console.log(`  ${r.dataStartTime?.slice(0, 10)} → ${r.dataEndTime?.slice(0, 10)}  report ${r.reportId}`);
    if (flag("settlement") && reports[0]?.reportDocumentId) {
      const { parseSettlementReport } = await import("../lib/amazonSettlement");
      const je = parseSettlementReport(await amazon.downloadAmazonReport(reports[0].reportDocumentId));
      console.log(`  Newest parsed: settlement ${je.settlementId}, ${je.startDate} → ${je.endDate}, total ${je.total}, reconciles: ${je.reconciles}`);
    }
  } catch (e) {
    console.log(`  Couldn't read them: ${e instanceof Error ? e.message : e}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
