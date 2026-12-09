"use client";

import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { FmgPhoto, ProductPhotos, SitePhoto, SitePhotos } from "@/lib/marketplacePhotos";
import type { PushLogRow, PushOutcome } from "@/lib/marketplacePush";

/**
 * On a product's Media tab: the photos MarketTime and Faire show, managed from
 * the product's own photos (the ones Sassy and Natural Inspirations show).
 *
 * The product's photos are the assumed set for each site.
 *   Faire       one button sets the listing's whole photo list: the ticked
 *               product photos first, in order, then any photos already on
 *               Faire that are ticked "Keep". Everything else on the listing is
 *               removed (lib/marketplaceImageSet.ts). A kept photo is also
 *               saved to this product's photos, so the stores show it too.
 *   MarketTime  one button sets its main image and extra images (up to 6):
 *               the ticked product photos in the product's own order, the
 *               first one as the main image (lib/marketplaceImageSetMt.ts).
 *               Extra images beyond those are taken off.
 * Which photos a site shows changes only when an owner or admin confirms. Every
 * change is logged and can be undone.
 *
 * The ORDER of each site's photos follows the product's: when the photos above
 * are dragged into a new order (`followOrder` goes up), the photos already on
 * MarketTime and on Faire are put in that order straight away, with no button.
 */

type Site = "markettime" | "faire";
type Loaded = ProductPhotos & { canPush: boolean; logReady: boolean; log: PushLogRow[] };

