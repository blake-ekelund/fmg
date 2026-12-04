/**
 * What a push of every listed product would do, without sending anything:
 *
 *   npx tsx scripts/marketplace-push-dryrun.ts              totals per site and field
 *   npx tsx scripts/marketplace-push-dryrun.ts --detail     plus every blocked line and warning
 *   npx tsx scripts/marketplace-push-dryrun.ts --sku 110-01-02   one product's plan in full
 *
 * READS ONLY. It runs the same plan the page's preview uses
 * (lib/marketplacePush.ts buildAllPushPlans), so it is the way to see, before
 * anyone pushes, which products a site's limits would stop.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

for (const line of readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const args = process.argv.slice(2);
const DETAIL = args.includes("--detail");
const SKU = args.includes("--sku") ? (args[args.indexOf("--sku") + 1] ?? "").toUpperCase() : "";
const cut = (v: unknown) => {
  const s = typeof v === "number" ? `$${v.toFixed(2)}` : String(v ?? "(nothing)").replace(/\s+/g, " ");
  return s.length > 70 ? s.slice(0, 70) + "…" : s;
};

async function main() {
  const { buildAllPushPlans } = await import("../lib/marketplacePush");
  const { SITE_NAME, selectionProblem } = await import("../lib/marketplacePushRules");
  for (const site of ["markettime", "faire"] as const) {
    let plans;
    try {
      plans = await buildAllPushPlans(site);
    } catch (e) {
      console.log(`\n${SITE_NAME[site]}: couldn't be read: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    if (SKU) plans = plans.filter((p) => p.sku.toUpperCase() === SKU);
    console.log(`\n== ${SITE_NAME[site]}: ${plans.length} FMG products listed ==`);
    const tally = new Map<string, number>();
    const notes: string[] = [];
    let pushable = 0;
    let stopped = 0;
    for (const p of plans) {
      const changes = p.lines.filter((l) => l.action === "change").map((l) => l.field);
      if (changes.length) {
        pushable++;
        const stop = selectionProblem(p.lines, changes);
        if (stop) {
          stopped++;
          notes.push(`${p.sku}  all changes together: ${stop}`);
        }
      }
      for (const l of p.lines) {
        const key = `${l.label}: ${l.action}`;
        tally.set(key, (tally.get(key) ?? 0) + 1);
        if (l.action === "blocked") notes.push(`${p.sku}  BLOCKED ${l.label}: ${l.reason}`);
        if (l.warning) notes.push(`${p.sku}  WARNING ${l.label}: ${cut(l.from)} -> ${cut(l.to)}`);
        if (SKU) {
          console.log(`  ${l.label}: ${l.action}${l.limit ? `  [${l.limit}]` : ""}`);
          console.log(`     site: ${cut(l.from)}`);
          console.log(`     FMG:  ${cut(l.to)}`);
          if (l.reason) console.log(`     ${l.reason}`);
          if (l.warning) console.log(`     ${l.warning}`);
        }
      }
    }
    for (const [k, n] of [...tally].sort()) console.log(`  ${k.padEnd(30)} ${n}`);
    console.log(`  products with something to push: ${pushable}; of those, stopped as a whole: ${stopped}`);
    if (DETAIL || SKU) for (const n of notes) console.log("  " + n);
    else console.log(`  ${notes.length} blocked lines and warnings (add --detail to list them)`);
  }
}

void main();
