/**
 * Phase 4 live test of the real image push and undo
 * (lib/marketplaceImagePush.ts), on the two listings no buyer sees:
 *
 *   npx tsx scripts/marketplace-image-push-test.ts            dry run: reads only
 *   npx tsx scripts/marketplace-image-push-test.ts --live     pushes, then undoes
 *   … --site markettime | faire                               one site only
 *
 * MarketTime item 160-00-04 (discontinued): set an FMG photo as the main
 * image, check it is showing, undo, check the original is back byte for byte.
 * Faire draft p_6yvgjv2js8: add an FMG photo, check the other photos kept
 * their ids, order and tags, undo, check the list is exactly as it started.
 * Both steps are logged in marketplace_push_log under the SKU "TEST …".
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

for (const line of readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const args = process.argv.slice(2);
const LIVE = args.includes("--live");
const ONLY = args.includes("--site") ? args[args.indexOf("--site") + 1] : undefined;
const USER = { id: "00000000-0000-0000-0000-000000000000", name: "write test" };

const ok = (label: string, pass: boolean, extra = "") => {
  console.log(`  ${pass ? "ok  " : "FAIL"} ${label}${extra ? `: ${extra}` : ""}`);
  return pass;
};
const hashOf = async (url: string) => createHash("sha256").update(Buffer.from(await (await fetch(url, { cache: "no-store" })).arrayBuffer())).digest("hex").slice(0, 16);

async function main() {
  const img = await import("../lib/marketplaceImagePush");
  const push = await import("../lib/marketplacePush");
  const { loadFmgPhotos } = await import("../lib/marketplacePhotos");
  const mt = await import("../lib/markettimeInventory");
  const fa = await import("../lib/faireInventory");
  console.log(LIVE ? "LIVE RUN: pushes a photo to each hidden listing, then undoes it." : "Dry run: reads only.");
  let photos = await loadFmgPhotos("160-00-04");
  if (!photos.length) photos = await loadFmgPhotos("110-01-02");
  const photo = photos.find((p) => p.type === "Front") ?? photos[0];
  if (!photo) throw new Error("FMG has no photo to test with");
  console.log(`  photo: ${photo.fileName}`);
  const results: string[] = [];

  if (!ONLY || ONLY === "markettime") {
    console.log("\n== MarketTime ==");
    try {
      const start = await mt.getMarketTimeItem(14806112);
      if (!start || start.discontinued !== true) throw new Error("the test item is missing or no longer discontinued, so it was left alone");
      const startUrl = String(start.primaryImageUrl ?? "");
      const startHash = startUrl ? await hashOf(startUrl) : "";
      console.log(`  item 160-00-04 · discontinued · main image ${startUrl.split("/").pop()} (${startHash})`);
      if (!LIVE) {
        console.log("  DRY RUN: nothing written");
        results.push("markettime: ready");
      } else {
        const pushed = await img.pushImage({ site: "markettime", sku: "TEST 160-00-04", assetId: "", user: USER, testTarget: { ref: { recordID: 14806112 }, photoUrl: photo.url } });
        const mid = await mt.getMarketTimeItem(14806112);
        let pass = ok("push logged and read back clean", pushed.status === "ok", pushed.detail ?? "");
        pass = ok("the main image is the FMG photo", (await hashOf(String(mid?.primaryImageUrl))) === (await hashOf(photo.url))) && pass;
        if (!pushed.log) throw new Error("the push wasn't logged; restore the image by hand from marketplace-backups");
        const undone = await push.undoPush(pushed.log.id, USER);
        const end = await mt.getMarketTimeItem(14806112);
        pass = ok("undo logged and read back clean", undone.status === "ok", undone.detail ?? "") && pass;
        pass = ok("the original main image is back, byte for byte", (await hashOf(String(end?.primaryImageUrl))) === startHash) && pass;
        const other = mt.unexpectedChanges(start, end!, ["primaryImageUrl", "additionalImageUrl", "hasImage"]);
        pass = ok("no other field on the item changed", other.length === 0, other.map((o) => o.field).join(", ")) && pass;
        results.push(`markettime: ${pass ? "PASSED" : "FAILED"}`);
      }
    } catch (e) {
      console.log(`  ERROR ${e instanceof Error ? e.message : String(e)}`);
      results.push("markettime: FAILED");
    }
  }

  if (!ONLY || ONLY === "faire") {
    console.log("\n== Faire ==");
    try {
      type Img = { id: string; sequence: number; tags?: string[] };
      const read = async () => {
        const p = await fa.getFaireProductRaw("p_6yvgjv2js8");
        const list = [...((p.images as Img[]) ?? [])].sort((a, b) => a.sequence - b.sequence);
        return { p, list, sig: list.map((i) => `${i.id}@${i.sequence}[${(i.tags ?? []).join(",")}]`).join(" ") };
      };
      const start = await read();
      if (start.p.lifecycle_state !== "DRAFT") throw new Error("the test product is no longer a draft, so it was left alone");
      const variantId = String((start.p.variants as { id: string }[])[0]?.id ?? "");
      console.log(`  draft "${start.p.name}" · ${start.list.length} photos`);
      if (!LIVE) {
        console.log("  DRY RUN: nothing written");
        results.push("faire: ready");
      } else {
        const pushed = await img.pushImage({ site: "faire", sku: "TEST p_6yvgjv2js8", assetId: "", user: USER, testTarget: { ref: { productId: "p_6yvgjv2js8", variantId }, photoUrl: photo.url } });
        const mid = await read();
        let pass = ok("push logged and read back clean", pushed.status === "ok", pushed.detail ?? "");
        pass = ok("one photo was added", mid.list.length === start.list.length + 1, `${mid.list.length} photos`) && pass;
        pass = ok("the other photos kept their ids, order and tags", mid.sig.startsWith(start.sig)) && pass;
        if (!pushed.log) throw new Error("the push wasn't logged; remove the added photo by hand on Faire");
        const undone = await push.undoPush(pushed.log.id, USER);
        const end = await read();
        pass = ok("undo logged and read back clean", undone.status === "ok", undone.detail ?? "") && pass;
        pass = ok("the photos are exactly as they started", end.sig === start.sig, end.sig === start.sig ? "" : `before ${start.sig} | after ${end.sig}`) && pass;
        results.push(`faire: ${pass ? "PASSED" : "FAILED"}`);
      }
    } catch (e) {
      console.log(`  ERROR ${e instanceof Error ? e.message : String(e)}`);
      results.push("faire: FAILED");
    }
  }
  console.log("\n" + results.join(" · "));
  if (results.some((r) => r.endsWith("FAILED"))) process.exitCode = 1;
}

void main();
