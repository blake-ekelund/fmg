"use client";

import { useEffect, useState } from "react";
import { Loader2, MapPin, Search } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { PartnerProfile } from "@/lib/wholesalePortal";

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

type Preview = {
  name: string;
  territory: { agency: string; code: string; basis: "zip3" | "state" | "house"; agree: number; of: number };
  billTo: { line1: string; line2?: string | null; city: string; state: string; postal_code: string };
  shipTo: { line1: string; line2?: string | null; city: string; state: string; postal_code: string } | null;
};

type Diff = { field: string; label: string; fishbowl: string; signup: string; updatable: boolean };

const VIA_TEXT: Record<string, string> = {
  address: "matched on their street address",
  name: "matched on their business name",
  email: "matched on an email they haven't verified",
};

type Outcome = {
  customer: string;
  number?: string;
  linked?: boolean;
  addressesAdded?: number;
  updated?: string[];
  updateError?: string;
  pushed: Array<{ ref: string; soNum: string }>;
  held: Array<{ ref: string; why: string }>;
};

const basisText = (t: Preview["territory"], state: string, zip: string) =>
  t.basis === "house"
    ? "No customers near them yet, so the house territory."
    : t.basis === "zip3"
      ? `${t.agree} of ${t.of} customers in ZIP ${zip.slice(0, 3)}xx are with this agency.`
      : `${t.agree} of ${t.of} customers in ${state} are with this agency.`;

const oneLine = (a: Preview["billTo"]) =>
  [a.line1, a.line2, `${a.city}, ${a.state} ${a.postal_code}`].filter(Boolean).join(", ");

/**
 * Approve a NEW wholesale account (lib/wholesaleApproval.ts): create its
 * Fishbowl customer with the territory inferred from its address, or link it
 * to a Fishbowl customer it already is. Either way the account is approved
 * and the orders it placed while waiting go to Fishbowl.
 */
