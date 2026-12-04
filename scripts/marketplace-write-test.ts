/**
 * Phase 2 of the marketplace-listings project: prove that we can change ONE
 * field on ONE listing on each site and that nothing else on the listing
 * moves, then put it back.
 *
 *   npx tsx scripts/marketplace-write-test.ts            dry run: reads only, prints the plan
 *   npx tsx scripts/marketplace-write-test.ts --live     does the writes
 *   … --live --keep                                      write the marker and LEAVE it, so you can
 *                                                        look at the listing in the site's own admin
 *   … --live --restore                                   take a kept marker off again
 *   … --site markettime | faire                          one site only
 *   … --mt-item 14806040   --faire-product p_xxx         pick the listing yourself
 *
 * What a live run does, per site:
 *   1. read the listing                       (the "before" copy)
 *   2. write the description with " [FMG write test]" on the end
 *   3. read it back: the description must be the new text, and every other
 *      field must equal the "before" copy
 *   4. write the original description back
 *   5. read it back: the whole listing must equal the "before" copy
 *
 * Default targets are listings no buyer sees: a discontinued MarketTime item
 * (else one hidden from the public catalog) and a DRAFT Faire product.
 * API keys come from .env.local and are never printed.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

for (const line of readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const LIVE = flag("live");
const KEEP = flag("keep");
const RESTORE = flag("restore");
const ONLY = value("site");
const MARK = " [FMG write test]";

type Rec = Record<string, unknown>;
const short = (v: unknown) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s && s.length > 90 ? s.slice(0, 90) + "…" : s;
};

/** Fields that differ between two reads, leaving out the ones named. */
function differences(before: Rec, after: Rec, ignore: string[]): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (ignore.includes(k)) continue;
    if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) out.push(`${k}: ${short(before[k])} -> ${short(after[k])}`);
  }
  return out;
}

function verdict(label: string, problems: string[]) {
  if (problems.length) {
    console.log(`  FAIL ${label}`);
    for (const p of problems) console.log(`       ${p}`);
  } else console.log(`  ok   ${label}`);
  return problems.length === 0;
}

async function markettime(): Promise<boolean> {
  const mt = await import("../lib/markettimeInventory");
  console.log("\n── MarketTime ─────────────────────────────────────────");
  if (!mt.markettimeInventoryConfigured()) {
    console.log("  not configured, skipped");
    return false;
  }
  const wanted = value("mt-item");
  let target: Awaited<ReturnType<typeof mt.getMarketTimeItem>> = null;
  if (wanted) target = await mt.getMarketTimeItem(Number(wanted));
  else {
    const all = (await mt.listAllMarketTimeItems()).filter((i) => i.recordDeleted !== true && typeof i.description === "string" && i.description);
    target = all.find((i) => i.discontinued === true) ?? all.find((i) => i.isPublic === false && /^TESTER/i.test(String(i.name))) ?? null;
  }
  if (!target) {
    console.log("  no suitable item found");
    return false;
  }
  const current = String(target.description ?? "");
  const marked = current.endsWith(MARK);
  const original = marked ? current.slice(0, -MARK.length) : current;
  console.log(`  item ${target.recordID} · ${target.itemNumber} · "${target.name}"`);
  console.log(`  discontinued=${target.discontinued} public=${target.isPublic} available=${target.isAvailable}`);
  // These change on any save and are not part of the listing's content.
  const noise = ["dateModified", "userModified", "updatedFields", "updatedItem"];
  if (RESTORE) {
    if (!marked) {
      console.log("  no test marker on the description: nothing to restore");
      return true;
    }
    console.log(`  restore: take "${MARK}" off the end of the description`);
    if (!LIVE) {
      console.log("  DRY RUN: nothing written");
      return true;
    }
    const kept = (await mt.getMarketTimeItem(target.recordID))!;
    await mt.putMarketTimeItem(kept, { description: original });
    const now = (await mt.getMarketTimeItem(target.recordID))!;
    const r1 = verdict("marker removed", now.description === original ? [] : [`description is ${short(now.description)}`]);
    const r2 = verdict("no other field changed", differences(kept, now, [...noise, "description"]));
    return r1 && r2;
  }
  if (marked) {
    console.log(`  the description already ends with "${MARK}" from a kept test: run with --live --restore first`);
    return false;
  }
  console.log(`  field: description (${original.length} characters) -> same text + "${MARK}"${KEEP ? " (kept, not restored)" : ""}`);
  if (!LIVE) {
    console.log("  DRY RUN: nothing written");
    return true;
  }
  const before = (await mt.getMarketTimeItem(target.recordID))!;
  await mt.putMarketTimeItem(before, { description: original + MARK });
  const mid = (await mt.getMarketTimeItem(target.recordID))!;
  const a = verdict("description took the new text", mid.description === original + MARK ? [] : [`description is ${short(mid.description)}`]);
  const b = verdict("no other field changed", differences(before, mid, [...noise, "description"]));
  if (KEEP) {
    console.log(`  KEPT: the marker is still on item ${target.itemNumber}. Look at it in MarketTime, then run:`);
    console.log(`        npx tsx scripts/marketplace-write-test.ts --live --restore --site markettime --mt-item ${target.recordID}`);
    return a && b;
  }
  await mt.putMarketTimeItem(mid, { description: original });
  const after = (await mt.getMarketTimeItem(target.recordID))!;
  const c = verdict("restored: listing equals the copy from before the test", differences(before, after, noise));
  return a && b && c;
}

