"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { DESCRIPTION_MAX, SITE_NAME, plainText, type PushSite } from "@/lib/marketplacePushRules";
import type { CheckState, CompareRow } from "@/lib/marketplaceCompare";

/**
 * On a product's Details tab: under the fields MarketTime and Faire also hold
 * (descriptions, barcode, the two prices), a line saying whether each site's
 * listing matches what FMG has saved.
 *
 * This component only reports, and its link opens the Marketplaces tab, where
 * a person previews and pushes by hand. A field marked LIVE is one someone has
 * already pushed to that site: saving it sends it there (the product page does
 * that after its save; see lib/marketplaceLive.ts).
 */

export type SiteField = "description" | "short" | "upc" | "wholesale" | "retail";

/** A field someone has made live on a site (lib/marketplaceLive.ts). */
type Live = { site: PushSite; field: string; held_reason: string | null };
type Ctx = { row: CompareRow | null; live: Live[]; paused: boolean; open: () => void };
const StatusContext = createContext<Ctx | null>(null);

const SITES: PushSite[] = ["markettime", "faire"];
/** Faire's short description holds 75 characters. */
const SHORT_MAX: Partial<Record<PushSite, number>> = { faire: 75 };

const WORDS: Record<CheckState, string> = { same: "matches", different: "different", missing: "missing there", info: "not compared" };

/** Reads the product's listings once and hands them to every field line below it. */
export function MarketplaceStatusProvider({
  sku,
  tick = 0,
  onOpen,
  children,
}: {
  sku: string | null;
  /** Bumped after a save reached the live listings, to read them again. */
  tick?: number;
  onOpen: () => void;
  children: ReactNode;
}) {
  const [row, setRow] = useState<CompareRow | null>(null);
  const [live, setLive] = useState<Live[]>([]);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!sku) return;
    let on = true;
    void (async () => {
      try {
        const { data } = await supabaseBrowser().auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/marketplace/compare?sku=${encodeURIComponent(sku)}`, {
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const json = (await res.json().catch(() => null)) as { row?: CompareRow | null; live?: Live[]; livePaused?: boolean } | null;
        if (!on || !res.ok) return;
        setRow(json?.row ?? null);
        setLive(json?.live ?? []);
        setPaused(json?.livePaused === true);
      } catch {
        // The Details tab works without it; the Marketplaces tab reports site errors.
      }
    })();
    return () => {
      on = false;
    };
  }, [sku, tick]);

  const mine = !!sku && row?.sku.toUpperCase() === sku.toUpperCase();
  return <StatusContext.Provider value={{ row: mine ? row : null, live: mine ? live : [], paused, open: onOpen }}>{children}</StatusContext.Provider>;
}

/**
 * One field's line. `value` (the text being typed) adds a live character count
 * against each site's limit; the match itself is against what FMG has saved.
 */
export function SiteFieldStatus({ field, value, className }: { field: SiteField; value?: string; className?: string }) {
  const ctx = useContext(StatusContext);
  if (!ctx?.row) return null;
  const { row } = ctx;

  const parts = SITES.flatMap((site) => {
    const check = row[site]?.checks.find((c) => c.key === field);
    if (!check) return [];
    const max = field === "description" ? DESCRIPTION_MAX[site] : field === "short" ? SHORT_MAX[site] : undefined;
    const length = value !== undefined && max ? plainText(value).length : null;
    // The Details tab's "short" and "description" are the only names that differ from the push fields.
    const isLive = ctx.live.find((l) => l.site === site && l.field === field) ?? null;
    return [{ site, state: check.state, max, length, live: isLive }];
  });
  if (!parts.length) return null;

  const needsPush = parts.some((p) => p.state === "different" || p.state === "missing");

  return (
    <p className={clsx("mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-gray-500", className)}>
      {parts.map((p) => (
        <span key={p.site} className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className={clsx(
              "h-1.5 w-1.5 rounded-full",
              p.state === "same" && "bg-emerald-500",
              (p.state === "different" || p.state === "missing") && "bg-amber-500",
              p.state === "info" && "bg-gray-300",
            )}
          />
          <span>
            {SITE_NAME[p.site]}: {WORDS[p.state]}
            {p.live && (
              <span
                className={clsx("ml-1 rounded px-1 py-px text-[10px] font-semibold uppercase tracking-wide", p.live.held_reason || ctx.paused ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800")}
                title={
                  ctx.paused
                    ? "Live updates are paused for every product."
                    : p.live.held_reason
                      ? `The last change was held, not sent: ${p.live.held_reason}`
                      : `Live: saving this field sends it to ${SITE_NAME[p.site]}.`
                }
              >
                {ctx.paused ? "Live paused" : p.live.held_reason ? "Live · held" : "Live"}
              </span>
            )}
            {p.length !== null && p.max ? (
              <span className={clsx(p.length > p.max && "font-medium text-red-700")}>
                {" "}
                ({p.length.toLocaleString("en-US")} of {p.max.toLocaleString("en-US")})
              </span>
            ) : null}
          </span>
        </span>
      ))}
      <button type="button" onClick={ctx.open} className="font-medium text-gray-700 underline hover:text-gray-900" title="Compared with what FMG has saved. Nothing is sent to a site until someone pushes it from the Marketplaces tab.">
        {needsPush ? "Review and push" : "Marketplaces"}
      </button>
    </p>
  );
}
