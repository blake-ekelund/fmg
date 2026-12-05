"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Download, RefreshCw, Search, X } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import ProductsViewTabs from "@/components/products/ProductsViewTabs";
import SlideOver from "@/components/ui/SlideOver";
import MarketplaceWriteTest from "@/components/products/MarketplaceWriteTest";
import MarketplacePushPanel from "@/components/products/MarketplacePushPanel";
import MarketplacePhotos from "@/components/products/MarketplacePhotos";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { CheckState, CompareRow, FieldCheck, SiteListing } from "@/lib/marketplaceCompare";

/**
 * Products > Marketplaces: every product with what FMG holds set beside its
 * live MarketTime and Faire listings, differences marked; reads
 * /api/marketplace/compare. The list changes nothing. Clicking a product opens
 * the Marketplaces tab of its product page (ProductMarketplaces, below), where
 * its description, prices and photos can be pushed to a site.
 */

type SiteKey = "markettime" | "faire";
const SITE_LABEL: Record<SiteKey, string> = { markettime: "MarketTime", faire: "Faire" };
const SITE_KEYS: SiteKey[] = ["markettime", "faire"];

type Show = "all" | "diff" | "price" | "text" | "unlisted" | "not_fmg";
const SHOW: { value: Show; label: string }[] = [
  { value: "diff", label: "Has differences" },
  { value: "price", label: "Price differences" },
  { value: "text", label: "Description differences" },
  { value: "unlisted", label: "Missing from a site" },
  { value: "not_fmg", label: "On a site, not in FMG" },
  { value: "all", label: "Every product" },
];

const PRICE_KEYS = new Set(["wholesale", "retail"]);
const TEXT_KEYS = new Set(["description", "short"]);
const off = (c: FieldCheck) => c.state === "different" || c.state === "missing";

