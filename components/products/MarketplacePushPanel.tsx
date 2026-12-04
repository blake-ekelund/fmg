"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { SITE_NAME, selectionProblem, type PlanLine, type PushField, type PushSite } from "@/lib/marketplacePushRules";
import type { PushLogRow, PushOutcome, PushPlan } from "@/lib/marketplacePush";

/**
 * On a product's Marketplaces tab (Products): preview what pushing FMG's
 * description and prices to one site would change, push the chosen fields, and
 * undo a push from its log. Reads and writes go through /api/marketplace/push.
 *
 * A field pushed here goes LIVE on that site (later saves are sent on their
 * own; lib/marketplaceLive.ts). The panel marks live fields, shows why a live
 * change was held, and lets an owner or admin turn live off or pause it all.
 */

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

type LiveField = { field: PushField; held_reason: string | null; live_since: string };
type Preview = { plan: PlanWithLines; canPush: boolean; logReady: boolean; log: PushLogRow[]; live?: LiveField[]; liveReady?: boolean; livePaused?: boolean };
type PlanWithLines = PushPlan;

const value = (l: Pick<PlanLine, "kind">, v: string | number | null) =>
  v === null || v === "" ? "—" : l.kind === "money" && typeof v === "number" ? v.toLocaleString("en-US", { style: "currency", currency: "USD" }) : String(v);

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const ACTION_WORDS: Record<PlanLine["action"], string> = { change: "Will change", same: "Already matches", blocked: "Can't be pushed", skip: "Nothing to push" };

