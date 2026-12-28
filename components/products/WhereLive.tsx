"use client";

/* The "Where it's live" checklist at the top of a product's Marketplaces tab.
   Tick the places it should be live on, then review (PublishModal). */

import { useEffect, useState } from "react";
import clsx from "clsx";

import type { StorefrontChannel } from "@/components/inventory/types";
import type { ListingRow } from "@/lib/marketplaceListing";
import { LISTING_LABEL } from "@/lib/marketplaceListingRules";
import { SITE_NAME, type PushSite } from "@/lib/marketplacePushRules";
import PublishModal, { type Place, type PublishProduct, type Wants } from "./PublishModal";
import { callJson, onShoppers, onWholesale, STORE_NAME } from "./productApi";

const SITES: PushSite[] = ["markettime", "faire"];
type Read = { row?: ListingRow; error?: string };

export default function WhereLive({
  product,
  canEdit,
  onChannel,
  onChanged,
}: {
  product: PublishProduct;
  canEdit: boolean;
  onChannel: (c: StorefrontChannel) => void;
  /** A marketplace listing was created, put up or taken down. */
  onChanged: () => void;
}) {
  const [read, setRead] = useState<Partial<Record<PushSite, Read>>>({});
  const [canList, setCanList] = useState(false);
  const [ticks, setTicks] = useState<Wants>({});
  const [review, setReview] = useState<Wants | null>(null);
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let on = true;
    for (const site of SITES) {
      callJson<{ rows: ListingRow[]; canList: boolean }>(`/api/marketplace/listing?site=${site}&skus=${encodeURIComponent(product.part)}`)
        .then((j) => {
          if (!on) return;
          setCanList(j.canList);
          setRead((cur) => ({ ...cur, [site]: { row: j.rows[0] } }));
        })
        .catch((e) => on && setRead((cur) => ({ ...cur, [site]: { error: e instanceof Error ? e.message : "It couldn't be read." } })));
    }
    return () => {
      on = false;
    };
  }, [product.part, reads]);

  const store = STORE_NAME[product.brand];
  const siteLine = (site: PushSite): string => {
    const r = read[site];
    if (!r) return `Reading ${SITE_NAME[site]}…`;
    if (r.error) return `Couldn't be read: ${r.error}`;
    if (r.row?.blocked) return r.row.blocked;
    if (site === "faire" && r.row?.state === "hidden") return "Draft or hidden · review existing listing";
    return LISTING_LABEL[r.row?.state ?? "none"];
  };
  const shoppers = onShoppers(product.channel);
  const wholesale = onWholesale(product.channel);
  const places: { key: Place; label: string; now: boolean; line: string; off: boolean }[] = [
    { key: "shoppers", label: `${store}, shoppers`, now: shoppers, line: shoppers ? "Live" : "Off", off: !canEdit || product.archived },
    { key: "wholesale", label: `${store}, wholesale`, now: wholesale, line: wholesale ? "Live" : "Off", off: !canEdit || product.archived },
    ...SITES.map((site) => {
      const row = read[site]?.row;
      const now = row?.state === "live";
      return { key: site as Place, label: SITE_NAME[site], now, line: siteLine(site), off: !canList || !row || !!row.blocked || (product.archived && !now) };
    }),
  ];
  const wants: Wants = Object.fromEntries(places.filter((p) => !p.off && ticks[p.key] !== undefined && ticks[p.key] !== p.now).map((p) => [p.key, ticks[p.key]]));
  const count = Object.keys(wants).length;

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Where it&apos;s live</h2>
          <p className="text-xs text-gray-500">
            {product.archived ? "This product is archived, so it can only be taken down." : "Tick the places this product should be live on, then review."}
          </p>
        </div>
        {(canEdit || canList) && (
          <button
            type="button"
            disabled={!count}
            onClick={() => setReview(wants)}
            className="rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {count ? `Review ${count} ${count === 1 ? "change" : "changes"}` : "Review changes"}
          </button>
        )}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {places.map((p) => {
          const changed = wants[p.key] !== undefined;
          return (
            <label
              key={p.key}
              className={clsx(
                "flex items-start gap-2.5 rounded-xl border px-3 py-2.5",
                changed ? "border-amber-300 bg-amber-50/60" : "border-gray-200 bg-white",
                p.off ? "cursor-default" : "cursor-pointer hover:bg-gray-50",
              )}
            >
              <input
                type="checkbox"
                checked={p.off ? p.now : (ticks[p.key] ?? p.now)}
                disabled={p.off}
                onChange={(e) => setTicks((cur) => ({ ...cur, [p.key]: e.target.checked }))}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-900">{p.label}</span>
                <span className={clsx("block text-xs", p.line === "Live" ? "text-emerald-700" : "text-gray-500")}>
                  {p.line}
                  {changed ? ` → ${!wants[p.key] ? "off" : p.key === "faire" ? "review" : p.key === "markettime" && read.markettime?.row?.state === "deleted" ? "restore hidden" : "live"}` : ""}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      {review && (
        <PublishModal
          products={[product]}
          wants={review}
          saveChannel={async (_part, c) => onChannel(c)}
          onClose={() => {
            setReview(null);
            setTicks({});
          }}
          onChanged={() => {
            setReads((n) => n + 1);
            if (review.markettime !== undefined || review.faire !== undefined) onChanged();
          }}
        />
      )}
    </section>
  );
}
