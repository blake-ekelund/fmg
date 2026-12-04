"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { FmgPhoto, ProductPhotos, SitePhotos } from "@/lib/marketplacePhotos";
import type { PushLogRow, PushOutcome } from "@/lib/marketplacePush";

/**
 * On a product's Marketplaces tab (Products): FMG's photos beside the
 * images each site's listing shows now. The sites re-host what they are
 * given, so the pictures are compared by eye, not by file.
 *
 * Owners and admins can push one FMG photo at a time: to MarketTime as the
 * main image, or to Faire as an extra photo at the end. Each push is logged
 * and can be undone (lib/marketplaceImagePush.ts).
 */

type Site = "markettime" | "faire";
type Loaded = ProductPhotos & { canPush: boolean; logReady: boolean; log: PushLogRow[] };
type Tile = { key: string; url: string; label: string; sub?: string };

const SITE_NAME: Record<Site, string> = { markettime: "MarketTime", faire: "Faire" };
const ACTION: Record<Site, string> = { markettime: "Set as MarketTime main image", faire: "Add to Faire" };
const CONFIRM: Record<Site, string> = {
  markettime: "Replace MarketTime's main image with this photo? The current one is saved first, so it can be undone.",
  faire: "Add this photo to the end of the Faire listing's photos? It can be undone.",
};