export default function MarketplacePushPanel({ sku, site, onPushed }: { sku: string; site: PushSite; onPushed: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [chosen, setChosen] = useState<PushField[]>([]);
  const [busy, setBusy] = useState<"preview" | "push" | string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ tone: "ok" | "check"; text: string } | null>(null);
  // 0 = closed. Each bump re-reads the listing.
  const [reads, setReads] = useState(0);

  useEffect(() => {
    if (reads === 0) return;
    let live = true;
    void (async () => {
      try {
        const j = await call<Preview>("GET", `/api/marketplace/push?sku=${encodeURIComponent(sku)}&site=${site}`);
        if (!live) return;
        setPreview(j);
        // Ticked to start: changes with nothing to look at twice.
        setChosen(j.plan.lines.filter((l) => l.action === "change" && !l.warning).map((l) => l.field));
        setError(null);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "The preview couldn't load.");
      } finally {
        if (live) setBusy(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [reads, sku, site]);

  const open = () => {
    setBusy("preview");
    setDone(null);
    setReads((n) => n + 1);
  };

  const say = (o: PushOutcome, ok: string) => setDone(o.status === "ok" ? { tone: "ok", text: ok } : { tone: "check", text: o.detail ?? "Check the listing." });

  async function push() {
    if (!preview) return;
    setBusy("push");
    setError(null);
    try {
      const seen = Object.fromEntries(preview.plan.lines.filter((l) => chosen.includes(l.field)).map((l) => [l.field, l.from]));
      const o = await call<PushOutcome>("POST", "/api/marketplace/push", { action: "push", sku, site, fields: chosen, seen });
      say(o, `Pushed to ${SITE_NAME[site]} and read back: the listing now holds FMG's values.`);
      onPushed();
      setReads((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The push didn't go through.");
      setBusy(null);
    }
  }

  async function undo(id: string) {
    setBusy(id);
    setError(null);
    try {
      const o = await call<PushOutcome>("POST", "/api/marketplace/push", { action: "undo", id });
      say(o, `Undone: ${SITE_NAME[site]} holds what it did before that push.`);
      onPushed();
      setReads((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The undo didn't go through.");
      setBusy(null);
    }
  }

  /** Stop sending this product's fields to this site on their own (all of them when no field is given). */
  async function liveOff(field?: PushField) {
    setBusy("live");
    setError(null);
    try {
      await call("POST", "/api/marketplace/push", { action: "live-off", sku, site, fields: field ? [field] : [] });
      setDone({ tone: "ok", text: `Live is off${field ? " for that field" : ""}. ${SITE_NAME[site]} changes only when someone pushes.` });
      onPushed();
      setReads((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save.");
      setBusy(null);
    }
  }

  async function pauseAll(paused: boolean) {
    setBusy("live");
    setError(null);
    try {
      await call("POST", "/api/marketplace/push", { action: "pause", paused });
      setDone({ tone: "ok", text: paused ? "Live updates are paused for every product on both sites." : "Live updates are back on." });
      onPushed();
      setReads((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save.");
      setBusy(null);
    }
  }

  if (reads === 0) {
    return (
      <button
        type="button"
        onClick={open}
        className="mt-3 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
      >
        Preview a push to {SITE_NAME[site]}
      </button>
    );
  }

  const plan = preview?.plan ?? null;
  const problem = plan && chosen.length ? selectionProblem(plan.lines, chosen) : null;
  const changeable = plan?.lines.filter((l) => l.action === "change") ?? [];
  const live = preview?.live ?? [];

  return (
    <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-gray-900">Push FMG to {SITE_NAME[site]}</h4>
        <button type="button" disabled={busy !== null} onClick={open} className="text-xs font-medium text-gray-600 underline hover:text-gray-900 disabled:opacity-50">
          Read the listing again
        </button>
      </div>

      {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {done && (
        <p className={clsx("mt-2 rounded-lg px-3 py-2 text-sm", done.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900")}>{done.text}</p>
      )}

      {!plan ? (
        !error && <p className="mt-2 text-sm text-gray-500">Reading the listing from {SITE_NAME[site]}…</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-gray-500">
            Listing &ldquo;{plan.title}&rdquo; · {plan.status}. Only the ticked fields are sent; the name, photos and everything else stay as they are.
          </p>
          {preview?.liveReady && (
            <p className="mt-1 text-xs text-gray-500">
              A field goes <span className="font-medium text-gray-700">live</span> the first time it is pushed here: after that, saving it in FMG sends it to{" "}
              {SITE_NAME[site]} without another click. Big price jumps and anything edited on {SITE_NAME[site]} are held for a person instead.
            </p>
          )}
          {preview?.livePaused && (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Live updates are paused for every product. Pushing by hand still works.</p>
          )}
          <div className="mt-2 space-y-2">
            {plan.lines.map((l) => {
              const can = l.action === "change";
              const on = chosen.includes(l.field);
              return (
                <label
                  key={l.field}
                  className={clsx("block rounded-lg border bg-white p-2.5", can ? "cursor-pointer border-gray-200" : "border-gray-100", l.action === "blocked" && "border-red-200")}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={!can || !preview?.canPush || busy !== null}
                      checked={can && on}
                      onChange={(e) => setChosen((cur) => (e.target.checked ? [...cur, l.field] : cur.filter((f) => f !== l.field)))}
                      className="h-4 w-4 rounded border-gray-300"
                    />
                    <span className="text-sm font-medium text-gray-900">{l.label}</span>
                    <span
                      className={clsx(
                        "rounded-md px-1.5 py-0.5 text-xs font-medium",
                        l.action === "change" && "bg-amber-100 text-amber-800",
                        l.action === "same" && "bg-emerald-50 text-emerald-700",
                        l.action === "blocked" && "bg-red-100 text-red-800",
                        l.action === "skip" && "bg-gray-100 text-gray-600",
                      )}
                    >
                      {ACTION_WORDS[l.action]}
                    </span>
                    {live.some((x) => x.field === l.field) && (
                      <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">Live</span>
                    )}
                    {l.limit && <span className="ml-auto text-xs text-gray-500">{l.limit}</span>}
                  </div>
                  {live
                    .filter((x) => x.field === l.field)
                    .map((x) => (
                      <p key={x.field} className="mt-1 text-xs text-gray-500">
                        {x.held_reason ? (
                          <span className="font-medium text-amber-800">Held, not sent: {x.held_reason} </span>
                        ) : (
                          <>Saving this in FMG sends it here. </>
                        )}
                        {preview?.canPush && (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={(e) => {
                              e.preventDefault();
                              void liveOff(l.field);
                            }}
                            className="font-medium text-gray-700 underline hover:text-gray-900 disabled:opacity-50"
                          >
                            Turn live off
                          </button>
                        )}
                      </p>
                    ))}
                  {l.reason && <p className={clsx("mt-1 text-xs", l.action === "blocked" ? "text-red-700" : "text-gray-500")}>{l.reason}</p>}
                  {l.warning && <p className="mt-1 text-xs font-medium text-amber-800">{l.warning}</p>}
                  {can && (
                    <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">On {SITE_NAME[site]} now</div>
                        <div className="mt-0.5 max-h-36 overflow-y-auto whitespace-pre-wrap break-words text-gray-600">{value(l, l.from)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">FMG will send</div>
                        <div className="mt-0.5 max-h-36 overflow-y-auto whitespace-pre-wrap break-words text-gray-900">{value(l, l.to)}</div>
                      </div>
                    </div>
                  )}
                </label>
              );
            })}
          </div>

          {!preview?.logReady && (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              The push log isn&apos;t set up yet, so pushes are switched off. Previews still work.
            </p>
          )}
          {problem && chosen.length > 0 && <p className="mt-2 text-sm text-red-700">{problem}</p>}

          {preview?.canPush ? (
            <button
              type="button"
              disabled={busy !== null || !chosen.length || !!problem || !preview.logReady}
              onClick={() => void push()}
              className="mt-3 rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-40"
            >
              {busy === "push"
                ? `Pushing to ${SITE_NAME[site]}…`
                : !changeable.length
                  ? "Nothing to push"
                  : `Push ${chosen.length} ${chosen.length === 1 ? "change" : "changes"} to ${SITE_NAME[site]}`}
            </button>
          ) : (
            <p className="mt-2 text-xs text-gray-500">Owners and admins can push. This is a preview.</p>
          )}

          {preview?.canPush && preview.liveReady && (
            <p className="mt-3 text-xs text-gray-500">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void pauseAll(!preview.livePaused)}
                className="font-medium text-gray-700 underline hover:text-gray-900 disabled:opacity-50"
              >
                {preview.livePaused ? "Resume live updates for every product" : "Pause live updates for every product"}
              </button>
            </p>
          )}

          {preview && preview.log.length > 0 && (
            <div className="mt-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Earlier pushes to this listing</div>
              <ul className="mt-1 divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
                {preview.log.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 px-2.5 py-2 text-xs text-gray-600">
                    <span className="font-medium text-gray-900">{r.undo_of ? "Undo" : r.auto ? "Live update" : "Push"}</span>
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
                      preview.canPush &&
                      !r.undo_of &&
                      (r.status === "ok" || r.status === "check") && (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void undo(r.id)}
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
        </>
      )}
    </div>
  );
}
