"use client";

/* ════════════════════════════════════════════════════════════
   Where products are live: our own store (shoppers, wholesale),
   MarketTime and Faire. Used for one product (the Marketplaces
   tab, with the changes already ticked) and for many (Products).

   Pick the places → review exactly what each site will get →
   go, one listing at a time, each with its own result.
   ════════════════════════════════════════════════════════════ */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, Loader2, X } from "lucide-react";
import clsx from "clsx";

import type { StorefrontChannel } from "@/components/inventory/types";
import type { ListingOutcome, ListingRow } from "@/lib/marketplaceListing";
import { LISTING_LABEL, nameProblem, NAME_MAX } from "@/lib/marketplaceListingRules";
import { SITE_NAME, type PushSite } from "@/lib/marketplacePushRules";
import { callJson, channelOf, onShoppers, onWholesale, STORE_NAME } from "./productApi";

export type PublishProduct = { part: string; name: string; brand: "NI" | "Sassy"; channel: StorefrontChannel; archived: boolean };
export type Place = "shoppers" | "wholesale" | PushSite;
/** The places to change, and whether the product should be live there. */
export type Wants = Partial<Record<Place, boolean>>;

const SITES: PushSite[] = ["markettime", "faire"];
const PLACES: { key: Place; label: string; sub: string }[] = [
  { key: "shoppers", label: "Our store, shoppers", sub: "Natural Inspirations or Sassy, by the product's brand" },
  { key: "wholesale", label: "Our store, wholesale", sub: "Approved wholesale accounts" },
  { key: "markettime", label: "MarketTime", sub: "Reps and retailers" },
  { key: "faire", label: "Faire", sub: "Retailers" },
];
const FIELD = "w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/25";

type Edit = { name: string; typeId: string };
type Result = { tone: "ok" | "check" | "error"; text: string };
const id = (site: string, part: string) => `${site}|${part}`;

