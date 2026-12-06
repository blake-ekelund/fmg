/**
 * Live test of setting a Faire listing's whole photo list
 * (lib/marketplaceImageSet.ts), on the hidden draft p_6yvgjv2js8 only.
 *
 *   npx tsx scripts/marketplace-image-set-test.ts                 dry run: reads only
 *   npx tsx scripts/marketplace-image-set-test.ts --live          the Faire test below
 *   npx tsx scripts/marketplace-image-set-test.ts --mt --live
 *        setting MarketTime's photos (lib/marketplaceImageSetMt.ts) on the
 *        hidden item 160-00-04: set the main image and extras to FMG photos
 *        (replacing what is there and adding one more), check each landed in
 *        its place byte for byte, then undo and check everything is back.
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
const MT = args.includes("--mt");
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

async function markettimeTest() {
  const RECORD = 14806112;
  const mt = await import("../lib/markettimeInventory");
  const set = await import("../lib/marketplaceImageSetMt");
  const { download } = await import("../lib/marketplaceImagePush");
  const { loadFmgPhotos } = await import("../lib/marketplacePhotos");
  const { supabaseServer } = await import("../lib/supabaseServer");

  const read = async () => {
    const item = await mt.getMarketTimeItem(RECORD);
    if (!item || item.discontinued !== true) throw new Error("the test item is missing or no longer discontinued, so it was left alone");
    const names = (await mt.getMarketTimeItemImages(RECORD)).extras;
    const urls = [String(item.primaryImageUrl ?? ""), ...names.map((n) => mt.markettimeImageUrl(item, n))];
    return Promise.all(urls.map((u) => download(u).then((f) => f.hash, () => "")));
  };
  const start = await read();
  console.log(`  item 160-00-04 · discontinued · main image and ${start.length - 1} extra`);
  const photos = [...(await loadFmgPhotos("110-01-02")), ...(await loadFmgPhotos("100-00-01")), ...(await loadFmgPhotos("110-00-04"))];
  // One more than is there now, so the set replaces every image and adds one.
  const want = start.length + 1;
  if (want > 7) throw new Error("the test item is already full (6 extra images)");
  const picked: { url: string; hash: string }[] = [];
  for (const p of photos) {
    if (picked.length === want) break;
    const hash = (await download(p.url)).hash;
    if (!picked.some((x) => x.hash === hash) && !start.includes(hash)) picked.push({ url: p.url, hash });
  }
  if (picked.length < want) throw new Error(`FMG has no ${want} different photos to test with`);
  console.log(`  plan: set ${want} photos (replace ${start.length}, add 1), check, then undo and check`);
  if (!LIVE) return console.log("  DRY RUN: nothing written");

  let pass = true;
  const done = await set.setMarketTimePhotos({ sku: "TEST 160-00-04", use: [], user: USER, testTarget: { recordID: RECORD, photoUrls: picked.map((p) => p.url) } });
  pass = ok("1. the set went through clean", done.status === "ok", done.detail ?? "") && pass;
  const mid = await read();
  pass = ok(`1. MarketTime holds ${want} images`, mid.length === want, `${mid.length}`) && pass;
  pass = ok("1. each is the FMG photo for its place, byte for byte", mid.join() === picked.map((p) => p.hash).join()) && pass;

  const { data } = await supabaseServer.from("marketplace_push_log").select("*").eq("id", done.log?.id ?? "").single();
  if (!data) throw new Error("the log row for the set is missing, so it can't be undone from here");
  const undone = await set.undoMarketTimePhotoSet(data as never, USER);
  pass = ok("2. the undo went through clean", undone.status === "ok", undone.detail ?? "") && pass;
  const end = await read();
  pass = ok("2. the same number of images as at the start", end.length === start.length, `${end.length}`) && pass;
  pass = ok("2. every image is the original, byte for byte", end.join() === start.join()) && pass;
  console.log(`\nmarkettime photos: ${pass ? "PASSED" : "FAILED"}`);
  if (!pass) process.exitCode = 1;
}

async function main() {
  console.log(LIVE ? "LIVE RUN on the hidden test listing." : "Dry run: reads only.");
  console.log(MT ? "\n== MarketTime photos ==" : "\n== Faire photo list ==");
  await (MT ? markettimeTest() : faireTest());
}

main().catch((e) => {
  console.log(`  ERROR ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
});