const SITE_NAME: Record<Site, string> = { markettime: "MarketTime", faire: "Faire" };
/** MarketTime holds a main image and 6 extra ones. */
const MT_MAX = 7;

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
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** A photo with a tick box (or, without one, just the photo). */
function Tile({
  url,
  label,
  sub,
  tone,
  checked,
  onToggle,
  disabled,
  radio,
  action,
}: {
  url: string;
  label: string;
  sub?: string;
  tone?: "ok" | "warn" | "muted";
  checked?: boolean;
  onToggle?: () => void;
  disabled?: boolean;
  radio?: boolean;
  /** A small text button under the photo. */
  action?: { label: string; onClick: () => void };
}) {
  return (
    <li className={clsx("w-[96px]", checked === false && !radio && "opacity-60")}>
      <div className="relative">
        <a href={url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-gray-200 bg-gray-50" title="Open full size">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={label} loading="lazy" className="h-[96px] w-[96px] object-contain" />
        </a>
        {onToggle && (
          <input
            type={radio ? "radio" : "checkbox"}
            checked={!!checked}
            disabled={disabled}
            onChange={onToggle}
            aria-label={label}
            className="absolute left-1.5 top-1.5 h-4 w-4 rounded border-gray-300 bg-white shadow"
          />
        )}
      </div>
      <div className="mt-0.5 truncate text-xs font-medium text-gray-700">{label}</div>
      {sub && (
        <div className={clsx("truncate text-[11px]", tone === "ok" ? "text-emerald-700" : tone === "warn" ? "text-red-700" : "text-gray-500")}>{sub}</div>
      )}
      {action && (
        <button type="button" disabled={disabled} onClick={action.onClick} className="text-[11px] font-medium text-gray-700 underline hover:text-gray-900 disabled:opacity-50">
          {action.label}
        </button>
      )}
    </li>
  );
}

function Shell({ name, site, children }: { name: string; site: SitePhotos; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-200 p-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <h4 className="text-sm font-semibold text-gray-900">{name}</h4>
        {site.listed && <span className="text-xs text-gray-500">shows {count(site.photos.length, "photo")} now</span>}
      </div>
      {site.error ? <p className="mt-1 text-sm text-red-700">{site.error}</p> : !site.listed ? <p className="mt-1 text-sm text-gray-500">{site.note}</p> : children}
    </div>
  );
}

const Label = ({ children }: { children: React.ReactNode }) => <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-gray-500">{children}</div>;

export default function MarketplacePhotos({
  sku,
  onMedia = false,
  photosKey = "",
  followOrder = 0,
  onSaved,
}: {
  sku: string;
  onMedia?: boolean;
  /** Goes up each time the product's photos are dragged into a new order: MarketTime's and Faire's photos are then put in that order. */
  followOrder?: number;
  /** Changes when the product's own photos change, so the sites are read again. */
  photosKey?: string;
  /** Called after a change goes through: a kept Faire photo is now one of the product's photos. */
  onSaved?: () => void | Promise<void>;
}) {
  const [photos, setPhotos] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ tone: "ok" | "check"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reads, setReads] = useState(0);
  // Faire: product photos left OUT, and Faire's own photos to KEEP. Both start empty:
  // every product photo is used, and nothing that is only on Faire is kept.
  const [skip, setSkip] = useState<string[]>([]);
  const [keep, setKeep] = useState<string[]>([]);
  // MarketTime: product photos left OUT. The first ticked one is the main image.
  const [mtSkip, setMtSkip] = useState<string[]>([]);
  const [asking, setAsking] = useState<Site | null>(null);
  // The product's photos were just reordered and MarketTime is being put in the same order.
  const [following, setFollowing] = useState(false);
  const locked = busy !== null || following;

  useEffect(() => {
    if (!followOrder) return;
    let live = true;
    void (async () => {
      setFollowing(true);
      setAsking(null);
      setError(null);
      setDone(null);
      try {
        type Followed = { status: "none" | "ok" | "check" | "held"; detail: string | null };
        const o = await call<Record<Site, Followed>>("POST", "/api/marketplace/push", { action: "photo-order", sku });
        if (!live) return;
        const sites = (["markettime", "faire"] as Site[]).filter((s) => o[s].status !== "none");
        const ok = sites.filter((s) => o[s].status === "ok").map((s) => SITE_NAME[s]);
        const notes = sites.filter((s) => o[s].status !== "ok").map((s) => o[s].detail ?? `Check ${SITE_NAME[s]}'s photos.`);
        const text = [ok.length ? `${ok.join(" and ")} now ${ok.length > 1 ? "show their" : "shows its"} photos in the new order.` : "", ...notes].filter(Boolean).join(" ");
        if (text) setDone({ tone: notes.length ? "check" : "ok", text });
        if (sites.length) setReads((n) => n + 1);
      } catch (e) {
        if (live) setError(`The sites' photos weren't put in the new order: ${e instanceof Error ? e.message : "use the Update buttons below."}`);
      } finally {
        if (live) setFollowing(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [followOrder, sku]);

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
  }, [sku, reads, photosKey]);

  async function send(key: string, body: Record<string, unknown>, okText: string) {
    setBusy(key);
    setAsking(null);
    setError(null);
    setDone(null);
    try {
      const o = await call<PushOutcome>("POST", "/api/marketplace/push", body);
      setDone(o.status === "ok" ? { tone: "ok", text: okText } : { tone: "check", text: o.detail ?? "Check the listing." });
      setSkip([]);
      setKeep([]);
      // Photos kept from Faire were just saved to this product, so show them above straight away.
      await Promise.resolve(onSaved?.()).catch(() => undefined);
      setReads((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't go through.");
      setBusy(null);
    }
  }

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  /* What the Faire button would do, worked out from the ticks. */
  const faire = useMemo(() => {
    if (!photos) return null;
    const site = photos.faire.photos.filter((p): p is SitePhoto & { id: string } => !!p.id);
    const used = photos.fmg.filter((p) => !skip.includes(p.id));
    // Product photos FMG already put on Faire are reused, not sent again.
    const taken = new Set<string>();
    const slots = used.map((p) => {
      const have = site.find((s) => s.fmgUrl === p.url && !taken.has(s.id));
      if (have) taken.add(have.id);
      return { photo: p, have: have?.id ?? null };
    });
    const own = site.filter((s) => !taken.has(s.id));
    const kept = own.filter((s) => keep.includes(s.id));
    const add = slots.filter((s) => !s.have).length;
    const remove = own.length - kept.length;
    const order = [...slots.map((s) => s.have), ...kept.map((s) => s.id)];
    const inStep = add === 0 && remove === 0 && order.join() === site.map((s) => s.id).join();
    return { site, used, slots, own, kept, add, remove, inStep, total: slots.length + kept.length };
  }, [photos, skip, keep]);

  const canPush = !!photos?.canPush && !!photos.logReady;
  const fmg: FmgPhoto[] = photos?.fmg ?? [];
  /* What MarketTime would be sent: the ticked photos in the product's order, the first as the main image, 7 at most. */
  const mtSend = fmg.filter((p) => !mtSkip.includes(p.id)).slice(0, MT_MAX);
  const mtNow = photos?.markettime.photos.length ?? 0;

  return (
    <section>
      <h3 className="text-sm font-semibold text-gray-900">{onMedia ? "On MarketTime and Faire" : "Photos"}</h3>
      <p className="mt-0.5 text-xs text-gray-500">
        This product&apos;s photos are the ones each site should show. MarketTime and Faire keep their own copies, so they change only when someone updates them
        here. Click a photo to open it full size.
      </p>
      {following && <p className="mt-2 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">Putting MarketTime&apos;s and Faire&apos;s photos in the new order… this takes up to a minute.</p>}
      {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {done && (
        <p className={clsx("mt-2 rounded-lg px-3 py-2 text-sm", done.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900")}>{done.text}</p>
      )}
      {photos?.canPush && !photos.logReady && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">The push log isn&apos;t set up yet, so photo changes are switched off.</p>
      )}
      {!photos || !faire ? (
        !error && <p className="mt-2 text-sm text-gray-500">Reading the photos…</p>
      ) : (
        <div className="mt-3 space-y-4">
          {/* ── Faire: the whole list ── */}
          <Shell name="Faire" site={photos.faire}>
            {!photos.faire.pushable ? (
              <>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {photos.faire.photos.map((p, i) => (
                    <Tile key={`${i}-${p.url}`} url={p.url} label={p.label} />
                  ))}
                </ul>
                {photos.faire.note && <p className="mt-2 text-xs text-gray-500">{photos.faire.note}</p>}
              </>
            ) : (
              <>
                <Label>
                  This product&apos;s photos · shown first, in this order.{" "}
                  {onMedia ? "Drag the photos at the top of this tab to change the order: Faire follows." : "The order is set on the product's Media tab."}
                </Label>
                {fmg.length ? (
                  <ul className="mt-1.5 flex flex-wrap gap-2">
                    {fmg.map((p) => {
                      const on = !skip.includes(p.id);
                      const slot = faire.slots.find((s) => s.photo.id === p.id);
                      return (
                        <Tile
                          key={p.id}
                          url={p.url}
                          label={p.type}
                          checked={on}
                          disabled={!canPush || locked}
                          onToggle={canPush ? () => setSkip((cur) => toggle(cur, p.id)) : undefined}
                          sub={!on ? "Left out" : slot?.have ? "On Faire" : "Will be added"}
                          tone={on && slot?.have ? "ok" : "muted"}
                        />
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-gray-500">This product has no photos yet. Add some above.</p>
                )}

                {faire.own.length > 0 && (
                  <>
                    <Label>Only on Faire · tick the ones to keep; they go after the photos above and are saved to this product&apos;s photos</Label>
                    <ul className="mt-1.5 flex flex-wrap gap-2">
                      {faire.own.map((p) => {
                        const on = keep.includes(p.id);
                        return (
                          <Tile
                            key={p.id}
                            url={p.url}
                            label={p.label}
                            checked={on}
                            disabled={!canPush || locked}
                            onToggle={canPush ? () => setKeep((cur) => toggle(cur, p.id)) : undefined}
                            sub={on ? "Keep and save here" : "Will be removed"}
                            tone={on ? "ok" : "warn"}
                          />
                        );
                      })}
                    </ul>
                  </>
                )}
                {photos.faire.photos.some((p) => !p.id) && (
                  <p className="mt-2 text-xs text-gray-500">This listing also has photos attached to one option only. Those are left as they are.</p>
                )}

                {canPush ? (
                  <div className="mt-3">
                    {faire.inStep ? (
                      <p className="text-sm text-emerald-700">Faire already shows exactly these photos in this order.</p>
                    ) : faire.total === 0 ? (
                      <p className="text-sm text-red-700">A listing needs at least one photo. Tick one to use or one to keep.</p>
                    ) : asking === "faire" ? (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
                        <span className="min-w-0 flex-1">
                          Faire will show {count(faire.total, "photo")}: {faire.add ? `${faire.add} added, ` : ""}
                          {faire.remove ? `${faire.remove} removed, ` : ""}
                          {faire.total - faire.add} already there. Removed photos are saved first, so this can be undone.
                          {faire.kept.length ? ` ${count(faire.kept.length, "kept photo")} will also be saved to this product's photos and show on the store.` : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void send("faire", { action: "photos", sku, site: "faire", use: faire.used.map((p) => p.id), keep: faire.kept.map((p) => p.id) }, "Faire now shows these photos.")
                          }
                          className="rounded-lg bg-gray-900 px-2.5 py-1 text-sm font-medium text-white hover:bg-gray-800"
                        >
                          Update Faire
                        </button>
                        <button type="button" onClick={() => setAsking(null)} className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-sm font-medium text-gray-700 hover:bg-gray-50">
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => setAsking("faire")}
                        className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-40"
                      >
                        {busy === "faire"
                          ? "Updating Faire… this takes up to a minute"
                          : `Update Faire's photos (${[faire.add && `add ${faire.add}`, faire.remove && `remove ${faire.remove}`].filter(Boolean).join(", ") || "reorder"})`}
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-gray-500">Owners and admins can change a site&apos;s photos.</p>
                )}
              </>
            )}
          </Shell>

          {/* ── MarketTime: the main image and the extras ── */}
          <Shell name="MarketTime" site={photos.markettime}>
            <Label>On MarketTime now</Label>
            {photos.markettime.photos.length ? (
              <ul className="mt-1.5 flex flex-wrap gap-2">
                {photos.markettime.photos.map((p, i) => (
                  <Tile key={`${i}-${p.url}`} url={p.url} label={p.label} />
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-gray-500">The MarketTime listing has no photo.</p>
            )}
            {fmg.length > 0 ? (
              <>
                <Label>
                  This product&apos;s photos · tick up to {MT_MAX}; the first is the main image.{" "}
                  {onMedia ? "Drag the photos at the top of this tab to change the order: MarketTime follows." : "The order is set on the product's Media tab."}
                </Label>
                <ul className="mt-1.5 flex flex-wrap gap-2">
                  {fmg.map((p) => {
                    const on = !mtSkip.includes(p.id);
                    const place = mtSend.findIndex((x) => x.id === p.id);
                    return (
                      <Tile
                        key={p.id}
                        url={p.url}
                        label={p.type}
                        checked={on}
                        disabled={!canPush || locked}
                        onToggle={canPush ? () => setMtSkip((cur) => toggle(cur, p.id)) : undefined}
                        sub={!on ? "Left out" : place === 0 ? "Main image" : place > 0 ? `Extra ${place}` : "Over the limit"}
                        tone={!on ? "muted" : place === 0 ? "ok" : place > 0 ? "muted" : "warn"}
                      />
                    );
                  })}
                </ul>
                {canPush ? (
                  <div className="mt-3">
                    {!mtSend.length ? (
                      <p className="text-sm text-red-700">Tick at least one photo. MarketTime&apos;s main image can&apos;t be removed from here.</p>
                    ) : asking === "markettime" ? (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
                        <span className="min-w-0 flex-1">
                          MarketTime will show {count(mtSend.length, "photo")}: the main image{mtSend.length > 1 ? ` and ${count(mtSend.length - 1, "extra image")}` : ""}.
                          {mtNow > mtSend.length ? ` ${count(mtNow - mtSend.length, "extra image")} on MarketTime now will be taken off.` : ""} Photos already in the right place
                          aren&apos;t sent again. Anything replaced or removed is saved first, so this can be undone.
                        </span>
                        <button
                          type="button"
                          onClick={() => void send("markettime", { action: "photos", sku, site: "markettime", use: mtSend.map((x) => x.id) }, "MarketTime now shows these photos.")}
                          className="rounded-lg bg-gray-900 px-2.5 py-1 text-sm font-medium text-white hover:bg-gray-800"
                        >
                          Update MarketTime
                        </button>
                        <button type="button" onClick={() => setAsking(null)} className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-sm font-medium text-gray-700 hover:bg-gray-50">
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => setAsking("markettime")}
                        className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-40"
                      >
                        {busy === "markettime" ? "Updating MarketTime… this takes up to a minute" : `Update MarketTime's photos (${count(mtSend.length, "photo")})`}
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-gray-500">Owners and admins can change a site&apos;s photos.</p>
                )}
              </>
            ) : (
              <p className="mt-2 text-sm text-gray-500">This product has no photos yet. Add some above.</p>
            )}
            {photos.markettime.note && <p className="mt-2 text-xs text-gray-500">{photos.markettime.note}</p>}
          </Shell>

          {photos.log.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Earlier photo changes</div>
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
                          disabled={locked}
                          onClick={() => void send(r.id, { action: "undo", id: r.id }, `Undone: ${SITE_NAME[r.site]} shows what it did before that change.`)}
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