async function faire(): Promise<boolean> {
  const fa = await import("../lib/faireInventory");
  console.log("\n── Faire ──────────────────────────────────────────────");
  if (!fa.faireInventoryConfigured()) {
    console.log("  not configured, skipped");
    return false;
  }
  let id = value("faire-product");
  if (!id) {
    const drafts = (await fa.listFaireProductsRaw()).filter((p) => p.lifecycle_state === "DRAFT" && typeof p.description === "string" && p.description);
    id = drafts.length ? String(drafts[0].id) : undefined;
  }
  if (!id) {
    console.log("  no draft product with a description found");
    return false;
  }
  const before = await fa.getFaireProductRaw(id);
  const current = String(before.description ?? "");
  const marked = current.endsWith(MARK);
  const original = marked ? current.slice(0, -MARK.length) : current;
  console.log(`  product ${id} · "${before.name}" · ${before.lifecycle_state}`);
  if (RESTORE) {
    if (!marked) {
      console.log("  no test marker on the description: nothing to restore");
      return true;
    }
    console.log(`  restore: take "${MARK}" off the end of the description`);
  } else if (marked) {
    console.log(`  the description already ends with "${MARK}" from a kept test: run with --live --restore first`);
    return false;
  } else console.log(`  field: description (${original.length} characters) -> same text + "${MARK}"${KEEP ? " (kept, not restored)" : ""}`);
  if (!LIVE) {
    console.log("  DRY RUN: nothing written");
    return true;
  }
  const noise = ["updated_at"];
  // Variants and images carry their own updated_at; compare them without it.
  const strip = (p: Rec): Rec => JSON.parse(JSON.stringify(p, (k, v) => (k === "updated_at" ? undefined : v)));
  // Faire's reads lag its writes by a few seconds (the first live run read the
  // old text straight after a successful PATCH), so wait for the read to catch up.
  const readUntil = async (want: string): Promise<Rec> => {
    let p = await fa.getFaireProductRaw(id!);
    for (let i = 0; i < 10 && p.description !== want; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      p = await fa.getFaireProductRaw(id!);
    }
    return p;
  };
  if (RESTORE) {
    await fa.patchFaireProduct(id, { description: original });
    const now = await readUntil(original);
    const r1 = verdict("marker removed", now.description === original ? [] : [`description is ${short(now.description)}`]);
    const r2 = verdict("no other field changed", differences(strip(before), strip(now), [...noise, "description"]));
    return r1 && r2;
  }
  await fa.patchFaireProduct(id, { description: original + MARK });
  const mid = await readUntil(original + MARK);
  const a = verdict("description took the new text", mid.description === original + MARK ? [] : [`description is ${short(mid.description)}`]);
  const b = verdict("no other field changed", differences(strip(before), strip(mid), [...noise, "description"]));
  if (KEEP) {
    console.log(`  KEPT: the marker is still on product ${id}. Look at it in Faire, then run:`);
    console.log(`        npx tsx scripts/marketplace-write-test.ts --live --restore --site faire --faire-product ${id}`);
    return a && b;
  }
  await fa.patchFaireProduct(id, { description: original });
  const after = await readUntil(original);
  const c = verdict("restored: listing equals the copy from before the test", differences(strip(before), strip(after), noise));
  return a && b && c;
}

async function main() {
  if (KEEP && RESTORE) {
    console.log("Use --keep or --restore, not both.");
    process.exitCode = 1;
    return;
  }
  console.log(
    !LIVE
      ? "Dry run: reads only."
      : RESTORE
        ? "LIVE RUN: this takes a kept test marker off."
        : KEEP
          ? "LIVE RUN: this writes the marker and LEAVES it until you run --restore."
          : "LIVE RUN: this writes to the sites, then puts the text back.",
  );
  const results: [string, boolean][] = [];
  for (const [name, job] of [["markettime", markettime], ["faire", faire]] as const) {
    if (ONLY && ONLY !== name) continue;
    try {
      results.push([name, await job()]);
    } catch (e) {
      console.log(`  ERROR ${e instanceof Error ? e.message : String(e)}`);
      results.push([name, false]);
    }
  }
  console.log("\n" + results.map(([n, ok]) => `${n}: ${ok ? (LIVE ? "PASSED" : "ready") : "FAILED"}`).join(" · "));
  if (results.some(([, ok]) => !ok)) process.exitCode = 1;
}

void main();
