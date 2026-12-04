/**
 * The two listings the marketplace write test may change (phase 2 of the
 * marketplace-listings project): one on each site that no buyer sees. The only
 * change ever made is a marker on the end of the description, which
 * "remove" takes off again. scripts/marketplace-write-test.ts proved on both
 * that nothing else on the listing moves.
 */
import { getMarketTimeItem, markettimeInventoryConfigured, putMarketTimeItem } from "@/lib/markettimeInventory";
import { faireInventoryConfigured, getFaireProductRaw, patchFaireProduct } from "@/lib/faireInventory";

export const TEST_MARK = " [FMG write test]";
/** MarketTime item 160-00-04, Face + Body Scrub 6oz - Grapefruit: discontinued, not public. */
const MT_RECORD = 14806112;
/** Faire draft "Relax + Restore Ritual - Agave Pear": never published. */
const FAIRE_PRODUCT = "p_6yvgjv2js8";

export type TestSite = "markettime" | "faire";

export type TestListing = {
  site: TestSite;
  /** What to search for in the site's own admin. */
  ref: string;
  name: string;
  /** Why buyers can't see it. */
  status: string;
  description: string;
  /** The description ends with the test marker right now. */
  marked: boolean;
  error: string | null;
};

const blank = (site: TestSite, ref: string, error: string): TestListing => ({
  site,
  ref,
  name: "",
  status: "",
  description: "",
  marked: false,
  error,
});

async function readMarketTime(): Promise<TestListing> {
  const ref = "160-00-04";
  if (!markettimeInventoryConfigured()) return blank("markettime", ref, "MarketTime isn't connected.");
  const item = await getMarketTimeItem(MT_RECORD);
  if (!item) return blank("markettime", ref, "The test item wasn't found on MarketTime.");
  const description = String(item.description ?? "");
  return {
    site: "markettime",
    ref: String(item.itemNumber),
    name: String(item.name ?? ""),
    status: [item.discontinued === true ? "Discontinued" : null, item.isPublic === false ? "not public" : null].filter(Boolean).join(", "),
    description,
    marked: description.endsWith(TEST_MARK),
    error: null,
  };
}

async function readFaire(): Promise<TestListing> {
  if (!faireInventoryConfigured()) return blank("faire", FAIRE_PRODUCT, "Faire isn't connected.");
  const p = await getFaireProductRaw(FAIRE_PRODUCT);
  const description = String(p.description ?? "");
  const state = String(p.lifecycle_state ?? "");
  return {
    site: "faire",
    ref: FAIRE_PRODUCT,
    name: String(p.name ?? ""),
    status: state === "DRAFT" ? "Draft, never published" : state.charAt(0) + state.slice(1).toLowerCase(),
    description,
    marked: description.endsWith(TEST_MARK),
    error: null,
  };
}

async function safely(site: TestSite, ref: string, read: () => Promise<TestListing>): Promise<TestListing> {
  try {
    return await read();
  } catch (e) {
    return blank(site, ref, e instanceof Error ? e.message : String(e));
  }
}

/** Both test listings as they are on the sites this second. */
export async function readTestListings(): Promise<TestListing[]> {
  return Promise.all([safely("markettime", "160-00-04", readMarketTime), safely("faire", FAIRE_PRODUCT, readFaire)]);
}

/**
 * Put the marker on (or take it off) one test listing and read it back.
 * Faire's reads lag its writes by a few seconds, so the read-back waits.
 */
export async function setTestMarker(site: TestSite, on: boolean): Promise<TestListing> {
  if (site === "markettime") {
    const item = await getMarketTimeItem(MT_RECORD);
    if (!item) throw new Error("The test item wasn't found on MarketTime.");
    // Only ever this one: never write to a listing buyers can see.
    if (item.discontinued !== true && item.isPublic !== false) throw new Error("The MarketTime test item is public now, so it was left alone.");
    const now = String(item.description ?? "");
    const base = now.endsWith(TEST_MARK) ? now.slice(0, -TEST_MARK.length) : now;
    const want = on ? base + TEST_MARK : base;
    if (want !== now) await putMarketTimeItem(item, { description: want });
    return readMarketTime();
  }
  const p = await getFaireProductRaw(FAIRE_PRODUCT);
  if (p.lifecycle_state !== "DRAFT") throw new Error("The Faire test product is no longer a draft, so it was left alone.");
  const now = String(p.description ?? "");
  const base = now.endsWith(TEST_MARK) ? now.slice(0, -TEST_MARK.length) : now;
  const want = on ? base + TEST_MARK : base;
  if (want !== now) await patchFaireProduct(FAIRE_PRODUCT, { description: want });
  let after = await readFaire();
  for (let i = 0; i < 8 && after.description !== want; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    after = await readFaire();
  }
  return after;
}
