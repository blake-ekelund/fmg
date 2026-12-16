import { supabase } from "@/lib/supabaseClient";
import type { StorefrontChannel } from "@/components/inventory/types";

/* Small helpers shared by the Products list, the product page and their dialogs. */

export async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function callJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    method: body === undefined ? "GET" : "POST",
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(await authHeader()) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "That didn't go through. Please try again.");
  return json;
}

/** Every detail of these products as an Excel file. */
export async function downloadProductSheet(parts: string[]): Promise<void> {
  const res = await fetch("/api/products/export", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ parts }),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "The file couldn't be downloaded. Please try again.");
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = parts.length === 1 ? `${parts[0]}-details.xlsx` : "product-details.xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const onShoppers = (c: StorefrontChannel) => c === "d2c" || c === "both";
export const onWholesale = (c: StorefrontChannel) => c === "wholesale" || c === "both";
export const channelOf = (shoppers: boolean, wholesale: boolean): StorefrontChannel =>
  shoppers && wholesale ? "both" : shoppers ? "d2c" : wholesale ? "wholesale" : "off";
export const STORE_NAME: Record<"NI" | "Sassy", string> = { NI: "Natural Inspirations", Sassy: "Sassy" };