function money(v: number): string {
  return v.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function show(c: FieldCheck, v: string | number | null): string {
  if (v === null || v === "") return "—";
  if (typeof v === "number") return c.kind === "money" ? money(v) : String(v);
  return v;
}

async function getJson<T>(url: string): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(url, { cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "The listings couldn't load. Try Refresh.");
  return json;
}

function SitePill({ listing }: { listing: SiteListing | null }) {
  if (!listing) return <span className="inline-flex rounded-md bg-brand-900/6 px-2 py-0.5 text-xs font-medium text-ink-muted">Not listed</span>;
  if (!listing.differences) return <span className="inline-flex rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Matches</span>;
  return (
    <span className="inline-flex rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
      {listing.differences === 1 ? "1 difference" : `${listing.differences} differences`}
    </span>
  );
}

function SiteCell({ listing, inFmg }: { listing: SiteListing | null; inFmg: boolean }) {
  const fields = listing?.checks.filter(off).map((c) => c.label.replace(/ \(vs our case pack\)$/, "")) ?? [];
  return (
    <td className="max-w-[260px] px-3 py-2.5 align-top">
      {listing && !inFmg ? (
        <span className="inline-flex rounded-md bg-brand-900/6 px-2 py-0.5 text-xs font-medium text-ink-secondary">Listed</span>
      ) : (
        <SitePill listing={listing} />
      )}
      {listing && listing.status !== "Published" && listing.status !== "Available" && (
        <span className="ml-1.5 text-xs text-gray-500">{listing.status}</span>
      )}
      {fields.length > 0 && inFmg && <div className="mt-0.5 truncate text-xs text-gray-500">{fields.join(", ")}</div>}
    </td>
  );
}

const STATE_WORDS: Record<CheckState, string> = { same: "Matches", different: "Different", missing: "Missing on the site", info: "For reference" };

function SiteSection({
  site,
  listing,
  inFmg,
  sku,
  onPushed,
}: {
  site: SiteKey;
  listing: SiteListing | null;
  inFmg: boolean;
  sku: string;
  onPushed: () => void;
}) {
  return (
    <section>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-gray-900">{SITE_LABEL[site]}</h3>
        {inFmg || !listing ? <SitePill listing={listing} /> : null}
        {listing && <span className="text-xs text-gray-500">{listing.status}</span>}
      </div>
      {!listing ? (
        <p className="mt-1 text-sm text-gray-500">This product isn&apos;t on {SITE_LABEL[site]}.</p>
      ) : (
        <>
          <p className="mt-0.5 text-sm text-gray-600">{listing.title}</p>
          {listing.alsoOn?.length ? (
            <p className="mt-0.5 text-xs text-gray-500">The same SKU is also on: {listing.alsoOn.join("; ")}</p>
          ) : null}
          <div className="mt-2 overflow-hidden rounded-xl border border-gray-200">
            <table className="w-full table-fixed text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50 text-left text-[11px] uppercase tracking-wider text-gray-500">
                  <th className="w-[26%] px-3 py-2 font-semibold">Field</th>
                  <th className="w-[37%] px-3 py-2 font-semibold">FMG</th>
                  <th className="w-[37%] px-3 py-2 font-semibold">{SITE_LABEL[site]}</th>
                </tr>
              </thead>
              <tbody>
                {listing.checks.map((c) => (
                  <tr key={c.key} className={clsx("border-b border-gray-50 align-top last:border-0", off(c) && "bg-amber-50/60")}>
                    <td className="px-3 py-2">
                      <div className="font-medium text-gray-900">{c.label}</div>
                      <div
                        className={clsx(
                          "text-xs",
                          c.state === "same" && "text-emerald-700",
                          off(c) && "font-medium text-amber-800",
                          c.state === "info" && "text-gray-500",
                        )}
                      >
                        {STATE_WORDS[c.state]}
                      </div>
                      {c.note && <div className="mt-0.5 text-xs text-gray-500">{c.note}</div>}
                    </td>
                    <td className="whitespace-pre-wrap break-words px-3 py-2 text-gray-700">{show(c, c.fmg)}</td>
                    <td className="whitespace-pre-wrap break-words px-3 py-2 text-gray-700">{show(c, c.site)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {inFmg && <MarketplacePushPanel sku={sku} site={site} onPushed={onPushed} />}
        </>
      )}
    </section>
  );
}

/**
 * One product beside its MarketTime and Faire listings: every field, the push
 * with preview and undo, and the photos. This is the Marketplaces tab of the
 * product page (its photos live on the Media tab there, so `photos` is off);
 * the list's side panel shows it too, for site listings that have no FMG product. `start` is the list's copy (text cut short), shown
 * until the full one arrives.
 */
export function ProductMarketplaces({ sku, start, photos = true }: { sku: string; start?: CompareRow; photos?: boolean }) {
  const [full, setFull] = useState<CompareRow | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Bumped after a push or an undo, so the comparison is read from the sites again.
  const [pushes, setPushes] = useState(0);
  const [readAt, setReadAt] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  useEffect(() => {
    let live = true;
    getJson<{ row: CompareRow | null; loadedAt?: string }>(`/api/marketplace/compare?sku=${encodeURIComponent(sku)}${pushes > 0 ? "&fresh=1" : ""}`)
      .then((j) => {
        if (!live) return;
        setFull(j.row);
        setReadAt(j.loadedAt ?? null);
        setLoaded(true);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "This product couldn't load. Refresh the page to try again."))
      .finally(() => live && setReading(false));
    return () => {
      live = false;
    };
  }, [sku, pushes]);

  const r = full ?? start ?? null;
  if (error) return <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>;
  if (!r) {
    return loaded ? (
      <p className="text-sm text-gray-600">This product isn&apos;t on MarketTime or Faire, and FMG has no finished-good product with this number to compare.</p>
    ) : (
      <p className="text-sm text-gray-500">Reading MarketTime and Faire…</p>
    );
  }
  return (
    <div className="space-y-6">
      {!r.inFmg && (
        <p className="text-sm text-gray-600">
          FMG has no finished-good product with this number, so there is nothing to compare. It is usually a display, prepack or kit.
        </p>
      )}
      {r.inFmg && (r.markettime || r.faire) && (
        <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">
          Saving this product updates Sassy and Natural Inspirations straight away. MarketTime and Faire keep their own copy, which changes only when you
          push below. A push sends what is saved, so save your edits first.
        </p>
      )}
      {(r.markettime || r.faire) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
          <span>
            {readAt
              ? `Read from MarketTime and Faire at ${new Date(readAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.`
              : "Reading MarketTime and Faire…"}{" "}
            A change made on a site shows here after Refresh.
          </span>
          <button
            type="button"
            disabled={reading}
            onClick={() => {
              setReading(true);
              setPushes((n) => n + 1);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-60"
          >
            <RefreshCw size={12} className={clsx(reading && "animate-spin")} />
            {reading ? "Reading…" : "Refresh"}
          </button>
        </div>
      )}
      {SITE_KEYS.map((s) => (
        <SiteSection key={s} site={s} listing={r[s]} inFmg={r.inFmg} sku={r.sku} onPushed={() => setPushes((n) => n + 1)} />
      ))}
      {(r.markettime || r.faire) &&
        (photos ? (
          <MarketplacePhotos sku={r.sku} />
        ) : (
          // The product page keeps every photo, the sites' included, on its Media tab.
          <p className="text-sm text-gray-600">Photos for MarketTime and Faire are on this product&apos;s Media tab.</p>
        ))}
    </div>
  );
}

/** The list's side panel, for a site listing that has no FMG product page. */
function DetailPanel({ row, onClose }: { row: CompareRow; onClose: () => void }) {
  const r = row;
  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-gray-900">{r.product || r.sku}</h2>
          <p className="mt-0.5 text-sm text-gray-500">
            {r.sku}
            {r.brand ? ` · ${r.brand}` : ""}
            {!r.inFmg ? " · Not in FMG's products" : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
        >
          <X size={18} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {r.inFmg && (
          <Link href={`/products/${encodeURIComponent(r.sku)}?tab=marketplaces`} className="mb-4 inline-block text-sm font-medium text-gray-900 underline">
            Open this product
          </Link>
        )}
        <ProductMarketplaces sku={r.sku} start={r} />
      </div>
    </div>
  );
}

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export default function MarketplaceComparePage() {
  const router = useRouter();
  const [rows, setRows] = useState<CompareRow[] | null>(null);
  const [errors, setErrors] = useState<{ site: string; error: string }[]>([]);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [site, setSite] = useState<"both" | SiteKey>("both");
  const [showing, setShowing] = useState<Show>("diff");
  const [limit, setLimit] = useState(100);
  const [openRow, setOpenRow] = useState<CompareRow | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);

  // 0 = first load (the server's five-minute copy is fine); each Refresh bumps it.
  const [reads, setReads] = useState(0);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const j = await getJson<{ rows: CompareRow[]; errors: { site: string; error: string }[]; loadedAt: string }>(
          `/api/marketplace/compare${reads > 0 ? "?fresh=1" : ""}`,
        );
        if (!live) return;
        setRows(j.rows ?? []);
        setErrors(j.errors ?? []);
        setLoadedAt(j.loadedAt ?? null);
      } catch (e) {
        if (!live) return;
        setRows([]);
        setError(e instanceof Error ? e.message : "The listings couldn't load. Try Refresh.");
      }
    })();
    return () => {
      live = false;
    };
  }, [reads]);

  const all = useMemo(() => rows ?? [], [rows]);
  const sites: SiteKey[] = useMemo(() => (site === "both" ? SITE_KEYS : [site]), [site]);

  const filtered = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((r) => {
      const hay = `${r.sku} ${r.product} ${r.markettime?.title ?? ""} ${r.faire?.title ?? ""}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
      const listings = sites.map((s) => r[s]);
      const checks = listings.flatMap((l) => l?.checks ?? []).filter(off);
      if (showing === "all") return true;
      if (showing === "not_fmg") return !r.inFmg && listings.some(Boolean);
      if (!r.inFmg) return false;
      if (showing === "diff") return checks.length > 0;
      if (showing === "price") return checks.some((c) => PRICE_KEYS.has(c.key));
      if (showing === "text") return checks.some((c) => TEXT_KEYS.has(c.key));
      // "Missing from a site": on at least one, absent from another we're looking at.
      return listings.some((l) => !l) && (r.markettime !== null || r.faire !== null);
    });
  }, [all, query, sites, showing]);

  const summary = useMemo(() => {
    if (!all.length) return null;
    const mine = all.filter((r) => r.inFmg);
    const part = (s: SiteKey) => {
      const listed = mine.filter((r) => r[s]);
      const differ = listed.filter((r) => (r[s] as SiteListing).differences > 0).length;
      const price = listed.filter((r) => (r[s] as SiteListing).checks.some((c) => off(c) && PRICE_KEYS.has(c.key))).length;
      return `${SITE_LABEL[s]} lists ${listed.length}: ${differ} differ from FMG, ${price} on price.`;
    };
    return `${mine.length} FMG products. ${part("markettime")} ${part("faire")}`;
  }, [all]);

  function download() {
    const head = ["SKU", "Product", "Site", "Listing status", "Field", "Result", "FMG", "Site value"];
    const lines: string[] = [];
    for (const r of filtered) {
      for (const s of sites) {
        const l = r[s];
        if (!l) continue;
        for (const c of l.checks) {
          if (!off(c)) continue;
          lines.push([r.sku, r.product, SITE_LABEL[s], l.status, c.label, STATE_WORDS[c.state], show(c, c.fmg), show(c, c.site)].map(csvCell).join(","));
        }
      }
    }
    const blob = new Blob(["﻿" + [head.map(csvCell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `marketplace-differences-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const loading = rows === null;
  const shown = filtered.slice(0, limit);
  const select =
    "glass-input shrink-0 cursor-pointer px-3 text-sm font-medium text-ink-secondary";

  return (
    <div className="space-y-3 px-4 py-4 md:px-8 md:py-5">
      <PageMeta title="Products" description="What FMG holds for each product beside its live MarketTime and Faire listings." />
      <ProductsViewTabs active="marketplaces" />

      <MarketplaceWriteTest />

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[240px] max-w-[460px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(100);
            }}
            placeholder="Search by SKU or product…"
            aria-label="Search products"
            className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
          />
        </div>
        <select value={site} onChange={(e) => {
            setSite(e.target.value as "both" | SiteKey);
            setLimit(100);
          }} aria-label="Which site" className={select}>
          <option value="both">Both sites</option>
          <option value="markettime">MarketTime</option>
          <option value="faire">Faire</option>
        </select>
        <select value={showing} onChange={(e) => {
            setShowing(e.target.value as Show);
            setLimit(100);
          }} aria-label="Which products" className={select}>
          {SHOW.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setRows(null);
              setError(null);
              setReads((n) => n + 1);
            }}
            disabled={loading}
            className="glass-btn"
          >
            <RefreshCw size={15} className={clsx(loading && "animate-spin")} />
            Refresh
          </button>
          <button
            type="button"
            onClick={download}
            disabled={!filtered.length}
            className="glass-btn glass-btn-primary"
          >
            <Download size={15} />
            Download
          </button>
        </div>
      </div>

      {summary && <p className="text-sm text-ink-secondary">{summary}</p>}

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {errors.map((e) => (
        <div key={e.site} className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {e.site} couldn&apos;t be read, so its column is empty: {e.error}
        </div>
      ))}

      <div className="glass-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="glass-table-head text-left text-[11px] uppercase tracking-wider text-ink-muted">
              <th className="px-3 py-2.5 font-semibold">SKU</th>
              <th className="px-3 py-2.5 font-semibold">Product</th>
              {sites.map((s) => (
                <th key={s} className="px-3 py-2.5 font-semibold">
                  {SITE_LABEL[s]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="glass-rows">
            {loading &&
              [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <tr key={i}>
                  {[70, 240, 110, 110].slice(0, 2 + sites.length).map((w, j) => (
                    <td key={j} className="px-3 py-3">
                      <div className="h-3 animate-pulse rounded bg-brand-900/8" style={{ width: w }} />
                    </td>
                  ))}
                </tr>
              ))}
            {!loading &&
              shown.map((r) => (
                <tr
                  key={r.sku}
                  onClick={() => {
                    // A product of ours opens on its own page; a site-only listing has none.
                    if (r.inFmg) {
                      router.push(`/products/${encodeURIComponent(r.sku)}?tab=marketplaces`);
                      return;
                    }
                    setOpenRow(r);
                    setPanelOpen(true);
                  }}
                  className="cursor-pointer transition hover:bg-white/60"
                >
                  <td className="whitespace-nowrap px-3 py-2.5 align-top font-medium text-gray-900">{r.sku}</td>
                  <td className="min-w-[220px] max-w-[420px] px-3 py-2.5 align-top text-gray-900">
                    <button type="button" className="text-left" title="Open this product's Marketplaces tab">
                      {r.product || "—"}
                    </button>
                    {!r.inFmg && <div className="text-xs text-gray-500">Not in FMG&apos;s products</div>}
                  </td>
                  {sites.map((s) => (
                    <SiteCell key={s} listing={r[s]} inFmg={r.inFmg} />
                  ))}
                </tr>
              ))}
          </tbody>
        </table>

        {!loading && !filtered.length && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="mb-3 rounded-full bg-white/70 p-3">
              <Search size={18} className="text-gray-400" />
            </div>
            <p className="text-sm font-medium text-gray-900">{all.length ? "No products match those filters" : "Nothing to show yet"}</p>
            <p className="mt-1 max-w-sm text-sm text-gray-500">
              {all.length ? "Clear the search or choose Every product." : "Choose Refresh to read the sites again."}
            </p>
          </div>
        )}
      </div>

      {!loading && filtered.length > 0 && (
        <div className="flex items-center justify-between text-xs text-ink-muted">
          <span>
            Showing {shown.length.toLocaleString()} of {filtered.length.toLocaleString()}
            {filtered.length !== all.length ? ` (${all.length.toLocaleString()} in all)` : ""}
          </span>
          {filtered.length > shown.length && (
            <button type="button" onClick={() => setLimit((n) => n + 100)} className="glass-btn">
              Show 100 more
            </button>
          )}
        </div>
      )}

      <p className="text-xs text-ink-muted">
        This page only reads. Nothing here changes a listing on MarketTime or Faire. Names and photo counts are shown for
        reference and never counted as differences.
        {loadedAt ? ` Read from the sites at ${new Date(loadedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}; Refresh reads them again.` : ""}
      </p>

      <SlideOver open={panelOpen} onClose={() => setPanelOpen(false)} widthClass="max-w-[760px]">
        {openRow && <DetailPanel key={openRow.sku} row={openRow} onClose={() => setPanelOpen(false)} />}
      </SlideOver>
    </div>
  );
}
