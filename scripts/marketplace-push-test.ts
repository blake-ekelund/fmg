/**
 * Phase 3 live test: push a description AND both prices to one hidden listing
 * on each site, through the real log, write and read-back, then undo it
 * through the real undo.
 *
 *   npx tsx scripts/marketplace-push-test.ts            dry run: reads only
 *   npx tsx scripts/marketplace-push-test.ts --live     pushes, then undoes
 *   … --site markettime | faire                         one site only
 *   … --upc                                             MarketTime's UPC instead (one digit changed, then undone)
 *
 * The listings are the two from phase 2 that no buyer sees: MarketTime item
 * 160-00-04 (discontinued) and the Faire draft p_6yvgjv2js8. The test adds
 * " [FMG push test]" to the description and one cent to each price, checks the
 * listing holds them and nothing else moved, then undoes and checks the
 * listing is back where it started. Both steps are written to
 * marketplace_push_log under the SKU "TEST …".
 */
import { readFileSync } from "node:fs";
import path from "node:path";

for (const line of readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const args = process.argv.slice(2);
const LIVE = args.includes("--live");
const ONLY = args.includes("--site") ? args[args.indexOf("--site") + 1] : undefined;
const UPC = args.includes("--upc");
const MARK = " [FMG push test]";

const TARGETS = [
  { site: "markettime" as const, ref: { recordID: 14806112 }, label: "TEST 160-00-04", safe: (status: string, raw: string) => /discontinued/i.test(raw) || status !== "Available" },
  { site: "faire" as const, ref: { productId: "p_6yvgjv2js8", variantId: "" }, label: "TEST p_6yvgjv2js8", safe: (status: string) => status === "Draft" },
];

const money = (v: number | null) => (v === null ? "(none)" : `$${v.toFixed(2)}`);
const ok = (label: string, pass: boolean, extra = "") => {
  console.log(`  ${pass ? "ok  " : "FAIL"} ${label}${extra ? `: ${extra}` : ""}`);
  return pass;
};

async function main() {
  const push = await import("../lib/marketplacePush");
  const { SITE_NAME } = await import("../lib/marketplacePushRules");
  const fa = await import("../lib/faireInventory");
  const mt = await import("../lib/markettimeInventory");
  console.log(LIVE ? "LIVE RUN: pushes to the two hidden listings, then undoes it." : "Dry run: reads only.");
  const results: string[] = [];

  for (const t of TARGETS) {
    if (ONLY && ONLY !== t.site) continue;
    if (UPC && t.site !== "markettime") continue;
    console.log(`\n== ${SITE_NAME[t.site]} ==`);
    try {
      let ref: Parameters<typeof push.readListingByRef>[1] = t.ref;
      let hidden = "";
      if (t.site === "faire") {
        const p = await fa.getFaireProductRaw("p_6yvgjv2js8");
        const v = (p.variants as { id: string }[])[0];
        if (!v) throw new Error("the draft has no variant");
        ref = { productId: "p_6yvgjv2js8", variantId: v.id };
      } else {
        const item = await mt.getMarketTimeItem(14806112);
        hidden = item?.discontinued === true ? "discontinued" : "";
      }
      const start = await push.readListingByRef(t.site, ref);
      console.log(`  "${start.title}" · ${start.status}${hidden ? ` · ${hidden}` : ""}`);
      console.log(`  description ${start.now.description.length} characters · wholesale ${money(start.now.wholesale)} · retail ${money(start.now.retail)} · price regions ${start.now.priceRegions}`);
      if (!t.safe(start.status, hidden)) throw new Error("this listing is no longer hidden from buyers, so it was left alone");
      if (start.now.description.endsWith(MARK)) throw new Error("a test marker is already on it from an unfinished run");
      if (start.now.wholesale === null || start.now.retail === null) throw new Error("it has no prices to test with");

      if (UPC) {
        const from = start.now.upc ?? "";
        // Same barcode with its last digit moved by one; a made-up one if the item has none.
        const to = /^\d{8,14}$/.test(from) ? from.slice(0, -1) + String((Number(from.slice(-1)) + 1) % 10) : "000000000017";
        console.log(`  UPC now "${from}" · push: "${to}"`);
        if (!LIVE) {
          console.log("  DRY RUN: nothing written");
          results.push(`${t.site}: ready`);
          continue;
        }
        const pushed = await push.pushTestChanges(t.site, ref, t.label, [{ field: "upc", label: "UPC", kind: "text", from: from || null, to }]);
        const mid = await push.readListingByRef(t.site, ref);
        let pass = ok("push logged and read back clean", pushed.status === "ok", pushed.detail ?? "");
        pass = ok("UPC holds the new value", mid.now.upc === to, mid.now.upc) && pass;
        pass = ok("description and prices didn't move", mid.now.description === start.now.description && mid.now.wholesale === start.now.wholesale && mid.now.retail === start.now.retail) && pass;
        if (!pushed.log) throw new Error("the push wasn't logged, so it can't be undone by the script; restore by hand");
        const undone = await push.undoPush(pushed.log.id, { id: "00000000-0000-0000-0000-000000000000", name: "write test" });
        const end = await push.readListingByRef(t.site, ref);
        pass = ok("undo logged and read back clean", undone.status === "ok", undone.detail ?? "") && pass;
        pass = ok("UPC is the original", (end.now.upc ?? "") === from, end.now.upc) && pass;
        results.push(`${t.site} UPC: ${pass ? "PASSED" : "FAILED"}`);
        continue;
      }

      const cent = (v: number) => Math.round(v * 100 + 1) / 100;
      const changes = [
        { field: "description" as const, label: "Description", kind: "text" as const, from: start.now.description, to: start.now.description + MARK },
        { field: "wholesale" as const, label: "Wholesale price", kind: "money" as const, from: start.now.wholesale, to: cent(start.now.wholesale) },
        { field: "retail" as const, label: "Retail price", kind: "money" as const, from: start.now.retail, to: cent(start.now.retail) },
      ];
      console.log(`  push: description + "${MARK}", wholesale ${money(Number(changes[1].to))}, retail ${money(Number(changes[2].to))}`);
      if (!LIVE) {
        console.log("  DRY RUN: nothing written");
        results.push(`${t.site}: ready`);
        continue;
      }

      const pushed = await push.pushTestChanges(t.site, ref, t.label, changes);
      const mid = await push.readListingByRef(t.site, ref);
      let pass = ok("push logged and read back clean", pushed.status === "ok", pushed.detail ?? "");
      pass = ok("description holds the new text", mid.now.description === changes[0].to) && pass;
      pass = ok("wholesale holds the new price", mid.now.wholesale === changes[1].to, money(mid.now.wholesale)) && pass;
      pass = ok("retail holds the new price", mid.now.retail === changes[2].to, money(mid.now.retail)) && pass;

      if (!pushed.log) throw new Error("the push wasn't logged, so it can't be undone by the script; restore by hand");
      const undone = await push.undoPush(pushed.log.id, { id: "00000000-0000-0000-0000-000000000000", name: "write test" });
      const end = await push.readListingByRef(t.site, ref);
      pass = ok("undo logged and read back clean", undone.status === "ok", undone.detail ?? "") && pass;
      pass = ok("description is the original", end.now.description === start.now.description) && pass;
      pass = ok("wholesale is the original", end.now.wholesale === start.now.wholesale, money(end.now.wholesale)) && pass;
      pass = ok("retail is the original", end.now.retail === start.now.retail, money(end.now.retail)) && pass;
      results.push(`${t.site}: ${pass ? "PASSED" : "FAILED"}`);
    } catch (e) {
      console.log(`  ERROR ${e instanceof Error ? e.message : String(e)}`);
      results.push(`${t.site}: FAILED`);
    }
  }
  console.log("\n" + results.join(" · "));
  if (results.some((r) => r.endsWith("FAILED"))) process.exitCode = 1;
}

void main();
