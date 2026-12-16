"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { SITE_NAME, selectionProblem, type PlanLine, type PushField, type PushSite } from "@/lib/marketplacePushRules";
import type { PushLogRow, PushOutcome, PushPlan } from "@/lib/marketplacePush";
import type { CheckState, CompareRow, FieldCheck, SiteListing } from "@/lib/marketplaceCompare";

/**
 * A product's Marketplaces tab: ONE grid with FMG, MarketTime and Faire side
 * by side, and one button that pushes the ticked changes to both sites.
 *
 * The grid's values come from the comparison (/api/marketplace/compare, passed
 * in as `row`). What may be pushed comes from each site's plan
 * (/api/marketplace/push, read as soon as the tab opens, so there is no
 * separate preview step). Pushing is one POST per site, sent together.
 *
 * A field pushed here goes LIVE on that site (later saves are sent on their
 * own; lib/marketplaceLive.ts). Cells mark live fields, show why a live change
 * was held, and let an owner or admin turn live off or pause it all.
 */

export const SITES: PushSite[] = ["markettime", "faire"];

export const STATE_WORDS: Record<CheckState, string> = { same: "Matches", different: "Different", missing: "Missing on the site", info: "For reference" };
export const off = (c: FieldCheck) => c.state === "different" || c.state === "missing";

export function show(c: Pick<FieldCheck, "kind">, v: string | number | null): string {
  if (v === null || v === "") return "—";
  if (typeof v === "number") return c.kind === "money" ? v.toLocaleString("en-US", { style: "currency", currency: "USD" }) : String(v);
  return v;
}

export function SitePill({ listing }: { listing: SiteListing | null }) {
  if (!listing) return <span className="inline-flex rounded-md bg-brand-900/6 px-2 py-0.5 text-xs font-medium text-ink-muted">Not listed</span>;
  if (!listing.differences) return <span className="inline-flex rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Matches</span>;
  return (
    <span className="inline-flex rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
      {listing.differences === 1 ? "1 difference" : `${listing.differences} differences`}
    </span>
  );
}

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
type Preview = { plan: PushPlan; canPush: boolean; logReady: boolean; log: PushLogRow[]; live?: LiveField[]; liveReady?: boolean; livePaused?: boolean };
type Note = { tone: "ok" | "check" | "error"; text: string };
type Chosen = Record<PushSite, PushField[]>;

const NONE: Chosen = { markettime: [], faire: [] };
/** The order rows are shown in; anything new a site adds goes at the end. */
const ORDER = ["name", "description", "short", "wholesale", "retail", "case", "minimum", "increment", "upc", "photos"];

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const and = (names: string[]) => names.join(" and ");

