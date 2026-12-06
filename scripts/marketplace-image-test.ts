/**
 * Phase 4 write test: find out, on the two listings no buyer sees, exactly how
 * each site behaves when it is given an image, before anything is built on it.
 * Neither site documents this.
 *
 *   npx tsx scripts/marketplace-image-test.ts            dry run: reads only, prints the plan
 *   npx tsx scripts/marketplace-image-test.ts --live     runs it
 *   … --site markettime | faire                          one site only
 *
 * Before any write the listing's current images are downloaded and saved to
 * FMG's storage (media-kit/marketplace-backups/…), so the originals can be put
 * back even if a site overwrites its own copy.
 *
 * MarketTime (item 160-00-04, discontinued), three questions:
 *   A. does imageNumber 1 ADD an extra image and leave the main one alone?
 *   B. can that extra image be taken off again (recordDeleted)?
 *   C. does imageNumber 0 REPLACE the main image, and can the saved original
 *      be sent back to restore it?
 *
 * Faire (draft p_6yvgjv2js8, 8 images), two questions:
 *   A. sending the product's whole image list plus one new URL: does it add
 *      one and leave the others (ids, order) alone?
 *   B. does DELETE /products/{id}/images/{image_id} remove just that one?
 *
 * The test image is one of FMG's own product photos.
 *
 * What the first live run (2026-12-04) found:
 *   MarketTime  imageNumber 0 replaces the main image within seconds, at a new
 *               address, and sending the saved original back restores it byte
 *               for byte. imageNumber 1 was accepted (200, no validation
 *               errors) but no extra image appeared within a minute or later:
 *               extra images do NOT work through this endpoint as sent.
 *               WRONG (found 2026-12-06): the extra image DID land
 *               (160-00-04_1.jpg). GET /items/{id} never reports extra images
 *               (additionalImageUrl is null there even for items that have
 *               them); only GET /items/images/{id} does. This script now reads
 *               extras from that endpoint, and adds into the next free slot.
 *   Faire       the list plus one new URL adds one image at the end and keeps
 *               the others' ids and order; DELETE removes just that one. But
 *               an image sent without its tags has its tags cleared (Hero,
 *               Product), so tags must always be sent back. They are an input:
 *               sending them again restored them.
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
const MT_RECORD = 14806112;
const MT_ITEM = "160-00-04";
const FAIRE_PRODUCT = "p_6yvgjv2js8";
const STAMP = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);

type Rec = Record<string, unknown>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const say = (label: string, pass: boolean | null, extra = "") => {
  console.log(`  ${pass === null ? "note" : pass ? "ok  " : "FAIL"} ${label}${extra ? `: ${extra}` : ""}`);
  return pass !== false;
};

async function bytes(url: string): Promise<{ buf: Buffer; hash: string; type: string }> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`couldn't download ${url} (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  return { buf, hash: createHash("sha256").update(buf).digest("hex").slice(0, 16), type: res.headers.get("content-type") ?? "image/jpeg" };
}

async function main() {
  const { supabaseServer } = await import("../lib/supabaseServer");
  const { loadFmgPhotos } = await import("../lib/marketplacePhotos");
  const mt = await import("../lib/markettimeInventory");
  const { markettimeIdentity } = await import("../lib/markettime");
  const fa = await import("../lib/faireInventory");
  console.log(LIVE ? "LIVE RUN: writes images to the two hidden listings, then puts them back." : "Dry run: reads only.");

  // The image to send: an FMG front photo (this product's if it has one).
  let photos = await loadFmgPhotos(MT_ITEM);
  if (!photos.length) photos = await loadFmgPhotos("110-01-02");
  const test = photos.find((p) => p.type === "Front") ?? photos[0];
  if (!test) throw new Error("FMG has no photo to test with");
  const testBytes = await bytes(test.url);
  console.log(`  test image: ${test.fileName} (${Math.round(testBytes.buf.length / 1024)} KB, ${testBytes.type})`);

  /** Save a copy of a site's image in FMG's storage; returns its public URL. */
  const backup = async (site: string, name: string, url: string): Promise<string> => {
    const b = await bytes(url);
    const ext = b.type.includes("png") ? "png" : "jpg";
    const key = `marketplace-backups/${site}/${STAMP}-${name}.${ext}`;
    const up = await supabaseServer.storage.from("media-kit").upload(key, b.buf, { contentType: b.type, upsert: true });
    if (up.error) throw new Error(`backup failed: ${up.error.message}`);
    return supabaseServer.storage.from("media-kit").getPublicUrl(key).data.publicUrl;
  };

  const results: string[] = [];

  if (!ONLY || ONLY === "markettime") {
    console.log("\n== MarketTime ==");
    try {
      const id = markettimeIdentity();
      if (!id) throw new Error("MarketTime isn't connected");
      const put = async (rows: Rec[]) => {
        const res = await fetch(`https://publicapi.markettime.com/mtpublic/api/v1/${encodeURIComponent(id.who)}/bulk-import/itemImage`, {
          method: "PUT",
          headers: { "x-api-key": id.key, Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify(rows),
        });
        const text = await res.text();
        console.log(`       MarketTime answered ${res.status}: ${text.replace(/\s+/g, " ").slice(0, 260)}`);
        return res.ok;
      };
      const read = async () => {
        const item = await mt.getMarketTimeItem(MT_RECORD);
        if (!item) throw new Error("the test item is gone");
        // Extra images are only reported by the images endpoint, as file names.
        const res = await fetch(`https://publicapi.markettime.com/mtpublic/api/v1/${encodeURIComponent(id.who)}/items/images/${MT_RECORD}`, {
          cache: "no-store",
          headers: { "x-api-key": id.key, Accept: "application/json" },
        });
        const images = ((await res.json().catch(() => null)) as { response?: Rec } | null)?.response;
        if (!res.ok || !images) throw new Error(`couldn't read the test item's images (${res.status})`);
        return {
          item,
          main: typeof item.primaryImageUrl === "string" ? item.primaryImageUrl : "",
          extra: (Array.isArray(images.additionalImageUrl) ? images.additionalImageUrl : []).map(String),
        };
      };
      /** Images are fetched by MarketTime in the background: wait for a change. */
      const until = async (done: (r: Awaited<ReturnType<typeof read>>, hash: string) => boolean) => {
        let r = await read();
        let hash = r.main ? (await bytes(r.main)).hash : "";
        for (let i = 0; i < 12 && !done(r, hash); i++) {
          await sleep(5000);
          r = await read();
          hash = r.main ? (await bytes(r.main)).hash : "";
        }
        return { ...r, hash };
      };
      const start = await read();
      if (start.item.discontinued !== true) throw new Error("the test item is no longer discontinued, so it was left alone");
      if (!start.main) throw new Error("the test item has no main image to test a restore with");
      const startHash = (await bytes(start.main)).hash;
      console.log(`  item ${MT_ITEM} · discontinued · main image ${start.main.split("/").pop()} (${startHash}) · ${start.extra.length} extra`);
      console.log("  plan: A add an extra image · B take it off · C replace the main image, then restore the saved original");
      if (!LIVE) {
        console.log("  DRY RUN: nothing written");
        results.push("markettime: ready");
      } else {
        const saved = await backup("markettime", MT_ITEM, start.main);
        say("original main image saved to FMG", null, saved);
        const row = (imagePath: string, imageNumber: number, extra: Rec = {}) => ({ itemNumber: MT_ITEM, manufacturerID: id.who, imagePath, imageNumber, ...extra });

        let pass = true;
        // The next free extra slot (1 to 6), so an extra already there isn't overwritten.
        const slot = start.extra.length + 1;
        if (slot > 6) throw new Error("the test item already has 6 extra images, MarketTime's limit");
        say("extra images at the start", null, `${start.extra.join(", ") || "none"}; adding at imageNumber ${slot}`);
        await put([row(test.url, slot)]);
        const a = await until((r) => r.extra.length > start.extra.length);
        pass = say("A. an extra image was added", a.extra.length === start.extra.length + 1, a.extra.join(", ")) && pass;
        pass = say("A. the main image was left alone", a.hash === startHash) && pass;

        await put([row(test.url, slot, { recordDeleted: "true" })]);
        const b = await until((r) => r.extra.length === start.extra.length);
        pass = say("B. the extra image was taken off", b.extra.length === start.extra.length, b.extra.join(", ") || "none left") && pass;

        await put([row(test.url, 0)]);
        const c = await until((_, h) => h !== startHash);
        pass = say("C. the main image was replaced", c.hash !== startHash, `${c.main.split("/").pop()} (${c.hash})`) && pass;
        say("C. the main image's address", null, c.main === start.main ? "same address as before (MarketTime overwrote its own copy)" : "a new address");

        await put([row(saved, 0)]);
        const d = await until((_, h) => h !== c.hash);
        const same = d.hash === startHash;
        pass = say("C. the original main image is back", d.hash !== c.hash, same ? "byte for byte" : `restored from the saved copy; MarketTime re-encoded it (${d.hash})`) && pass;
        pass = say("no extra images left behind", d.extra.length === start.extra.length) && pass;
        const other = mt.unexpectedChanges(start.item, d.item, ["primaryImageUrl", "additionalImageUrl", "hasImage"]);
        pass = say("no other field on the item changed", other.length === 0, other.map((o) => o.field).join(", ")) && pass;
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
      type Img = { id: string; url: string; sequence: number; tags?: string[] };
      const images = (p: Rec): Img[] => [...((p.images as Img[]) ?? [])].sort((x, y) => x.sequence - y.sequence);
      const sig = (list: Img[]) => list.map((i) => `${i.id}@${i.sequence}[${(i.tags ?? []).join(",")}]`).join(" ");
      const start = await fa.getFaireProductRaw(FAIRE_PRODUCT);
      if (start.lifecycle_state !== "DRAFT") throw new Error("the test product is no longer a draft, so it was left alone");
      const before = images(start);
      console.log(`  draft "${start.name}" · ${before.length} images`);
      console.log("  plan: A send the whole list plus one new image · B delete that one image");
      if (!LIVE) {
        console.log("  DRY RUN: nothing written");
        results.push("faire: ready");
      } else {
        for (const [n, img] of before.entries()) await backup("faire", `${FAIRE_PRODUCT}-${n}`, img.url);
        say("all current images saved to FMG", null, `${before.length} files`);
        /** Faire's reads lag its writes. */
        const until = async (done: (list: Img[]) => boolean) => {
          let list = images(await fa.getFaireProductRaw(FAIRE_PRODUCT));
          for (let i = 0; i < 12 && !done(list); i++) {
            await sleep(3000);
            list = images(await fa.getFaireProductRaw(FAIRE_PRODUCT));
          }
          return list;
        };
        let pass = true;
        await fa.patchFaireProduct(FAIRE_PRODUCT, {
          // Tags go back with every image: the first live run left them out and Faire cleared them all.
          images: [...before.map((i) => ({ id: i.id, url: i.url, sequence: i.sequence, tags: i.tags ?? [] })), { url: test.url, sequence: before.length, tags: ["Product"] }],
        });
        const a = await until((l) => l.length !== before.length);
        const kept = before.every((i, n) => a[n]?.id === i.id && a[n]?.sequence === i.sequence);
        pass = say("A. one image was added", a.length === before.length + 1, `${a.length} images`) && pass;
        pass = say("A. the existing images kept their ids and order", kept, kept ? "" : `before ${sig(before)} | after ${sig(a)}`) && pass;
        const heroKept = (before[0]?.tags ?? []).includes("Hero") === (a[0]?.tags ?? []).includes("Hero") && a[0]?.id === before[0]?.id;
        pass = say("A. the main image is still the main image", heroKept) && pass;
        const added = a.filter((i) => !before.some((b) => b.id === i.id));
        say("A. where Faire put the new image", null, added.map((i) => `${i.url} at position ${i.sequence}`).join(", ") || "not found");

        for (const img of added) {
          console.log(`       Faire answered ${await fa.deleteFaireProductImage(FAIRE_PRODUCT, img.id)} to the delete`);
        }
        const b = await until((l) => l.length === before.length);
        pass = say("B. the added image was removed", b.length === before.length, `${b.length} images`) && pass;
        pass = say("B. the listing's images are exactly as they started", sig(b) === sig(before), sig(b) === sig(before) ? "" : `before ${sig(before)} | after ${sig(b)}`) && pass;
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
