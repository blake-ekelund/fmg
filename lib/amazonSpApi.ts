/**
 * Amazon Selling Partner API (SP-API), READ-ONLY. Nothing here writes to Amazon.
 *
 * Auth is "Login with Amazon": the app's client id + secret and the seller's
 * refresh token are traded for a one-hour access token, sent on every call as
 * x-amz-access-token. (No AWS signing: Amazon dropped that in 2023.)
 *
 * Env (Vercel + .env.local, never in chat or the repo):
 *   AMAZON_SP_CLIENT_ID       the app's LWA client id      (amzn1.application-oa2-client.…)
 *   AMAZON_SP_CLIENT_SECRET   the app's LWA client secret
 *   AMAZON_SP_REFRESH_TOKEN   from authorizing the app on our seller account (Atzr|…)
 *   AMAZON_SELLER_ID          our Merchant Token (Seller Central → Account Info → Merchant Token)
 *   AMAZON_MARKETPLACE_ID     optional; defaults to Amazon.com (US)
 *
 * Roles the app needs in Seller Central: "Product Listing" for the listings
 * calls, "Finance and Accounting" for the settlement reports.
 */

import { gunzipSync } from "node:zlib";

const TOKEN_URL = "https://api.amazon.com/auth/o2/token";
const API = "https://sellingpartnerapi-na.amazon.com";
const US_MARKETPLACE = "ATVPDKIKX0DER";

const env = (name: string) => (process.env[name] ?? "").trim();

export const amazonMarketplaceId = () => env("AMAZON_MARKETPLACE_ID") || US_MARKETPLACE;

/** The env names still empty (so a page can say exactly what's missing). */
export function amazonMissingEnv(): string[] {
  return ["AMAZON_SP_CLIENT_ID", "AMAZON_SP_CLIENT_SECRET", "AMAZON_SP_REFRESH_TOKEN", "AMAZON_SELLER_ID"].filter((n) => !env(n));
}

export const amazonConfigured = () => amazonMissingEnv().length === 0;

/* ── Token ────────────────────────────────────────────────────────────── */

let token: { value: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && Date.now() < token.until) return token.value;
  if (!amazonConfigured()) throw new Error(`Amazon isn't connected (missing ${amazonMissingEnv().join(", ")}).`);
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: env("AMAZON_SP_REFRESH_TOKEN"),
      client_id: env("AMAZON_SP_CLIENT_ID"),
      client_secret: env("AMAZON_SP_CLIENT_SECRET"),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) {
    throw new Error(`Amazon refused the sign-in (${res.status} ${body.error ?? ""}): ${body.error_description ?? "check the client id, secret and refresh token."}`);
  }
  token = { value: body.access_token, until: Date.now() + ((body.expires_in ?? 3600) - 120) * 1000 };
  return token.value;
}

/* ── Calls ────────────────────────────────────────────────────────────── */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET an SP-API path. Waits and retries when Amazon throttles (429). */
export async function amazonGet<T = Record<string, unknown>>(path: string, query: Record<string, string | undefined> = {}): Promise<T> {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== "") url.searchParams.set(k, v);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { "x-amz-access-token": await accessToken(), Accept: "application/json" } });
    if (res.status === 429 && attempt < 5) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    const text = await res.text();
    if (!res.ok) {
      let detail = text.slice(0, 300);
      try {
        const errors = (JSON.parse(text) as { errors?: { code?: string; message?: string }[] }).errors;
        if (errors?.length) detail = errors.map((e) => `${e.code}: ${e.message}`).join("; ");
      } catch {
        /* keep the raw text */
      }
      const hint = res.status === 403 ? " (403 usually means the app lacks the role for this call, or the refresh token is for another account.)" : "";
      throw new Error(`Amazon ${res.status} on ${path}: ${detail}${hint}`);
    }
    return JSON.parse(text) as T;
  }
}

/* ── Listings ─────────────────────────────────────────────────────────── */

