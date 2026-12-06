"use client";

/**
 * The quarterly access review, for owners (lib/accessReview.ts).
 *
 * A strip above the Team list says when the last review was signed off and
 * when the next is due. "Review access" opens the list of everyone who can
 * sign in, with when they last did; the owner chooses Keep or Remove for each
 * and signs it off. Past reviews download as a spreadsheet file (the evidence).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { ClipboardCheck, Download, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { AccessPerson, AccessReviewRecord, AccessReviewStatus, Decision } from "@/lib/accessReview";

type Loaded = { status: AccessReviewStatus; people: AccessPerson[]; reviews: AccessReviewRecord[] };
type Outcome = { record: AccessReviewRecord; removed: string[]; problems: string[]; status: AccessReviewStatus };

async function call<T>(method: "GET" | "POST", query = "", body?: unknown): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(`/api/auth/access-review${query}`, {
    method,
    cache: "no-store",
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "That didn't work. Try again.");
  return json;
}

const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

const daysAgo = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);

/** "Signed in 3 days ago", and whether it is long enough ago to look at twice. */
function lastSeen(iso: string | null): { text: string; stale: boolean } {
  if (!iso) return { text: "Never signed in", stale: true };
  const d = daysAgo(iso);
  const text = d <= 0 ? "Today" : d === 1 ? "Yesterday" : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
  return { text: `${text} · ${day(iso)}`, stale: d >= 90 };
}

const ROLE: Record<string, string> = {
  owner: "Owner", admin: "Admin", user: "User", sales: "Sales", marketing: "Marketing", operations: "Operations", investor: "Investor", rep: "Outside rep",
};
const role = (a: string) => ROLE[a] ?? a;

const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