export default function MarketplaceGrid({ row, onPushed }: { row: CompareRow; onPushed: () => void }) {
  const sku = row.sku;
  const listed = SITES.filter((s) => row[s]);
  const listedKey = listed.join(",");

  const [previews, setPreviews] = useState<Partial<Record<PushSite, Preview>>>({});
  const [planErrors, setPlanErrors] = useState<Partial<Record<PushSite, string>>>({});
  const [chosen, setChosen] = useState<Chosen>(NONE);
  const [busy, setBusy] = useState<"push" | "live" | string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Each bump reads both listings again.
  const [reads, setReads] = useState(0);

  useEffect(() => {
    const sites = listedKey ? (listedKey.split(",") as PushSite[]) : [];
    let live = true;
    void (async () => {
      const results = await Promise.allSettled(sites.map((s) => call<Preview>("GET", `/api/marketplace/push?sku=${encodeURIComponent(sku)}&site=${s}`)));
      if (!live) return;
      const next: Partial<Record<PushSite, Preview>> = {};
      const errors: Partial<Record<PushSite, string>> = {};
      const ticked: Chosen = { markettime: [], faire: [] };
      results.forEach((r, i) => {
        const s = sites[i];
        if (r.status === "rejected") {
          errors[s] = message(r.reason, "The listing couldn't be read.");
          return;
        }
        next[s] = r.value;
        // Ticked to start: changes with nothing to look at twice.
        ticked[s] = r.value.plan.lines.filter((l) => l.action === "change" && !l.warning).map((l) => l.field);
      });
      setPreviews(next);
      setPlanErrors(errors);
      setChosen(ticked);
      setLoaded(true);
      setBusy(null);
    })();
    return () => {
      live = false;
    };
  }, [reads, sku, listedKey]);

  /** After anything that changed a listing: re-read the comparison (the parent) and both plans. */
  const reread = () => {
    onPushed();
    setReads((n) => n + 1);
  };

  const canPush = SITES.some((s) => previews[s]?.canPush);
  const logReady = !SITES.some((s) => previews[s] && !previews[s]?.logReady);
  const liveReady = SITES.some((s) => previews[s]?.liveReady);
  const livePaused = SITES.some((s) => previews[s]?.livePaused);
  const lineFor = (s: PushSite, key: string): PlanLine | undefined => previews[s]?.plan.lines.find((l) => l.field === key);

  const targets = SITES.filter((s) => previews[s] && chosen[s].length > 0);
  const total = targets.reduce((n, s) => n + chosen[s].length, 0);
  const changeable = SITES.reduce((n, s) => n + (previews[s]?.plan.lines.filter((l) => l.action === "change").length ?? 0), 0);
  const problems = targets
    .map((s) => {
      const p = selectionProblem(previews[s]!.plan.lines, chosen[s]);
      return p ? `${SITE_NAME[s]}: ${p}` : null;
    })
    .filter((p): p is string => p !== null);

  async function push() {
    const sites = targets;
    setBusy("push");
    setNotes([]);
    const results = await Promise.allSettled(
      sites.map((s) => {
        const seen = Object.fromEntries(previews[s]!.plan.lines.filter((l) => chosen[s].includes(l.field)).map((l) => [l.field, l.from]));
        return call<PushOutcome>("POST", "/api/marketplace/push", { action: "push", sku, site: s, fields: chosen[s], seen });
      }),
    );
    setNotes(
      results.map((r, i): Note => {
        const name = SITE_NAME[sites[i]];
        if (r.status === "rejected") return { tone: "error", text: `${name}: ${message(r.reason, "the push didn't go through.")}` };
        return r.value.status === "ok"
          ? { tone: "ok", text: `${name}: pushed and read back. The listing now holds FMG's values.` }
          : { tone: "check", text: `${name}: ${r.value.detail ?? "check the listing."}` };
      }),
    );
    reread();
  }

  async function act(key: string, body: Record<string, unknown>, ok: (o: PushOutcome) => Note, failed: string) {
    setBusy(key);
    setNotes([]);
    try {
      setNotes([ok(await call<PushOutcome>("POST", "/api/marketplace/push", body))]);
      reread();
    } catch (e) {
      setNotes([{ tone: "error", text: message(e, failed) }]);
      setBusy(null);
    }
  }

  const undo = (r: PushLogRow) =>
    act(
      r.id,
      { action: "undo", id: r.id },
      (o) => (o.status === "ok" ? { tone: "ok", text: `Undone: ${SITE_NAME[r.site]} holds what it did before that push.` } : { tone: "check", text: o.detail ?? "Check the listing." }),
      "The undo didn't go through.",
    );
  const liveOff = (site: PushSite, field: PushField) =>
    act("live", { action: "live-off", sku, site, fields: [field] }, () => ({ tone: "ok", text: `Live is off for that field. ${SITE_NAME[site]} changes only when someone pushes.` }), "That didn't save.");
  const pauseAll = (paused: boolean) =>
    act("live", { action: "pause", paused }, () => ({ tone: "ok", text: paused ? "Live updates are paused for every product on both sites." : "Live updates are back on." }), "That didn't save.");

  // One row per field either site holds.
  const present = new Set(listed.flatMap((s) => row[s]!.checks.map((c) => c.key)));
  const keys = [...ORDER.filter((k) => present.delete(k)), ...present];
  const checkFor = (s: PushSite, key: string) => row[s]?.checks.find((c) => c.key === key);

  const log = SITES.flatMap((s) => previews[s]?.log ?? []).sort((a, b) => b.created_at.localeCompare(a.created_at));

  function siteCell(s: PushSite, key: string) {
    const listing = row[s];
    if (!listing) return <td key={s} className="px-3 py-2 text-gray-400">—</td>;
    const c = checkFor(s, key);
    if (!c) {
      return (
        <td key={s} className="px-3 py-2 text-xs text-gray-400" title={`${SITE_NAME[s]} doesn't hold this field.`}>
          Not kept on {SITE_NAME[s]}
        </td>
      );
    }
    const line = lineFor(s, key);
    const live = (previews[s]?.live ?? []).find((x) => x.field === key);
    const can = line?.action === "change";
    const on = can && chosen[s].includes(line.field);
    return (
      <td key={s} className={clsx("px-3 py-2 align-top", off(c) && "bg-amber-50/60")}>
        <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-gray-700">{show(c, c.site)}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className={clsx(c.state === "same" && "text-emerald-700", off(c) && "font-medium text-amber-800", c.state === "info" && "text-gray-500")}>
            {STATE_WORDS[c.state]}
          </span>
          {live && <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">Live</span>}
          {line?.limit && line.kind === "text" && <span className="text-gray-500">{line.limit}</span>}
        </div>
        {c.note && c.state === "info" && !c.note.startsWith("FMG has no") && <div className="mt-0.5 text-xs text-gray-500">{c.note}</div>}
        {can && canPush && (
          <label className="mt-1.5 flex cursor-pointer items-center gap-1.5 text-xs font-medium text-gray-900">
            <input
              type="checkbox"
              disabled={busy !== null}
              checked={on}
              onChange={(e) => setChosen((cur) => ({ ...cur, [s]: e.target.checked ? [...cur[s], line.field] : cur[s].filter((f) => f !== line.field) }))}
              className="h-3.5 w-3.5 rounded border-gray-300"
            />
            Push FMG&apos;s
          </label>
        )}
        {line?.warning && <div className="mt-1 text-xs font-medium text-amber-800">{line.warning}</div>}
        {line?.action === "blocked" && <div className="mt-1 text-xs text-red-700">Can&apos;t be pushed: {line.reason}</div>}
        {live && (
          <div className="mt-1 text-xs text-gray-500">
            {live.held_reason ? <span className="font-medium text-amber-800">Held, not sent: {live.held_reason} </span> : <>Saving this in FMG sends it here. </>}
            {canPush && (
              <button type="button" disabled={busy !== null} onClick={() => void liveOff(s, live.field)} className="font-medium text-gray-700 underline hover:text-gray-900 disabled:opacity-50">
                Turn live off
              </button>
            )}
          </div>
        )}
      </td>
    );
  }

  const pushSites = and((targets.length ? targets : listed).map((s) => SITE_NAME[s]));

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border border-gray-200">
        <table className="w-full min-w-[760px] table-fixed text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50 text-left align-top">
              <th className="w-[16%] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-gray-500">Field</th>
              <th className="w-[28%] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-gray-500">FMG</th>
              {SITES.map((s) => {
                const l = row[s];
                return (
                  <th key={s} className="w-[28%] px-3 py-2 font-normal">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{SITE_NAME[s]}</span>
                      <SitePill listing={l} />
                      {l && <span className="text-xs text-gray-500">{l.status}</span>}
                    </div>
                    {l?.alsoOn?.length ? <div className="mt-0.5 text-xs text-gray-500">Same SKU also on: {l.alsoOn.join("; ")}</div> : null}
                    {planErrors[s] && <div className="mt-0.5 text-xs text-red-700">Can&apos;t push right now: {planErrors[s]}</div>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => {
              const checks = SITES.map((s) => checkFor(s, key)).filter((c): c is FieldCheck => !!c);
              const first = checks[0];
              const fmg = checks.find((c) => c.fmg !== null && c.fmg !== "")?.fmg ?? null;
              return (
                <tr key={key} className="border-b border-gray-50 align-top last:border-0">
                  <td className="px-3 py-2 font-medium text-gray-900">{first.label}</td>
                  <td className="px-3 py-2">
                    <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-gray-900">{show(first, fmg)}</div>
                  </td>
                  {SITES.map((s) => siteCell(s, key))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {notes.map((n) => (
        <p
          key={n.text}
          className={clsx("rounded-lg px-3 py-2 text-sm", n.tone === "ok" && "bg-emerald-50 text-emerald-800", n.tone === "check" && "bg-amber-50 text-amber-900", n.tone === "error" && "bg-red-50 text-red-700")}
        >
          {n.text}
        </p>
      ))}
      {livePaused && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Live updates are paused for every product. Pushing by hand still works.</p>}
      {loaded && !logReady && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">The push log isn&apos;t set up yet, so pushes are switched off.</p>}
      {problems.map((p) => (
        <p key={p} className="text-sm text-red-700">
          {p}
        </p>
      ))}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {!loaded ? (
          <span className="text-sm text-gray-500">Checking what can be pushed to {and(listed.map((s) => SITE_NAME[s]))}…</span>
        ) : canPush ? (
          <button
            type="button"
            disabled={busy !== null || !total || problems.length > 0 || !logReady}
            onClick={() => void push()}
            className="rounded-lg bg-gray-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-40"
          >
            {busy === "push"
              ? `Pushing to ${pushSites}…`
              : !changeable
                ? "Nothing to push"
                : `Push ${total} ${total === 1 ? "change" : "changes"} to ${pushSites}`}
          </button>
        ) : (
          <span className="text-xs text-gray-500">Owners and admins can push.</span>
        )}
        {loaded && canPush && (
          <span className="text-xs text-gray-500">
            {changeable
              ? "Sends the ticked fields to both sites at once. The name, minimums and photos stay as they are."
              : "Every field that can be pushed already matches FMG."}
          </span>
        )}
      </div>

      {loaded && liveReady && (
        <p className="text-xs text-gray-500">
          A field goes <span className="font-medium text-gray-700">live</span> on a site the first time it is pushed there: after that, saving it in FMG sends it without another
          click. Big price jumps and anything edited on the site are held for a person instead.{" "}
          {canPush && (
            <button type="button" disabled={busy !== null} onClick={() => void pauseAll(!livePaused)} className="font-medium text-gray-700 underline hover:text-gray-900 disabled:opacity-50">
              {livePaused ? "Resume live updates for every product" : "Pause live updates for every product"}
            </button>
          )}
        </p>
      )}

      {log.length > 0 && (
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Earlier pushes</div>
          <ul className="mt-1 divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
            {log.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 px-2.5 py-2 text-xs text-gray-600">
                <span className="font-medium text-gray-900">
                  {r.undo_of ? "Undo" : r.auto ? "Live update" : "Push"} · {SITE_NAME[r.site]}
                </span>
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
                  canPush &&
                  !r.undo_of &&
                  // Listings go up and down from the checklist above.
                  !r.changes.some((c) => (c.field as string) === "listing") &&
                  (r.status === "ok" || r.status === "check") && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void undo(r)}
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
  );
}