/** One of our listings, as the Listings Items API returns it. */
export type AmazonListingItem = {
  sku: string;
  summaries?: {
    marketplaceId: string;
    asin?: string;
    productType?: string;
    conditionType?: string;
    /** BUYABLE and/or DISCOVERABLE; empty = inactive. */
    status?: string[];
    itemName?: string;
    mainImage?: { link: string; height?: number; width?: number };
    createdDate?: string;
    lastUpdatedDate?: string;
  }[];
  /** Keyed by attribute name (item_name, bullet_point, product_description, …); each an array of { value, … }. */
  attributes?: Record<string, Record<string, unknown>[]>;
  offers?: { marketplaceId: string; offerType: string; price?: { amount: string | number; currencyCode: string } }[];
  issues?: { code: string; message: string; severity: string; attributeNames?: string[] }[];
  fulfillmentAvailability?: { fulfillmentChannelCode: string; quantity?: number }[];
};

type SearchPage = { numberOfResults?: number; pagination?: { nextToken?: string }; items?: AmazonListingItem[] };

/** Every listing on our seller account, with its text, price and issues. Read-only. */
export async function listAmazonListings(opts: { max?: number } = {}): Promise<{ items: AmazonListingItem[]; reported: number | null }> {
  const items: AmazonListingItem[] = [];
  let pageToken: string | undefined;
  let reported: number | null = null;
  do {
    const page = await amazonGet<SearchPage>(`/listings/2021-08-01/items/${encodeURIComponent(env("AMAZON_SELLER_ID"))}`, {
      marketplaceIds: amazonMarketplaceId(),
      includedData: "summaries,attributes,offers,issues,fulfillmentAvailability",
      pageSize: "20",
      pageToken,
    });
    reported = page.numberOfResults ?? reported;
    items.push(...(page.items ?? []));
    pageToken = page.pagination?.nextToken;
    if (pageToken) await sleep(250); // 5 calls a second allowed; stay well under
  } while (pageToken && (!opts.max || items.length < opts.max));
  return { items, reported };
}

/** First plain value of a listing attribute ("item_name" → the title). */
export function amazonAttr(item: AmazonListingItem, name: string): string[] {
  return (item.attributes?.[name] ?? []).map((a) => (typeof a.value === "string" || typeof a.value === "number" ? String(a.value) : "")).filter(Boolean);
}

/* ── Reports (settlements) ────────────────────────────────────────────── */

export const SETTLEMENT_REPORT_TYPE = "GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2";

export type AmazonReport = {
  reportId: string;
  reportType: string;
  reportDocumentId?: string;
  processingStatus: string;
  dataStartTime?: string;
  dataEndTime?: string;
  createdTime?: string;
};

/**
 * Settlement reports Amazon has made for us (it makes one per settlement on its
 * own; they can't be requested). Amazon keeps them listed for 90 days.
 */
export async function listSettlementReports(sinceDays = 90): Promise<AmazonReport[]> {
  const out: AmazonReport[] = [];
  let nextToken: string | undefined;
  do {
    // With nextToken, Amazon wants it as the only parameter.
    const page = await amazonGet<{ reports?: AmazonReport[]; nextToken?: string }>(
      "/reports/2021-06-30/reports",
      nextToken
        ? { nextToken }
        : {
            reportTypes: SETTLEMENT_REPORT_TYPE,
            processingStatuses: "DONE",
            pageSize: "100",
            createdSince: new Date(Date.now() - Math.min(sinceDays, 90) * 86_400_000).toISOString(),
          },
    );
    out.push(...(page.reports ?? []));
    nextToken = page.nextToken;
  } while (nextToken);
  return out;
}

/** A report's file as text (the settlement flat file parseSettlementReport takes). */
export async function downloadAmazonReport(reportDocumentId: string): Promise<string> {
  const doc = await amazonGet<{ url: string; compressionAlgorithm?: string }>(`/reports/2021-06-30/documents/${encodeURIComponent(reportDocumentId)}`);
  const res = await fetch(doc.url);
  if (!res.ok) throw new Error(`Couldn't download the Amazon report file (${res.status}).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  return (doc.compressionAlgorithm === "GZIP" ? gunzipSync(bytes) : bytes).toString("utf8");
}
