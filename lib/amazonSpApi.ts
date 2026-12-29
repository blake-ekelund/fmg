/**
 * Private FMG SP-API client. Request only the Product Listing role.
 * This connection check can read listing summaries. Even with broader credentials
 * it cannot call arbitrary paths, retrieve reports, or change Amazon listings.
 */
const TOKEN_URL = "https://api.amazon.com/auth/o2/token";
const API = "https://sellingpartnerapi-na.amazon.com";
const US_MARKETPLACE = "ATVPDKIKX0DER";
const env = (name: string) => (process.env[name] ?? "").trim();

export function amazonMissingEnv(): string[] {
  return ["AMAZON_SP_CLIENT_ID", "AMAZON_SP_CLIENT_SECRET", "AMAZON_SP_REFRESH_TOKEN", "AMAZON_SELLER_ID"].filter((n) => !env(n));
}

export const amazonConfigured = () => amazonMissingEnv().length === 0;

let token: { value: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && Date.now() < token.until) return token.value;
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: env("AMAZON_SP_REFRESH_TOKEN"),
      client_id: env("AMAZON_SP_CLIENT_ID"),
      client_secret: env("AMAZON_SP_CLIENT_SECRET"),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!res.ok || !body.access_token) {
    throw new Error(`Amazon refused sign-in (${res.status}). Check the app credentials and seller authorization.`);
  }
  token = { value: body.access_token, until: Date.now() + ((body.expires_in ?? 3600) - 120) * 1000 };
  return token.value;
}

export type AmazonListingItem = {
  sku: string;
  summaries?: {
    marketplaceId: string;
    asin?: string;
    productType?: string;
    itemName?: string;
    mainImage?: { link: string };
  }[];
};

type SearchPage = { numberOfResults?: number; pagination?: { nextToken?: string }; items?: AmazonListingItem[] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function listingPage(seller: string, marketplace: string, size: number, pageToken?: string): Promise<SearchPage> {
  const url = new URL(`/listings/2021-08-01/items/${seller}`, API);
  url.searchParams.set("marketplaceIds", marketplace);
  // The general attributes dataset can include price and fulfillment fields.
  url.searchParams.set("includedData", "summaries");
  url.searchParams.set("pageSize", String(size));
  if (pageToken) url.searchParams.set("pageToken", pageToken);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method: "GET",
      redirect: "error",
      cache: "no-store",
      headers: { "x-amz-access-token": await accessToken(), Accept: "application/json" },
    });
    if (res.status === 429 && attempt < 5) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (!res.ok) {
      const hint = res.status === 403 ? " Check the Product Listing role and seller authorization." : "";
      throw new Error(`Amazon listing lookup failed (${res.status}).${hint}`);
    }
    return (await res.json()) as SearchPage;
  }
}

/** Retain only the fields used to identify a listing and review its title and main photo. */
export async function listAmazonListings(opts: { max?: number } = {}): Promise<{ items: AmazonListingItem[]; reported: number | null }> {
  const max = opts.max ?? 20;
  if (!Number.isSafeInteger(max) || max < 1) throw new Error("Use a positive integer for max.");
  if (!amazonConfigured()) throw new Error(`Missing Amazon configuration: ${amazonMissingEnv().join(", ")}.`);
  const seller = env("AMAZON_SELLER_ID");
  const marketplace = env("AMAZON_MARKETPLACE_ID") || US_MARKETPLACE;
  if (![seller, marketplace].every((id) => /^[A-Z0-9]+$/i.test(id))) {
    throw new Error("Check the Amazon seller and marketplace IDs.");
  }
  const items: AmazonListingItem[] = [];
  let pageToken: string | undefined;
  let reported: number | null = null;
  const pageSize = Math.min(20, max);
  do {
    const page = await listingPage(seller, marketplace, pageSize, pageToken);
    reported = page.numberOfResults ?? reported;
    for (const item of page.items ?? []) {
      const summaries = (item.summaries ?? [])
        .filter((s) => s.marketplaceId === marketplace)
        .map(({ marketplaceId, asin, productType, itemName, mainImage }) => ({
          marketplaceId,
          asin,
          productType,
          itemName,
          mainImage: mainImage?.link ? { link: mainImage.link } : undefined,
        }));
      items.push({ sku: item.sku, summaries });
      if (items.length === max) break;
    }
    pageToken = page.pagination?.nextToken;
    if (!pageToken || items.length >= max) break;
    await sleep(250);
  } while (pageToken);
  return { items, reported };
}