export default function ApproveAccountDialog({
  partner,
  onClose,
  onDone,
}: {
  partner: PartnerProfile;
  onClose: () => void;
  onDone: () => void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const claim = partner.claimed_fishbowl_customer
    ? { id: partner.claimed_fishbowl_customer_id ?? null, name: partner.claimed_fishbowl_customer }
    : null;
  const [mode, setMode] = useState<"claim" | "create" | "link">(claim ? "claim" : "create");
  const [q, setQ] = useState(partner.business_name ?? "");
  const [results, setResults] = useState<Array<{ id: string; name: string }> | null>(null);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [diffs, setDiffs] = useState<Diff[] | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [send, setSend] = useState<Set<string>>(new Set());

  // The Fishbowl customer this approval would link to, if any.
  const target = mode === "claim" ? claim : mode === "link" ? picked : null;

  useEffect(() => {
    setDiffs(null);
    setDiffError(null);
    if (!target) return;
    let live = true;
    (async () => {
      const res = await fetch(
        `/api/partners/approve?id=${partner.id}&compare=${encodeURIComponent(target.name)}`,
        { headers: await authHeader() },
      );
      const json = await res.json().catch(() => null);
      if (!live) return;
      if (!res.ok) {
        setDiffError(json?.error ?? `Couldn't compare with Fishbowl (${res.status}). You can still link.`);
        return;
      }
      const d = (json?.diffs ?? []) as Diff[];
      setDiffs(d);
      // The sign-up is the freshest we have: send every updatable change unless Julie unticks it.
      setSend(new Set(d.filter((x) => x.updatable).map((x) => x.field)));
    })();
    return () => {
      live = false;
    };
  }, [partner.id, target?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    (async () => {
      const res = await fetch(`/api/partners/approve?id=${partner.id}`, { headers: await authHeader() });
      const json = await res.json().catch(() => null);
      if (!res.ok) setPreviewError(json?.error ?? `Couldn't load the preview (${res.status}). Try again.`);
      else setPreview(json as Preview);
    })();
  }, [partner.id]);

  async function search() {
    if (q.trim().length < 2) return;
    setSearching(true);
    setError(null);
    try {
      const res = await fetch(`/api/storefront-orders/fishbowl-customers?q=${encodeURIComponent(q.trim())}`, {
        headers: await authHeader(),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? `Search failed (${res.status}). Try again.`);
      setResults(json.customers ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSearching(false);
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/partners/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify(
          target ? { id: partner.id, link: target, updates: Array.from(send) } : { id: partner.id },
        ),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? `That didn't work (${res.status}). Try again.`);
      setOutcome(json as Outcome);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
      onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label="Approve account" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-base font-semibold text-gray-900">Approve {partner.business_name}</h2>

        {outcome ? (
          <div className="mt-3 space-y-3 text-sm text-gray-700">
            <p>
              {outcome.linked ? "Linked to" : "Created"} <b>{outcome.customer}</b> in Fishbowl
              {outcome.number ? ` (customer #${outcome.number})` : ""} and approved the account.
              {outcome.addressesAdded ? ` Added ${outcome.addressesAdded} ship-to address${outcome.addressesAdded === 1 ? "" : "es"} from Fishbowl.` : ""}
            </p>
            {outcome.updated?.length ? (
              <p>Updated in Fishbowl: {outcome.updated.join(", ")}.</p>
            ) : null}
            {outcome.updateError ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">{outcome.updateError}</p>
            ) : null}
            {outcome.pushed.length ? (
              <p>
                Sent to Fishbowl: {outcome.pushed.map((p) => `${p.ref} → SO ${p.soNum}`).join(", ")}.
              </p>
            ) : (
              <p className="text-gray-500">No orders were waiting.</p>
            )}
            {outcome.held.length ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                Not sent yet:
                <ul className="mt-1 list-disc pl-5">
                  {outcome.held.map((h) => (
                    <li key={h.ref}>
                      {h.ref}: {h.why}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="flex justify-end">
              <button type="button" onClick={onClose} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800">
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-1.5 text-sm text-gray-500">
              {claim
                ? `They say they're ${claim.name} (${VIA_TEXT[partner.claim_via ?? ""] ?? "matched in Fishbowl"}). Check it's really them before linking: linking shows them that customer's order history.`
                : "This is a new shop. Approving creates it in Fishbowl on NET 30 and sends any orders it placed while waiting."}
            </p>

            <div className="mt-4 inline-flex rounded-lg border border-gray-200 p-0.5 text-xs font-medium">
              {(
                [
                  ...(claim ? ([["claim", `They're ${claim.name}`]] as const) : []),
                  ["create", claim ? "Not them — new shop" : "Create in Fishbowl"],
                  ["link", claim ? "Someone else in Fishbowl" : "Already in Fishbowl"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setMode(k)}
                  className={`rounded-md px-3 py-1.5 ${mode === k ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-50"}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {mode === "claim" ? null : mode === "create" ? (
              <div className="mt-4 rounded-xl border border-gray-200 p-3.5 text-sm">
                {previewError ? (
                  <p className="text-red-700">{previewError}</p>
                ) : !preview ? (
                  <p className="flex items-center gap-2 text-gray-400">
                    <Loader2 size={14} className="animate-spin" /> Working out the territory…
                  </p>
                ) : (
                  <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2">
                    <dt className="text-gray-500">Fishbowl name</dt>
                    <dd className="font-medium text-gray-900">{preview.name}</dd>
                    <dt className="text-gray-500">Territory</dt>
                    <dd>
                      <span className="font-medium text-gray-900">
                        {preview.territory.agency} · {preview.territory.code}
                      </span>
                      <span className="block text-xs text-gray-500">
                        {basisText(preview.territory, preview.billTo.state, preview.billTo.postal_code)}
                      </span>
                    </dd>
                    <dt className="text-gray-500">Bill to</dt>
                    <dd className="text-gray-700">
                      <MapPin size={12} className="mr-1 inline text-gray-400" />
                      {oneLine(preview.billTo)}
                    </dd>
                    {preview.shipTo && oneLine(preview.shipTo) !== oneLine(preview.billTo) ? (
                      <>
                        <dt className="text-gray-500">Ship to</dt>
                        <dd className="text-gray-700">{oneLine(preview.shipTo)}</dd>
                      </>
                    ) : null}
                    <dt className="text-gray-500">Orders</dt>
                    <dd className="text-gray-700">Order Agency NI HOUSE · Order Rep NOT REP ASSIGNED · Source WEB</dd>
                  </dl>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-2">
                <div className="flex gap-2">
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && void search()}
                    placeholder="Search Fishbowl customers"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-gray-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void search()}
                    disabled={searching}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                  >
                    {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Search
                  </button>
                </div>
                {results ? (
                  results.length ? (
                    <ul className="max-h-48 overflow-y-auto rounded-lg border border-gray-200 text-sm">
                      {results.map((r) => (
                        <li key={r.id}>
                          <button
                            type="button"
                            onClick={() => setPicked(r)}
                            className={`w-full px-3 py-2 text-left hover:bg-gray-50 ${picked?.id === r.id ? "bg-emerald-50 font-medium text-emerald-800" : "text-gray-700"}`}
                          >
                            {r.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-gray-500">No active Fishbowl customer by that name.</p>
                  )
                ) : null}
              </div>
            )}

            {target ? (
              <div className="mt-4 rounded-xl border border-gray-200 p-3.5 text-sm">
                <p className="font-medium text-gray-900">Sign-up vs. Fishbowl</p>
                {diffError ? (
                  <p className="mt-2 text-amber-800">{diffError}</p>
                ) : !diffs ? (
                  <p className="mt-2 flex items-center gap-2 text-gray-400">
                    <Loader2 size={14} className="animate-spin" /> Comparing with {target.name}…
                  </p>
                ) : diffs.length === 0 ? (
                  <p className="mt-2 text-gray-500">Everything they gave us matches Fishbowl.</p>
                ) : (
                  <table className="mt-2 w-full text-left text-xs">
                    <thead className="text-gray-500">
                      <tr>
                        <th className="py-1 pr-2 font-medium" />
                        <th className="py-1 pr-2 font-medium">Fishbowl</th>
                        <th className="py-1 pr-2 font-medium">Sign-up</th>
                        <th className="py-1 font-medium">Update Fishbowl</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diffs.map((d) => (
                        <tr key={d.field} className="border-t border-gray-100 align-top">
                          <td className="py-1.5 pr-2 text-gray-500">{d.label}</td>
                          <td className="py-1.5 pr-2 text-gray-700">{d.fishbowl || <span className="text-gray-400">—</span>}</td>
                          <td className="py-1.5 pr-2 font-medium text-gray-900">{d.signup}</td>
                          <td className="py-1.5">
                            {d.updatable ? (
                              <input
                                type="checkbox"
                                aria-label={`Update ${d.label} in Fishbowl`}
                                checked={send.has(d.field)}
                                onChange={(e) =>
                                  setSend((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(d.field);
                                    else next.delete(d.field);
                                    return next;
                                  })
                                }
                              />
                            ) : (
                              <span className="text-gray-400">Rename by hand</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ) : null}

            {error ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={onClose} disabled={busy} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">
                Not now
              </button>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={busy || (mode === "create" ? !preview : !target)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : null}
                {mode === "create"
                  ? "Create & approve"
                  : target
                    ? `Link to ${target.name}${send.size ? " & update" : ""}`
                    : "Pick a customer"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