async function call<T>(method: "GET" | "POST", url: string, body?: unknown): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(url, {
    method,
    cache: "no-store",
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "That didn't work. Try again.");
  return json;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Thumb({ url, label }: { url: string; label: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-gray-200 bg-gray-50" title="Open full size">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={label} loading="lazy" className="h-[92px] w-[92px] object-contain" />
    </a>
  );
}

function Strip({ tiles, empty }: { tiles: Tile[]; empty: string }) {
  if (!tiles.length) return <p className="mt-1 text-sm text-gray-500">{empty}</p>;
  return (
    <ul className="mt-1.5 flex flex-wrap gap-2">
      {tiles.map((t) => (
        <li key={t.key} className="w-[92px]">
          <Thumb url={t.url} label={t.label} />
          <div className="mt-0.5 truncate text-xs font-medium text-gray-700">{t.label}</div>
          {t.sub && <div className="truncate text-[11px] text-gray-500">{t.sub}</div>}
        </li>
      ))}
    </ul>
  );
}

function SiteRow({ name, site }: { name: string; site: SitePhotos }) {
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

export default function MarketplacePhotos({ sku, onMedia = false }: { sku: string; onMedia?: boolean }) {
  const [photos, setPhotos] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ tone: "ok" | "check"; text: string } | null>(null);
  // The photo and site waiting for a second click, and what is being sent.
  const [asking, setAsking] = useState<{ id: string; site: Site } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const j = await call<Loaded>("GET", `/api/marketplace/photos?sku=${encodeURIComponent(sku)}`);
        if (live) setPhotos(j);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "The photos couldn't load.");
      } finally {
        if (live) setBusy(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [sku, reads]);

  async function send(key: string, body: Record<string, unknown>, okText: string) {
    setBusy(key);
    setAsking(null);
    setError(null);
    setDone(null);
    try {
      const o = await call<PushOutcome>("POST", "/api/marketplace/push", body);
      setDone(o.status === "ok" ? { tone: "ok", text: okText } : { tone: "check", text: o.detail ?? "Check the listing." });
      setReads((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't go through.");
      setBusy(null);
    }
  }

  const sites: Site[] = photos ? (["markettime", "faire"] as Site[]).filter((s) => photos[s].listed && photos[s].pushable) : [];
  const canPush = !!photos?.canPush && !!photos.logReady && sites.length > 0;

  const fmgTile = (p: FmgPhoto) => (
    <li key={p.id} className="w-[92px]">
      <Thumb url={p.url} label={p.type} />
      <div className="mt-0.5 truncate text-xs font-medium text-gray-700">{p.type}</div>
      <div className="truncate text-[11px] text-gray-500">{p.fileName}</div>
      {canPush &&
        sites.map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy !== null}
            onClick={() => setAsking({ id: p.id, site: s })}
            className={clsx(
              "mt-1 w-full rounded-md border px-1 py-0.5 text-[11px] font-medium leading-tight disabled:opacity-50",
              asking?.id === p.id && asking.site === s ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 text-gray-700 hover:bg-gray-50",
            )}
          >
            {busy === `${p.id}:${s}` ? "Sending…" : s === "markettime" ? "MarketTime main" : "Add to Faire"}
          </button>
        ))}
    </li>
  );

  return (
    <section>
      <h3 className="text-sm font-semibold text-gray-900">{onMedia ? "On MarketTime and Faire" : "Photos"}</h3>
      <p className="mt-0.5 text-xs text-gray-500">
        {onMedia
          ? "Sassy and Natural Inspirations show the photos above as they are. MarketTime and Faire keep their own copies, which change only when a photo is pushed from here. Compare them by eye; click a photo to open it full size."
          : "FMG's photos beside what each site shows now. The sites keep their own copies, so compare them by eye. Click a photo to open it full size."}
      </p>
      {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {done && (
        <p className={clsx("mt-2 rounded-lg px-3 py-2 text-sm", done.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900")}>{done.text}</p>
      )}
      {!photos ? (
        !error && <p className="mt-2 text-sm text-gray-500">Reading the photos…</p>
      ) : (
        <div className="mt-3 space-y-4">
          <div>
            <div className="flex flex-wrap items-baseline gap-2">
              <h4 className="text-sm font-medium text-gray-900">{onMedia ? "This product's photos" : "FMG"}</h4>
              <span className="text-xs text-gray-500">{photos.fmg.length === 1 ? "1 photo" : `${photos.fmg.length} photos`}</span>
            </div>
            {photos.fmg.length ? <ul className="mt-1.5 flex flex-wrap gap-2">{photos.fmg.map(fmgTile)}</ul> : <p className="mt-1 text-sm text-gray-500">FMG has no photos for this product.</p>}
            {asking && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
                <span className="min-w-0 flex-1">{CONFIRM[asking.site]}</span>
                <button
                  type="button"
                  onClick={() =>
                    void send(
                      `${asking.id}:${asking.site}`,
                      { action: "image", sku, site: asking.site, assetId: asking.id },
                      asking.site === "markettime" ? "MarketTime's main image is now this photo." : "The photo was added to the Faire listing.",
                    )
                  }
                  className="rounded-lg bg-gray-900 px-2.5 py-1 text-sm font-medium text-white hover:bg-gray-800"
                >
                  {ACTION[asking.site]}
                </button>
                <button type="button" onClick={() => setAsking(null)} className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-sm font-medium text-gray-700 hover:bg-gray-50">
                  Cancel
                </button>
              </div>
            )}
            {photos.canPush && !photos.logReady && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">The push log isn&apos;t set up yet, so photo pushes are switched off.</p>
            )}
            {!photos.canPush && sites.length > 0 && <p className="mt-1 text-xs text-gray-500">Owners and admins can push a photo to a site.</p>}
          </div>
          <SiteRow name="MarketTime" site={photos.markettime} />
          <SiteRow name="Faire" site={photos.faire} />

          {photos.log.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Earlier photo pushes</div>
              <ul className="mt-1 divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
                {photos.log.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 px-2.5 py-2 text-xs text-gray-600">
                    <span className="font-medium text-gray-900">{r.undo_of ? "Undo" : SITE_NAME[r.site]}</span>
                    <span>{r.changes.map((c) => c.label.toLowerCase()).join(", ")}</span>
                    <span>
                      · {when(r.created_at)}
                      {r.user_name ? ` · ${r.user_name}` : ""}
                    </span>
                    {r.status === "failed" && <span className="text-red-700">Refused by the site</span>}
                    {r.status === "check" && <span className="text-amber-800">Needs a look</span>}
                    {r.status === "started" && <span className="text-amber-800">Didn&apos;t finish</span>}
                    {r.undone_at ? (
                      <span className="ml-auto text-gray-500">Undone</span>
                    ) : (
                      photos.canPush &&
                      !r.undo_of &&
                      (r.status === "ok" || r.status === "check") && (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void send(r.id, { action: "undo", id: r.id }, `Undone: ${SITE_NAME[r.site]} shows what it did before that push.`)}
                          className="ml-auto rounded-md border border-gray-200 px-2 py-0.5 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                        >
                          {busy === r.id ? "Undoing…" : "Undo"}
                        </button>
                      )
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
