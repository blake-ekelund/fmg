"use client";

/**
 * Offboarding on the Team list (lib/offboarding.ts).
 *
 *  - OffboardStart: the "Remove from the team" window. Asks when the person
 *    left, removes their FMG access at once, and opens their checklist.
 *  - Offboardings (default): a strip per person still being offboarded, with
 *    how long is left of the 24 hours, and the checklist of other systems to
 *    close. Finished ones download as a spreadsheet file (the evidence).
 *    "Removed people" lists everyone taken off the team, each with a button
 *    to give their access back.
 */
import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { Check, ChevronDown, Download, UserMinus, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { STAFF_ROLES } from "@/lib/staff";
import type { ItemState, Offboarding } from "@/lib/offboarding";

type Listing = { ready: boolean; open: Offboarding[]; closed: Offboarding[] };
type StartResult = { record: Offboarding | null; problems: string[] };

async function call<T>(method: "GET" | "POST", body?: unknown): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch("/api/auth/offboarding", {
    method,
    cache: "no-store",
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "That didn't work. Try again.");
  return json;
}

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

/** "18 hours left" / "3 hours overdue", against left_at + 24 hours. */
export function timeLeft(o: Offboarding, now = Date.now()): { text: string; late: boolean } {
  const ms = new Date(o.dueAt).getTime() - now;
  const h = Math.abs(ms) / 3_600_000;
  const amount = h < 1 ? `${Math.max(1, Math.round(h * 60))} minute${Math.round(h * 60) === 1 ? "" : "s"}` : h < 48 ? `${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"}` : `${Math.round(h / 24)} days`;
  return ms >= 0 ? { text: `${amount} left`, late: false } : { text: `${amount} overdue`, late: true };
}

/** The value a datetime-local input wants for "now", in the person's own time zone. */
function localNow(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const ROLE_LABEL: Record<string, string> = {
  admin: "Admin", user: "User", sales: "Sales", marketing: "Marketing", operations: "Operations", investor: "Investor", rep: "Outside rep", owner: "Owner",
};
const roleLabel = (r: string | null) => (r ? ROLE_LABEL[r] ?? r : "No role");
/** The same rule the server applies (lib/offboarding.ts restorableRoles). */
const rolesFor = (previous: string | null): string[] => (previous === "rep" ? ["rep"] : STAFF_ROLES.filter((r) => r !== "owner"));

const isOpen = (o: Offboarding) => !o.completedAt && !o.restoredAt;

const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

function downloadRecords(records: Offboarding[]) {
  const head = ["Person", "Email", "Role", "Left / FMG told", "FMG access removed", "Removed by", "Due (24 hours)", "All closed", "In time", "Access given back", "System", "Outcome", "Marked", "Marked by", "Notes"];
  const rows = records.flatMap((o) =>
    o.checklist.map((i) => [
      o.name, o.email, o.role, when(o.leftAt), when(o.fmgRemovedAt), o.startedByName, when(o.dueAt), o.completedAt ? when(o.completedAt) : "Still open",
      o.late ? "No" : o.completedAt ? "Yes" : "", o.restoredAt ? `${when(o.restoredAt)} as ${roleLabel(o.restoredRole)} by ${o.restoredByName ?? ""}` : "", i.label, i.state === "done" ? "Access closed" : i.state === "na" ? "Didn't have it" : "Not yet", when(i.at), i.by, o.notes,
    ]),
  );
  const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `fmg-offboardings-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ─── Remove from the team ─── */

export function OffboardStart({
  member,
  onClose,
  onRemoved,
}: {
  member: { id: string; first_name: string; email: string };
  onClose: () => void;
  /** Their access is gone; `record` is null if the checklist couldn't be saved. */
  onRemoved: (result: StartResult) => void;
}) {
  const [leftAt, setLeftAt] = useState(localNow);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StartResult | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const left = new Date(leftAt);
      const r = await call<StartResult>("POST", { action: "start", userId: member.id, leftAt: Number.isNaN(left.getTime()) ? null : left.toISOString(), notes });
      if (r.problems.length) setResult(r);
      else onRemoved(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Their access wasn't removed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !busy && !result && onClose()} />
      <div role="dialog" aria-modal="true" aria-label="Remove from the team" className="relative mx-4 w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
        {result ? (
          <>
            <h3 className="text-sm font-semibold text-ink">{member.first_name}&apos;s FMG access is removed</h3>
            {result.problems.map((p) => (
              <p key={p} className="text-xs text-red-600">{p}</p>
            ))}
            <div className="flex justify-end">
              <button onClick={() => onRemoved(result)} className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800">Continue</button>
            </div>
          </>
        ) : (
          <>
            <h3 className="text-sm font-semibold text-ink">Remove {member.first_name} from the team?</h3>
            <p className="text-xs text-ink-muted">
              <span className="font-medium text-ink-secondary">{member.first_name}</span> ({member.email}) loses access to FMG straight away: their role, their two-step sign-in and their connected Outlook mailbox.
              Nothing they made is deleted. You then get a checklist of the other systems to close within 24 hours.
            </p>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-ink-secondary">When did they leave, or when were you told?</span>
              <input
                type="datetime-local"
                value={leftAt}
                max={localNow()}
                onChange={(e) => setLeftAt(e.target.value)}
                className="w-full rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/25"
              />
              <span className="block text-[11px] text-ink-subtle">The 24 hours run from this time.</span>
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder="Notes for the record (optional)"
              className="w-full resize-none rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/25"
            />
            {error && <p className="text-xs text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={onClose} disabled={busy} className="rounded-lg px-4 py-2 text-sm font-medium text-ink-muted transition hover:text-ink">Cancel</button>
              <button onClick={remove} disabled={busy} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-700 disabled:opacity-60">
                {busy ? "Removing…" : "Remove access now"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ─── People being offboarded ─── */

export default function Offboardings({
  refreshKey,
  openId,
  onOpened,
  onRestored,
}: {
  refreshKey: number;
  openId: string | null;
  onOpened: () => void;
  /** Someone has a role again: the Team list needs reloading. */
  onRestored: () => void;
}) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const [restoring, setRestoring] = useState<Offboarding | null>(null);
  const [restoreRole, setRestoreRole] = useState("");
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restored, setRestored] = useState<Offboarding | null>(null);

  const load = useCallback(() => {
    call<Listing>("GET").then(setListing).catch(() => setListing(null));
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  // Someone was just removed: open their checklist once it has loaded.
  useEffect(() => {
    if (openId && listing?.open.some((o) => o.id === openId)) {
      setCurrent(openId);
      onOpened();
    }
  }, [openId, listing, onOpened]);

  /** Swap one record in the list for its newer self. */
  const put = (record: Offboarding) =>
    setListing((l) => {
      if (!l) return l;
      const all = [...l.open, ...l.closed].map((x) => (x.id === record.id ? record : x));
      return { ...l, open: all.filter(isOpen), closed: all.filter((x) => !isOpen(x)) };
    });

  async function giveBack() {
    if (!restoring) return;
    setRestoreBusy(true);
    setRestoreError(null);
    try {
      const { record } = await call<{ record: Offboarding }>("POST", { action: "restore", id: restoring.id, role: restoreRole });
      put(record);
      setRestored(record);
      onRestored();
    } catch (e) {
      setRestoreError(e instanceof Error ? e.message : "Their access wasn't given back. Try again.");
    } finally {
      setRestoreBusy(false);
    }
  }

  const closeRestore = () => {
    setRestoring(null);
    setRestored(null);
    setRestoreError(null);
  };

  async function mark(o: Offboarding, key: string, state: ItemState) {
    setSaving(key);
    setError(null);
    try {
      const { record } = await call<{ record: Offboarding }>("POST", { action: "item", id: o.id, key, state });
      put(record);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That wasn't saved. Try again.");
    } finally {
      setSaving(null);
    }
  }

  if (!listing || (!listing.open.length && !listing.closed.length)) return null;
  const everyone = [...listing.open, ...listing.closed].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const shown = everyone.find((o) => o.id === current) ?? null;
  // Each person once, by their latest removal, and only while they are still off the team.
  const seen = new Set<string>();
  const removedPeople = everyone.filter((o) => {
    if (!o.userId || seen.has(o.userId)) return false;
    seen.add(o.userId);
    return !o.restoredAt;
  });

  return (
    <>
      <div className="space-y-2">
        {listing.open.map((o) => {
          const t = timeLeft(o);
          return (
            <div key={o.id} className={clsx("flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3", t.late ? "border-red-200 bg-red-50/70" : "border-amber-200 bg-amber-50/70")}>
              <div className="flex min-w-0 items-start gap-2.5">
                <UserMinus size={15} className={clsx("mt-0.5 shrink-0", t.late ? "text-red-600" : "text-amber-600")} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-ink">Offboarding {o.name}</div>
                  <p className="text-xs text-ink-muted">
                    FMG access removed {when(o.fmgRemovedAt)}. {o.remaining} of {o.checklist.length} other systems still to close.{" "}
                    <span className={clsx("font-medium", t.late ? "text-red-700" : "text-amber-800")}>{t.text}</span> of the 24 hours.
                  </p>
                </div>
              </div>
              <button onClick={() => { setCurrent(o.id); setError(null); }} className="shrink-0 rounded-lg bg-brand-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-brand-800">
                Open checklist
              </button>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {removedPeople.length > 0 && (
            <button onClick={() => setShowRemoved((v) => !v)} aria-expanded={showRemoved} className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition hover:text-ink">
              <ChevronDown size={12} className={clsx("transition-transform", showRemoved && "rotate-180")} /> Removed people ({removedPeople.length})
            </button>
          )}
          {listing.closed.length > 0 && (
            <button onClick={() => downloadRecords(everyone)} className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition hover:text-ink">
              <Download size={12} /> Offboarding records ({listing.closed.length} finished{listing.open.length ? `, ${listing.open.length} open` : ""})
            </button>
          )}
        </div>
        {showRemoved && removedPeople.length > 0 && (
          <div className="divide-y divide-brand-900/6 overflow-hidden rounded-xl border border-brand-900/8 bg-white/70">
            {removedPeople.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-ink">{o.name}</div>
                  <div className="truncate text-xs text-ink-muted">Was {roleLabel(o.role)} · removed {when(o.fmgRemovedAt ?? o.startedAt)} by {o.startedByName}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button onClick={() => { setCurrent(o.id); setError(null); }} className="rounded-lg border border-brand-900/10 bg-white px-3 py-1.5 text-xs font-medium text-ink-muted transition hover:text-ink">
                    Checklist
                  </button>
                  <button
                    onClick={() => { setRestoring(o); setRestored(null); setRestoreError(null); setRestoreRole(rolesFor(o.role).includes(o.role ?? "") ? o.role! : rolesFor(o.role)[0]); }}
                    className="rounded-lg border border-brand-900/10 bg-white px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-white hover:shadow-sm"
                  >
                    Give access back
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {restoring && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !restoreBusy && closeRestore()} />
          <div role="dialog" aria-modal="true" aria-label="Give access back" className="relative mx-4 w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            {restored ? (
              <>
                <h3 className="text-sm font-semibold text-ink">{restored.name} is back on the team</h3>
                <p className="text-xs text-ink-muted">
                  They have the {roleLabel(restored.restoredRole)} role again and sign in with the password they had; if they&apos;ve forgotten it, <span className="font-medium text-ink-secondary">Forgot?</span> on the sign-in page sets a new one.
                  Two-step sign-in and their Outlook connection were removed when they left, so they set those up again in Settings.
                  Accounts closed in other systems are not reopened from here.
                </p>
                <div className="flex justify-end">
                  <button onClick={closeRestore} className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800">Done</button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-sm font-semibold text-ink">Give {restoring.name} access back?</h3>
                <p className="text-xs text-ink-muted">
                  <span className="font-medium text-ink-secondary">{restoring.name}</span> ({restoring.email}) can sign in to FMG again straight away, with the role you choose. Everything they made is still there.
                </p>
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-ink-secondary">Role</span>
                  <select
                    value={restoreRole}
                    onChange={(e) => setRestoreRole(e.target.value)}
                    disabled={rolesFor(restoring.role).length === 1}
                    className="w-full rounded-lg border border-brand-900/10 bg-white/75 px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/25"
                  >
                    {rolesFor(restoring.role).map((r) => (
                      <option key={r} value={r}>{roleLabel(r)}{r === restoring.role ? " (what they had)" : ""}</option>
                    ))}
                  </select>
                </label>
                {restoreError && <p className="text-xs text-red-600">{restoreError}</p>}
                <div className="flex justify-end gap-2">
                  <button onClick={closeRestore} disabled={restoreBusy} className="rounded-lg px-4 py-2 text-sm font-medium text-ink-muted transition hover:text-ink">Cancel</button>
                  <button onClick={giveBack} disabled={restoreBusy} className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-60">
                    {restoreBusy ? "Giving access back…" : "Give access back"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {shown && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setCurrent(null)} />
          <div role="dialog" aria-modal="true" aria-label={`Offboarding ${shown.name}`} className="relative mx-4 flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-brand-900/6 px-6 py-4">
              <div>
                <h3 className="text-sm font-semibold text-ink">Offboarding {shown.name}</h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Left {when(shown.leftAt)}. FMG access removed {when(shown.fmgRemovedAt)} by {shown.startedByName}.{" "}
                  {shown.completedAt ? (
                    <span className={clsx("font-medium", shown.late ? "text-red-700" : "text-emerald-700")}>
                      Everything closed {when(shown.completedAt)}{shown.late ? ", after the 24 hours" : ", inside the 24 hours"}.
                    </span>
                  ) : (
                    <span className={clsx("font-medium", timeLeft(shown).late ? "text-red-700" : "text-amber-800")}>
                      Close the rest by {when(shown.dueAt)} ({timeLeft(shown).text}).
                    </span>
                  )}
                </p>
              </div>
              <button onClick={() => setCurrent(null)} aria-label="Close" className="text-ink-subtle transition hover:text-ink">
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              <p className="px-6 pt-4 text-xs text-ink-muted">
                Close {shown.name}&apos;s account in each system, then mark it <span className="font-medium text-ink-secondary">Closed</span>. If they never had one, mark <span className="font-medium text-ink-secondary">Didn&apos;t have it</span>.
              </p>
              <div className="mt-2 divide-y divide-brand-900/6">
                {shown.checklist.map((i) => (
                  <div key={i.key} className="grid grid-cols-1 items-center gap-2 px-6 py-2.5 sm:grid-cols-[1fr_auto] sm:gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm text-ink">
                        {i.state && <Check size={13} className="shrink-0 text-emerald-600" />}
                        <span className={clsx(i.state && "text-ink-muted")}>{i.label}</span>
                      </div>
                      {i.state && <div className="text-[11px] text-ink-subtle">{i.state === "done" ? "Closed" : "Didn't have it"} · {when(i.at)} · {i.by}</div>}
                    </div>
                    <div className="flex gap-1.5" role="group" aria-label={i.label}>
                      <button
                        onClick={() => mark(shown, i.key, i.state === "done" ? null : "done")}
                        disabled={saving === i.key}
                        aria-pressed={i.state === "done"}
                        className={clsx("rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50", i.state === "done" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-brand-900/10 bg-white text-ink-muted hover:text-ink")}
                      >
                        Closed
                      </button>
                      <button
                        onClick={() => mark(shown, i.key, i.state === "na" ? null : "na")}
                        disabled={saving === i.key}
                        aria-pressed={i.state === "na"}
                        className={clsx("rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50", i.state === "na" ? "border-brand-900/25 bg-brand-900/6 text-ink" : "border-brand-900/10 bg-white text-ink-muted hover:text-ink")}
                      >
                        Didn&apos;t have it
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-brand-900/6 px-6 py-4">
              <div className="min-w-0 text-xs">
                {error ? <span className="text-red-600">{error}</span> : <span className="text-ink-subtle">{shown.remaining ? `${shown.remaining} still to mark. Each one saves as you click.` : "All marked. This offboarding is finished."}</span>}
              </div>
              <button onClick={() => setCurrent(null)} className="rounded-lg bg-brand-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800">
                {shown.remaining ? "Close for now" : "Done"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