export default function PublishModal({
  products: given,
  wants: chosen,
  saveChannel,
  onClose,
  onChanged,
}: {
  products: PublishProduct[];
  /** Already chosen (the product page). Without it, the first step asks. */
  wants?: Wants;
  saveChannel: (part: string, channel: StorefrontChannel) => Promise<void>;
  onClose: () => void;
  onChanged: () => void;
}) {
  // As they were when this opened: saving one must not redraw the review under its own results.
  const [products] = useState(given);
  const [wants, setWants] = useState<Wants | null>(chosen ?? null);
  const [picked, setPicked] = useState<Place[]>([]);
  const [mode, setMode] = useState<"live" | "down">("live");
  const [rows, setRows] = useState<Partial<Record<PushSite, ListingRow[]>>>({});
  const [errors, setErrors] = useState<Partial<Record<PushSite, string>>>({});
  const [canList, setCanList] = useState(true);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [keepHidden, setKeepHidden] = useState(false);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [results, setResults] = useState<Record<string, Result>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  const sites = wants ? SITES.filter((s) => wants[s] !== undefined) : [];
  const siteKey = sites.join(",");
  const partsKey = products.map((p) => p.part).join(",");

  useEffect(() => {
    if (!siteKey) return;
    let on = true;
    for (const site of siteKey.split(",") as PushSite[]) {
      callJson<{ rows: ListingRow[]; canList: boolean }>(`/api/marketplace/listing?site=${site}&skus=${encodeURIComponent(partsKey)}`)
        .then((j) => {
          if (!on) return;
          setCanList(j.canList);
          setEdits((cur) => ({ ...cur, ...Object.fromEntries(j.rows.filter((r) => r.plan).map((r) => [id(site, r.sku), { name: r.plan!.name, typeId: r.plan!.typeId ?? "" }])) }));
          setRows((cur) => ({ ...cur, [site]: j.rows }));
        })
        .catch((e) => on && setErrors((cur) => ({ ...cur, [site]: e instanceof Error ? e.message : `${SITE_NAME[site]} couldn't be read.` })));
    }
    return () => {
      on = false;
    };
  }, [siteKey, partsKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  /* ── Our own store ── */
  const storeWanted = !!wants && (wants.shoppers !== undefined || wants.wholesale !== undefined);
  const channelFor = (p: PublishProduct) => channelOf(wants?.shoppers ?? onShoppers(p.channel), wants?.wholesale ?? onWholesale(p.channel));
  const storeJobs = storeWanted ? products.filter((p) => channelFor(p) !== p.channel) : [];
  const storeStop = (p: PublishProduct) => (p.archived && channelFor(p) !== "off" ? "It's archived. Restore it first." : null);

  /* ── The marketplaces ── */
  /** Why this one won't be sent, or null when it will. `same`: there is nothing to do. */
  const stop = (site: PushSite, r: ListingRow): { same?: true; why: string[] } | null => {
    const live = wants![site]!;
    const p = products.find((x) => x.part === r.sku)!;
    if (r.state === "pending") return { why: [r.blocked ?? "Refresh to verify the earlier request."] };
    if (live && r.state === "live") return { same: true, why: ["Already live."] };
    if (!live && r.state !== "live") return { same: true, why: [r.state === "none" ? "Not listed there." : "Already off."] };
    if (r.blocked) return { why: [r.blocked] };
    if (live && p.archived) return { why: ["It's archived. Restore it first."] };
    if (!r.plan) return null;
    const e = edits[id(site, r.sku)];
    const why = [...r.plan.problems];
    const n = nameProblem(site, e?.name ?? "");
    if (n) why.push(n);
    if (site === "faire" && !e?.typeId) why.push("Choose a Faire product type.");
    return why.length ? { why } : null;
  };
  const jobs = sites.flatMap((site) => (rows[site] ?? []).filter((r) => !stop(site, r) && !skip.has(id(site, r.sku))).map((r) => ({ site, r })));
  const storeGo = storeJobs.filter((p) => !storeStop(p) && !skip.has(id("store", p.part)));
  const reading = sites.some((s) => !rows[s] && !errors[s]);
  const total = (canList ? jobs.length : 0) + storeGo.length;
  const anyNew = canList && jobs.some((j) => j.site === "markettime" && j.r.plan);

  async function go() {
    const note = (key: string, r: Result) => setResults((cur) => ({ ...cur, [key]: r }));
    for (const p of storeGo) {
      const key = id("store", p.part);
      setBusy(key);
      try {
        await saveChannel(p.part, channelFor(p));
        note(key, { tone: "ok", text: "Saved" });
      } catch (e) {
        note(key, { tone: "error", text: e instanceof Error ? e.message : "It wasn't saved." });
      }
    }
    for (const { site, r } of canList ? jobs : []) {
      const key = id(site, r.sku);
      setBusy(key);
      try {
        const out = await callJson<ListingOutcome>("/api/marketplace/listing", {
          site,
          sku: r.sku,
          live: wants![site]! && !(r.plan && keepHidden),
          seen: r.state,
          target: r.target,
          allowUntracked: site === "markettime" && !!r.untracked && !!confirmed[key],
          publishOnCreate: site === "faire" && !!r.plan && !!confirmed[key] && !keepHidden,
          ...(r.plan ? { name: edits[key].name, typeId: edits[key].typeId || null } : {}),
        });
        const word = out.state === "hidden" && site === "faire" ? "Saved in Faire, still hidden."
          : out.state === "hidden" && r.plan ? "Created, hidden." : LISTING_LABEL[out.state] + ".";
        note(key, { tone: out.notes.length ? "check" : "ok", text: [word, ...out.notes].join(" ") });
      } catch (e) {
        note(key, { tone: "error", text: e instanceof Error ? e.message : "It didn't go through." });
      }
    }
    setBusy(null);
    setFinished(true);
    onChanged();
  }

  const many = products.length > 1;
  const locked = busy !== null || finished;

  const status = (key: string) => {
    if (busy === key) {
      return (
        <p className="flex items-center gap-1 text-xs text-gray-500">
          <Loader2 size={12} className="animate-spin" /> Sending…
        </p>
      );
    }
    const r = results[key];
    if (!r) return null;
    return (
      <p className={clsx("text-xs font-medium", r.tone === "ok" && "text-emerald-700", r.tone === "check" && "text-amber-800", r.tone === "error" && "text-red-700")}>
        {r.tone === "ok" && <Check size={12} className="mr-1 inline" />}
        {r.text}
      </p>
    );
  };
  const tick = (key: string, label: string) => (
    <input
      type="checkbox"
      aria-label={`Include ${label}`}
      checked={!skip.has(key)}
      disabled={locked}
      onChange={() =>
        setSkip((cur) => {
          const next = new Set(cur);
          if (!next.delete(key)) next.add(key);
          return next;
        })
      }
      className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300"
    />
  );
  const who = (part: string, name: string) => (
    <span className="min-w-0">
      <span className="font-mono text-xs text-gray-500">{part}</span> <span className="text-sm font-medium text-gray-900">{name}</span>
    </span>
  );

  // On the page itself: a glass card's blur would trap a fixed dialog inside the card.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={busy ? undefined : onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby="publish-title" className="relative flex max-h-full w-full max-w-3xl flex-col rounded-2xl border border-gray-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-gray-100 px-6 py-4">
          <div className="min-w-0">
            <h2 id="publish-title" className="text-base font-semibold text-gray-900">
              Where {many ? "they're" : "it's"} live
            </h2>
            <p className="mt-0.5 truncate text-xs text-gray-500">{many ? `${products.length} products` : `${products[0].part} ${products[0].name}`}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy !== null} aria-label="Close" className="rounded-full p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40">
            <X size={16} />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto px-6 py-5">
          {!wants ? (
            <>
              <div className="inline-flex rounded-lg border border-gray-200 p-0.5 text-sm">
                {(["live", "down"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={mode === m}
                    onClick={() => setMode(m)}
                    className={clsx("rounded-md px-3 py-1.5 font-medium transition", mode === m ? "bg-brand-700 text-white" : "text-gray-600 hover:text-gray-900")}
                  >
                    {m === "live" ? "Put live" : "Take down"}
                  </button>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {PLACES.map((p) => (
                  <label key={p.key} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-gray-200 px-3 py-2.5 hover:bg-gray-50">
                    <input
                      type="checkbox"
                      checked={picked.includes(p.key)}
                      onChange={(e) => setPicked((cur) => (e.target.checked ? [...cur, p.key] : cur.filter((x) => x !== p.key)))}
                      className="mt-0.5 h-4 w-4 rounded border-gray-300"
                    />
                    <span>
                      <span className="block text-sm font-medium text-gray-900">{p.label}</span>
                      <span className="block text-xs text-gray-500">{p.sub}</span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-gray-500">Places you leave unticked stay as they are.</p>
            </>
          ) : (
            <>
              {storeWanted && (
                <section>
                  <h3 className="text-sm font-semibold text-gray-900">Our own store</h3>
                  {!storeJobs.length && <p className="mt-1 text-sm text-gray-500">Nothing to change here.</p>}
                  <ul className="mt-1 divide-y divide-gray-100">
                    {storeJobs.map((p) => {
                      const key = id("store", p.part);
                      const why = storeStop(p);
                      const next = channelFor(p);
                      const to = next === "both" ? "shoppers and wholesale" : next === "d2c" ? "shoppers only" : "wholesale only";
                      return (
                        <li key={key} className="flex items-start gap-2.5 py-2">
                          {!why && tick(key, p.part)}
                          <div className="min-w-0 flex-1">
                            {who(p.part, p.name)}
                            <p className={clsx("text-xs", why ? "text-red-700" : "text-gray-500")}>
                              {why ?? (next === "off" ? `Comes off the ${STORE_NAME[p.brand]} store` : `On the ${STORE_NAME[p.brand]} store for ${to}`)}
                            </p>
                            {status(key)}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {sites.map((site) => (
                <section key={site}>
                  <h3 className="text-sm font-semibold text-gray-900">
                    {SITE_NAME[site]} <span className="font-normal text-gray-500">· {wants[site] ? "review publishing" : "take down"}</span>
                  </h3>
                  {errors[site] && <p className="mt-1 text-sm text-red-700">{errors[site]}</p>}
                  {!rows[site] && !errors[site] && (
                    <p className="mt-1 flex items-center gap-2 text-sm text-gray-500">
                      <Loader2 size={14} className="animate-spin" /> Reading {SITE_NAME[site]}…
                    </p>
                  )}
                  <ul className="mt-1 divide-y divide-gray-100">
                    {(rows[site] ?? []).map((r) => {
                      const key = id(site, r.sku);
                      const held = stop(site, r);
                      const p = products.find((x) => x.part === r.sku)!;
                      const edit = edits[key];
                      const max = NAME_MAX[site];
                      const done = !!results[key];
                      const direct = site === "faire" && r.plan && !r.untracked && r.plan.sends.find((v) => v.label === "Stock")?.value !== "0";
                      const untracked = site === "markettime" && r.untracked && r.state !== "deleted";
                      return (
                        <li key={key} className="flex items-start gap-2.5 py-2.5">
                          {!held && canList && tick(key, `${r.sku} on ${SITE_NAME[site]}`)}
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-x-2">
                              {who(r.sku, p.name)}
                              {!done && <span className="text-xs text-gray-500">{r.plan && wants[site] ? "New listing" : LISTING_LABEL[r.state]}</span>}
                            </div>
                            {r.target && <p className="break-all font-mono text-xs text-gray-500">{r.target} · {r.title}</p>}
                            {!done && wants[site] && r.instruction && <p className="text-xs text-gray-700">{r.instruction}</p>}
                            {!done && wants[site] && !r.plan && r.untracked && <p className="text-xs text-amber-800">No stock count. Verify availability before putting this listing live.</p>}
                            {!done && wants[site] && site === "faire" && r.plan && (
                              <p className="text-xs text-gray-700">FMG saves a draft with photos by default. Finish publishing drafts in Faire.</p>
                            )}
                            {!held && !done && wants[site] && (direct || untracked) && !(keepHidden && r.plan) && (
                              <label className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                <input type="checkbox" className="mt-0.5" disabled={locked} checked={!!confirmed[key]}
                                  onChange={(e) => setConfirmed((prev) => ({ ...prev, [key]: e.target.checked }))} />
                                {direct ? "Allow Faire to publish immediately on creation if accepted, before FMG verifies the result."
                                  : "Allow this item to go live without a stock count. Leave unchecked to keep it hidden."}
                              </label>
                            )}
                            {held && !done && (
                              <ul className={clsx("text-xs", held.same ? "text-gray-500" : "text-red-700")}>
                                {held.why.map((w) => (
                                  <li key={w}>{w}</li>
                                ))}
                              </ul>
                            )}
                            {r.plan && wants[site] && !done && edit && (
                              <>
                                <div className="flex flex-wrap gap-2">
                                  <label className="min-w-[220px] flex-1">
                                    <span className="mb-0.5 block text-[11px] font-medium text-gray-600">
                                      Name on {SITE_NAME[site]}
                                      {max ? ` (${edit.name.trim().length} of ${max})` : ""}
                                    </span>
                                    <input value={edit.name} disabled={locked} onChange={(e) => setEdits((cur) => ({ ...cur, [key]: { ...edit, name: e.target.value } }))} className={FIELD} />
                                  </label>
                                  {site === "faire" && (
                                    <label className="min-w-[180px]">
                                      <span className="mb-0.5 block text-[11px] font-medium text-gray-600">Product type{r.plan.like ? ` (from ${r.plan.like})` : ""}</span>
                                      <select value={edit.typeId} disabled={locked} onChange={(e) => setEdits((cur) => ({ ...cur, [key]: { ...edit, typeId: e.target.value } }))} className={FIELD}>
                                        <option value="">Choose…</option>
                                        {r.plan.types?.map((t) => (
                                          <option key={t.id} value={t.id}>
                                            {t.name}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  )}
                                </div>
                                {r.plan.warnings.map((w) => (
                                  <p key={w} className="flex items-start gap-1.5 text-xs text-amber-800">
                                    <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                                    {w}
                                  </p>
                                ))}
                                <details className="text-xs text-gray-600" open={!many}>
                                  <summary className="cursor-pointer font-medium text-gray-700">What it will say</summary>
                                  <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                                    {r.plan.sends.map((s) => (
                                      <div key={s.label} className="contents">
                                        <dt className="text-gray-500">{s.label}</dt>
                                        <dd className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-gray-900">{s.value}</dd>
                                      </div>
                                    ))}
                                  </dl>
                                </details>
                              </>
                            )}
                            {status(key)}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}

              {!canList && sites.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Only owners and admins can change MarketTime and Faire listings.</p>}
              {anyNew && !finished && (
                <label className="flex items-start gap-2 text-sm text-gray-700">
                  <input type="checkbox" checked={keepHidden} disabled={locked} onChange={(e) => setKeepHidden(e.target.checked)} className="mt-1" />
                  <span>
                    Create new listings hidden, so I can check them on the site first
                    <span className="block text-xs text-gray-500">Come back here and put them live when they look right.</span>
                  </span>
                </label>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-6 py-3">
          <p className="text-xs text-gray-500">
            {busy ? "Keep this open until it finishes. A new listing can take a minute or two." : wants && !finished ? "Taking something down hides it. It can go back up later." : ""}
          </p>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={onClose} disabled={busy !== null} className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-100 disabled:opacity-40">
              {finished ? "Done" : "Cancel"}
            </button>
            {!wants ? (
              <button
                type="button"
                disabled={!picked.length}
                onClick={() => setWants(Object.fromEntries(picked.map((k) => [k, mode === "live"])))}
                className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Review
              </button>
            ) : (
              !finished && (
                <button
                  type="button"
                  disabled={busy !== null || reading || !total}
                  onClick={() => void go()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {busy !== null && <Loader2 size={13} className="animate-spin" />}
                  {busy !== null ? "Working…" : reading ? "Checking…" : total ? `Make ${total} ${total === 1 ? "change" : "changes"}` : "Nothing to change"}
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
