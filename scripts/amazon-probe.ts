/**
 * Check Product Listing access without publishing or printing listing data.
 *   npx tsx scripts/amazon-probe.ts             first 20 listings
 *   npx tsx scripts/amazon-probe.ts --max 5     smaller sample
 * With FMG database credentials, also count matching finished-good SKUs locally.
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { listAmazonListings } from "../lib/amazonSpApi";

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--max" || !/^[1-9]\d*$/.test(args[1]))) {
    throw new Error("Usage: npx tsx scripts/amazon-probe.ts [--max positive-integer]");
  }

  const file = path.join(process.cwd(), ".env.local");
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }

  const { items, reported } = await listAmazonListings({ max: args.length ? Number(args[1]) : 20 });
  console.log("Listing summaries read:", items.length, "Total reported:", reported ?? "unknown");
  console.log("With a title:", items.filter((i) => i.summaries?.some((s) => s.itemName)).length);
  console.log("With a main image:", items.filter((i) => i.summaries?.some((s) => s.mainImage?.link)).length);

  if (!items.length || !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  const { supabaseServer } = await import("../lib/supabaseServer");
  const parts = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseServer.from("inventory_products")
      .select("part").eq("product_type", "FG").order("part").range(from, from + 999);
    if (error || !data) throw new Error("Could not read FMG product numbers.");
    for (const row of data) if (row.part) parts.add(row.part.trim().toUpperCase());
    if (data.length < 1000) break;
  }
  console.log("SKUs matching FMG part numbers:", items.filter((i) => parts.has(i.sku.trim().toUpperCase())).length);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : "Listing check failed.");
  process.exitCode = 1;
});
