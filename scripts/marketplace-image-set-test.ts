/**
 * Live test of setting a Faire listing's whole photo list
 * (lib/marketplaceImageSet.ts), on the hidden draft p_6yvgjv2js8 only.
 *
 *   npx tsx scripts/marketplace-image-set-test.ts                 dry run: reads only
 *   npx tsx scripts/marketplace-image-set-test.ts --live          the Faire test below
 *   npx tsx scripts/marketplace-image-set-test.ts --mt-extras --live
 *        an experiment on the hidden MarketTime item 160-00-04: can an extra
 *        image be added and removed by sending the item back with
 *        additionalImageUrl changed? (Nothing in FMG relies on this yet.)
 *
 * The Faire test:
 *   1. Set the photos to: two FMG photos, then three of the draft's own photos
 *      (kept). The draft's other photos must be removed.
 *      Checked: order is FMG, FMG, kept, kept, kept; the first is the hero;
 *      the kept ones kept their ids; the rest are gone.
 *   2. Set again with the two FMG photos swapped out for one: the FMG photo
 *      already there must be REUSED (same id), not uploaded again.
 *   3. Undo both, newest first. Checked: the same number of photos as at the
 *      start, the same tags in the same order, and the photos that were never
 *      removed back under their original ids in their original places.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

for (const line of readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const args = process.argv.slice(2);
const LIVE = args.includes("--live");
const MT_EXTRAS = args.includes("--mt-extras");
const USER = { id: "00000000-0000-0000-0000-000000000000", name: "write test" };
const PRODUCT = "p_6yvgjv2js8";
const LABEL = "TEST p_6yvgjv2js8";

type Img = { id: string; url: string; sequence: number; tags?: string[] };
const ok = (label: string, pass: boolean, extra = "") => {
  console.log(`  ${pass ? "ok  " : "FAIL"} ${label}${extra ? `: ${extra}` : ""}`);
  return pass;
};

async function faireTest() {
  const set = await import("../lib/marketplaceImageSet");
  const push = await import("../lib/marketplacePush");
  const { loadFmgPhotos } = await import("../lib/marketplacePhotos");
  const fa = await import("../lib/faireInventory");

  const read = async () => {
    const p = await fa.getFaireProductRaw(PRODUCT);
    return { p, list: [...((p.images as Img[]) ?? [])].sort((a, b) => a.sequence - b.sequence) };
  };
  const start = await read();
  if (start.p.lifecycle_state !== "DRAFT") throw new Error("the test product is no longer a draft, so it was left alone");
  const variantId = String((start.p.variants as { id: string }[])[0]?.id ?? "");
  let photos = await loadFmgPhotos("100-00-01");
  if (photos.length < 2) photos = await loadFmgPhotos("110-01-02");
  if (photos.length < 2) throw new Error("FMG has no two photos to test with");
  const [a, b] = photos;
  console.log(`  draft "${start.p.name}" · ${start.list.length} photos · tags ${start.list.map((i) => (i.tags ?? []).join("+") || "-").join(", ")}`);
  console.log(`  FMG photos: ${a.fileName}, ${b.fileName}`);
  if (start.list.length < 5) throw new Error("the draft needs at least 5 photos for this test");
  const keep = [start.list[1], start.list[3], start.list[4]];
  console.log(`  would keep photos 2, 4 and 5 and remove the other ${start.list.length - 3}`);
  if (!LIVE) return console.log("  DRY RUN: nothing written");

  const ref = { productId: PRODUCT, variantId };
  let pass = true;
  const done: string[] = [];
  try {
    // 1. FMG first, kept after, the rest removed.
    const one = await set.setFairePhotos({ sku: LABEL, use: [], keep: keep.map((i) => i.id), user: USER, testTarget: { ref, photoUrls: [a.url, b.url] } });
    if (one.log) done.push(one.log.id);
    const mid = await read();
    pass = ok("1. set logged and read back clean", one.status === "ok", one.detail ?? "") && pass;
    pass = ok("1. five photos: two new, then the three kept, in order", mid.list.length === 5 && mid.list.slice(2).map((i) => i.id).join() === keep.map((i) => i.id).join(), mid.list.map((i) => i.id).join(" ")) && pass;
    pass = ok("1. the new ones are new, the first is the hero", !start.list.some((i) => i.id === mid.list[0].id || i.id === mid.list[1].id) && (mid.list[0].tags ?? []).includes("Hero") && mid.list.slice(1).every((i) => !(i.tags ?? []).includes("Hero"))) && pass;
    pass = ok("1. the others are gone", !mid.list.some((i) => start.list.some((s) => s.id === i.id) && !keep.some((k) => k.id === i.id))) && pass;

    // 2. A photo FMG already put there is reused, not uploaded again.
    const two = await set.setFairePhotos({ sku: LABEL, use: [], keep: [keep[0].id], user: USER, testTarget: { ref, photoUrls: [b.url] } });
    if (two.log) done.push(two.log.id);
    const mid2 = await read();
    pass = ok("2. second set logged and read back clean", two.status === "ok", two.detail ?? "") && pass;
    pass = ok("2. the FMG photo already there was reused, then the kept one", mid2.list.map((i) => i.id).join() === [mid.list[1].id, keep[0].id].join(), mid2.list.map((i) => i.id).join(" ")) && pass;
  } finally {
    // 3. Put it all back, newest first.
    for (const id of done.reverse()) {
      try {
        const undone = await push.undoPush(id, USER);
        pass = ok("3. undo logged and read back clean", undone.status === "ok", undone.detail ?? "") && pass;
      } catch (e) {
        pass = ok("3. undo", false, e instanceof Error ? e.message : String(e));
      }
    }
    const end = await read();
    // Faire files a main photo under "Hero" and sometimes "Product" too; what matters is which one is the hero.
    const tags = (l: Img[]) => l.map((i) => ((i.tags ?? []).includes("Hero") ? "Hero" : "Product")).join(",");
    pass = ok("3. the same number of photos, with the same tags in order", end.list.length === start.list.length && tags(end.list) === tags(start.list), `${end.list.length} photos · ${tags(end.list)}`) && pass;
    pass = ok("3. the photo that was never removed is back in its place under its own id", end.list[1]?.id === start.list[1].id) && pass;
  }
  console.log(`\nfaire photo list: ${pass ? "PASSED" : "FAILED"}`);
  if (!pass) process.exitCode = 1;
}

async function mtExtras() {
  const mt = await import("../lib/markettimeInventory");
  const item = await mt.getMarketTimeItem(14806112);
  if (!item || item.discontinued !== true) throw new Error("the test item is missing or no longer discontinued, so it was left alone");
  const main = String(item.primaryImageUrl ?? "");
  const extras = Array.isArray(item.additionalImageUrl) ? item.additionalImageUrl : [];
  console.log(`  item 160-00-04 · discontinued · main ${main.split("/").pop()} · ${extras.length} extra images`);
  if (!main) throw new Error("the item has no main image to reuse as an extra");
  if (extras.length) throw new Error("the item already has extra images; this experiment expects none");
  if (!LIVE) return console.log("  DRY RUN: nothing written");
  const extrasOf = async () => {
    const now = await mt.getMarketTimeItem(14806112);
    return Array.isArray(now?.additionalImageUrl) ? (now!.additionalImageUrl as unknown[]) : [];
  };
  try {
    await mt.putMarketTimeItem(item, { additionalImageUrl: [main] });
    await new Promise((r) => setTimeout(r, 4000));
    const added = await extrasOf();
    ok("an extra image can be ADDED by sending the item back", added.length === 1, JSON.stringify(added).slice(0, 160));
  } catch (e) {
    ok("an extra image can be ADDED by sending the item back", false, e instanceof Error ? e.message : String(e));
  } finally {
    const now = await mt.getMarketTimeItem(14806112);
    if (now && Array.isArray(now.additionalImageUrl) && now.additionalImageUrl.length) {
      await mt.putMarketTimeItem(now, { additionalImageUrl: [] }).catch((e) => console.log(`  remove failed: ${e instanceof Error ? e.message : e}`));
      await new Promise((r) => setTimeout(r, 4000));
      ok("…and REMOVED the same way", (await extrasOf()).length === 0);
    }
    const end = await mt.getMarketTimeItem(14806112);
    ok("the main image is untouched", String(end?.primaryImageUrl ?? "") === main);
  }
}

async function main() {
  console.log(LIVE ? "LIVE RUN on the hidden test listing." : "Dry run: reads only.");
  console.log(MT_EXTRAS ? "\n== MarketTime extra images (experiment) ==" : "\n== Faire photo list ==");
  await (MT_EXTRAS ? mtExtras() : faireTest());
}

main().catch((e) => {
  console.log(`  ERROR ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
});
