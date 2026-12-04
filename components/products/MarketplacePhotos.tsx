"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { ProductPhotos, SitePhotos } from "@/lib/marketplacePhotos";

/**
 * Inside a product's panel on Marketplace Listings: FMG's photos beside the
 * images each site's listing shows now. Read-only. The sites re-host what they
 * are given, so the pictures are compared by eye, not by file.
 */

type Tile = { key: string; url: string; label: string; sub?: string };

function Strip({ tiles, empty }: { tiles: Tile[]; empty: string }) {
  if (!tiles.length) return <p className="mt-1 text-sm text-gray-500">{empty}</p>;
  return (
    <ul className="mt-1.5 flex flex-wrap gap-2">
      {tiles.map((t) => (
        <li key={t.key} className="w-[92px]">
          <a href={t.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-gray-200 bg-gray-50" title="Open full size">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={t.url} alt={t.label} loading="lazy" className="h-[92px] w-[92px] object-contain" />
          </a>
          <div className="mt-0.5 truncate text-xs font-medium text-gray-700">{t.label}</div>
          {t.sub && <div className="truncate text-[11px] text-gray-500">{t.sub}</div>}
        </li>
      ))}
    </ul>
  );
}

function Site({ name, site }: { name: string; site: SitePhotos }) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-2">
        <h4 className="text-sm font-medium text-gray-900">{name}</h4>
        {site.listed && <span className="text-xs text-gray-500">{site.photos.length === 1 ? "1 photo" : `${site.photos.length} photos`}</span>}
      </div>
      {site.error ? (
        <p className="mt-1 text-sm text-red-700">{site.error}</p>
      ) : !site.listed ? (
        <p className="mt-1 text-sm text-gray-500">{site.note}</p>
      ) : (
        <>
          <Strip
            tiles={site.photos.map((p, i) => ({ key: `${i}-${p.url}`, url: p.url, label: p.label, sub: p.width ? `${p.width} × ${p.height}` : undefined }))}
            empty={`The ${name} listing has no photo.`}
          />
          {site.note && <p className="mt-1 text-xs text-gray-500">{site.note}</p>}
        </>
      )}
    </div>
  );
}

export default function MarketplacePhotos({ sku }: { sku: string }) {
  const [photos, setPhotos] = useState<ProductPhotos | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { data } = await supabaseBrowser().auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/marketplace/photos?sku=${encodeURIComponent(sku)}`, {
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const json = (await res.json().catch(() => null)) as (ProductPhotos & { error?: string }) | null;
        if (!res.ok || !json) throw new Error(json?.error ?? "The photos couldn't load.");
        if (live) setPhotos(json);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "The photos couldn't load.");
      }
    })();
    return () => {
      live = false;
    };
  }, [sku]);

  return (
    <section>
      <h3 className="text-sm font-semibold text-gray-900">Photos</h3>
      <p className="mt-0.5 text-xs text-gray-500">
        FMG&apos;s photos beside what each site shows now. The sites keep their own copies, so compare them by eye. Click a photo to open it full size.
      </p>
      {error ? (
        <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      ) : !photos ? (
        <p className="mt-2 text-sm text-gray-500">Reading the photos…</p>
      ) : (
        <div className="mt-3 space-y-4">
          <div>
            <div className="flex flex-wrap items-baseline gap-2">
              <h4 className="text-sm font-medium text-gray-900">FMG</h4>
              <span className="text-xs text-gray-500">{photos.fmg.length === 1 ? "1 photo" : `${photos.fmg.length} photos`}</span>
            </div>
            <Strip tiles={photos.fmg.map((p) => ({ key: p.id, url: p.url, label: p.type, sub: p.fileName }))} empty="FMG has no photos for this product." />
          </div>
          <Site name="MarketTime" site={photos.markettime} />
          <Site name="Faire" site={photos.faire} />
        </div>
      )}
    </section>
  );
}