function downloadHistory(reviews: AccessReviewRecord[]) {
  const head = ["Review date", "Reviewed by", "Person", "Email", "Role", "Last signed in", "Two-step sign-in", "Decision", "Notes"];
  const rows = reviews.flatMap((r) =>
    r.people.map((p) => [day(r.reviewedAt), r.reviewedByName, p.name, p.email, role(p.access), p.lastSignInAt ? day(p.lastSignInAt) : "Never", p.twoStep ? "On" : "Off", p.decision === "remove" ? "Removed" : "Kept", r.notes]),
  );
  const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `fmg-access-reviews-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function statusLine(s: AccessReviewStatus): { text: string; tone: "ok" | "soon" | "due" } {
  if (!s.lastReviewedAt) return { text: "No review has been signed off yet. The first one is due now.", tone: "due" };
  const last = `Last signed off ${day(s.lastReviewedAt)} by ${s.lastReviewedBy}.`;
  const left = s.daysLeft ?? 0;
  if (left <= 0) return { text: `${last} The next one was due ${day(s.dueAt)}${left < 0 ? ` (${-left} day${left === -1 ? "" : "s"} ago)` : " (today)"}.`, tone: "due" };
  return { text: `${last} Next due ${day(s.dueAt)}, in ${left} day${left === 1 ? "" : "s"}.`, tone: left <= 14 ? "soon" : "ok" };
}

export default function AccessReview({ myId, onChanged }: { myId: string | null; onChanged: () => void }) {
  const [status, setStatus] = useState<AccessReviewStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    call<{ status: AccessReviewStatus }>("GET", "?status")
      .then((r) => setStatus(r.status))
      .catch(() => setStatus(null));
  }, []);

  const start = useCallback(async () => {
    setOpen(true);
    setLoaded(null);
    setLoadError(null);
    setError(null);
    setOutcome(null);
    setDecisions({});
    setNotes("");
    try {
      const r = await call<Loaded>("GET");
      setLoaded(r);
      setStatus(r.status);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "The list couldn't be loaded. Close this and try again.");
    }
  }, []);

  const people = useMemo(() => loaded?.people ?? [], [loaded]);
  const undecided = people.filter((p) => !decisions[p.id]).length;
  const removing = people.filter((p) => decisions[p.id] === "remove");

  async function signOff() {
    setSaving(true);
    setError(null);
    try {
      const r = await call<Outcome>("POST", "", { decisions, notes });
      setOutcome(r);
      setStatus(r.status);
      setLoaded((l) => (l ? { ...l, status: r.status, reviews: [r.record, ...l.reviews] } : l));
      if (r.removed.length) onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The review wasn't saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  // Not an owner, or the check couldn't be read: show nothing rather than a broken strip.
  if (!status) return null;
  const line = statusLine(status);

  return (
    <>
      <div
        className={clsx(
          "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3",
          line.tone === "due" ? "border-amber-200 bg-amber-50/70" : "border-brand-900/8 bg-white/70",
        )}
      >
        <div className="flex min-w-0 items-start gap-2.5">
          <ClipboardCheck size={15} className={clsx("mt-0.5 shrink-0", line.tone === "due" ? "text-amber-600" : "text-ink-subtle")} />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-ink">Access review</div>
            <p className="text-xs text-ink-muted">
              Every {status.everyDays} days an owner checks that everyone here still needs access. {line.text}
            </p>
          </div>
        </div>
        <button
          onClick={start}
          className={clsx(
            "shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium transition",
            line.tone === "ok" ? "border border-brand-900/10 bg-white/75 text-ink-secondary hover:bg-white hover:shadow-sm" : "bg-brand-900 text-white hover:bg-brand-800",
          )}
        >
          Review access
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !saving && setOpen(false)} />
          <div role="dialog" aria-modal="true" aria-label="Access review" className="relative mx-4 flex max-h-[88vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-brand-900/6 px-6 py-4">
              <div>
                <h3 className="text-sm font-semibold text-ink">Access review</h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {outcome
                    ? "Signed off and saved."
                    : "Everyone who can sign in to FMG or the Rep Portal. Keep the people who still need it; remove anyone who has left or no longer does."}
                </p>
              </div>
              <button onClick={() => !saving && setOpen(false)} aria-label="Close" className="text-ink-subtle transition hover:text-ink">
                <X size={16} />
              </button>
            </div>

            {outcome ? (
              <div className="space-y-3 px-6 py-5 text-xs text-ink-muted">
                <p>
                  <span className="font-medium text-ink-secondary">{outcome.record.kept}</span> kept,{" "}
                  <span className="font-medium text-ink-secondary">{outcome.record.removed}</span> removed. {statusLine(outcome.status).text}
                </p>
                {outcome.removed.length > 0 && <p>Access removed for {outcome.removed.join(", ")}. They can no longer open FMG. Nothing they made was deleted.</p>}
                {outcome.problems.map((p) => (
                  <p key={p} className="text-red-600">{p}</p>
                ))}
                <div className="flex justify-end gap-2 pt-1">
                  {loaded && loaded.reviews.length > 0 && (
                    <button onClick={() => downloadHistory(loaded.reviews)} className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium text-ink-muted transition hover:text-ink">
                      <Download size={14} /> Download the record
                    </button>
                  )}
                  <button onClick={() => setOpen(false)} className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800">Done</button>
                </div>
              </div>
            ) : loadError ? (
              <p className="px-6 py-8 text-sm text-red-600">{loadError}</p>
            ) : !loaded ? (
              <div className="space-y-2 px-6 py-5" aria-busy="true">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-11 animate-pulse rounded-lg bg-brand-900/5" />
                ))}
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto">
                  {!loaded.status.ready && (
                    <p className="mx-6 mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      You can look through the list, but it can&apos;t be signed off yet: the database update for it (migration 20261206030000) hasn&apos;t been applied.
                    </p>
                  )}
                  <div className="divide-y divide-brand-900/6">
                    {people.map((p) => {
                      const seen = lastSeen(p.lastSignInAt);
                      const locked = p.id === myId || p.access === "owner";
                      const d = decisions[p.id];
                      return (
                        <div key={p.id} className="grid grid-cols-1 items-center gap-2 px-6 py-3 sm:grid-cols-[1fr_250px_150px] sm:gap-4">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-ink">
                              {p.name}
                              {p.id === myId && <span className="ml-1.5 text-[10px] font-normal text-ink-subtle">(you)</span>}
                            </div>
                            <div className="truncate text-xs text-ink-muted">{role(p.access)} · {p.email}</div>
                          </div>
                          <div className="text-xs">
                            <div className={clsx(seen.stale ? "font-medium text-amber-700" : "text-ink-muted")}>
                              {p.lastSignInAt ? `Signed in ${seen.text.charAt(0).toLowerCase()}${seen.text.slice(1)}` : seen.text}
                            </div>
                            <div className="text-ink-subtle">Two-step sign-in {p.twoStep ? "on" : "off"}</div>
                          </div>
                          <div className="flex gap-1.5 sm:justify-end" role="group" aria-label={`Decision for ${p.name}`}>
                            <button
                              onClick={() => setDecisions((x) => ({ ...x, [p.id]: "keep" }))}
                              aria-pressed={d === "keep"}
                              className={clsx("rounded-lg border px-3 py-1.5 text-xs font-medium transition", d === "keep" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-brand-900/10 bg-white text-ink-muted hover:text-ink")}
                            >
                              Keep
                            </button>
                            <button
                              onClick={() => setDecisions((x) => ({ ...x, [p.id]: "remove" }))}
                              aria-pressed={d === "remove"}
                              disabled={locked}
                              title={p.id === myId ? "You can't remove your own access" : p.access === "owner" ? "An owner can't be removed in a review. Change their role on the Team list first." : undefined}
                              className={clsx("rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40", d === "remove" ? "border-red-300 bg-red-50 text-red-700" : "border-brand-900/10 bg-white text-ink-muted hover:text-ink")}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-3 border-t border-brand-900/6 px-6 py-4">
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={2}
                    maxLength={2000}
                    placeholder="Notes for the record (optional), such as why someone was kept or removed"
                    className="w-full resize-none rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25"
                  />
                  {removing.length > 0 && (
                    <p className="text-xs text-red-600">
                      Signing off removes access for {removing.map((p) => p.name).join(", ")} straight away. Nothing they made is deleted.
                    </p>
                  )}
                  {error && <p className="text-xs text-red-600">{error}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setDecisions((x) => Object.fromEntries(people.map((p) => [p.id, x[p.id] ?? "keep"])))}
                        disabled={undecided === 0}
                        className="text-xs font-medium text-ink-muted transition hover:text-ink disabled:opacity-40"
                      >
                        Keep everyone not yet decided
                      </button>
                      {loaded.reviews.length > 0 && (
                        <button onClick={() => downloadHistory(loaded.reviews)} className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition hover:text-ink">
                          <Download size={12} /> Past reviews ({loaded.reviews.length})
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      {undecided > 0 && <span className="text-xs text-ink-subtle">{undecided} still to decide</span>}
                      <button
                        onClick={signOff}
                        disabled={saving || undecided > 0 || !loaded.status.ready}
                        className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-50"
                      >
                        {saving ? "Signing off…" : "Sign off review"}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
