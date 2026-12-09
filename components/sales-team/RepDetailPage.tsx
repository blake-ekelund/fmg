"use client";

import { DetailSkeleton } from "@/components/Skeletons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Mail,
  MapPin,
  Building2,
  Map,
  Trash2,
  UserPlus,
  Check,
  Loader2,
  AlertTriangle,
  Users,
  TrendingUp,
  ShoppingBag,
  Activity,
} from "lucide-react";
import { authHeader, fromRow, hasMailingAddress, isSeed, loadReps, location } from "./repShared";
import RepAvatar from "./RepAvatar";
import RepEmailModal from "./RepEmailModal";
import DeleteRepDialog from "./DeleteRepDialog";
import type { SalesRep } from "./reps";
import PageMeta from "@/components/PageMeta";

export default function RepDetailPage({ repId }: { repId: string }) {
  const [reps, setReps] = useState<SalesRep[] | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const router = useRouter();
  /* Saving: each field saves by itself when you leave it (or press Enter). */
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);
  const [invite, setInvite] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [inviteMsg, setInviteMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { reps, readOnly } = await loadReps();
      setError(null);
      setReadOnly(readOnly);
      setReps(reps);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setReps([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const rep = useMemo(
    () => reps?.find((r) => r.id === repId) ?? null,
    [reps, repId],
  );

  /** Everyone else at the same agency — the most useful lateral jump. */
  const teammates = useMemo(() => {
    if (!rep || !reps) return [];
    return reps
      .filter((r) => r.id !== rep.id && r.agency && r.agency === rep.agency)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [rep, reps]);

  async function sendInvite() {
    if (!rep?.id) return;
    setInvite("loading");
    setInviteMsg(null);
    try {
      const res = await fetch("/api/portal/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ repId: rep.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `Failed (${res.status})`);
      setInvite("done");
      setInviteMsg(json.message ?? "Invite sent.");
    } catch (e) {
      setInvite("error");
      setInviteMsg(e instanceof Error ? e.message : String(e));
    }
  }

  /** Save one field. Returns false when it didn't save, so the field can put the old value back. */
  async function saveField(patch: Record<string, string | number | null>): Promise<boolean> {
    if (!rep?.id) return false;
    setSaveState("saving");
    setSaveError(null);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    try {
      const res = await fetch(`/api/sales-reps/${rep.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error ?? "That change didn't save. Please try again.");
      const saved = fromRow(json.rep as Record<string, unknown>);
      setReps((prev) => (prev ? prev.map((r) => (r.id === saved.id ? saved : r)) : prev));
      setSaveState("saved");
      savedTimer.current = setTimeout(() => setSaveState("idle"), 2500);
      return true;
    } catch (e) {
      setSaveState("error");
      setSaveError(e instanceof Error ? e.message : "That change didn't save. Please try again.");
      return false;
    }
  }

  async function removeRep() {
    if (!rep?.id) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/sales-reps/${rep.id}`, { method: "DELETE", headers: await authHeader() });
      if (!res.ok) throw new Error();
      router.push("/sales-team");
    } catch {
      setDeleteError("The rep couldn't be deleted. Please try again; if it keeps failing, tell Blake.");
      setDeleting(false);
    }
  }

  /* ─── Loading / not-found ─── */

  if (reps === null) {
    return (
      <div className="p-5 md:px-7">
        <DetailSkeleton />
      </div>
    );
  }

  if (!rep) {
    return (
      <div className="p-5 md:px-7">
        <BackLink />
        <div className="mt-6 rounded-xl border border-line bg-surface px-6 py-14 text-center shadow-card">
          <Users size={22} className="mx-auto mb-2 text-ink-subtle" />
          <p className="text-xs font-medium text-ink">Rep not found</p>
          <p className="mt-1 text-[11px] text-ink-muted">
            {error ?? "This rep may have been removed from the roster."}
          </p>
          <Link
            href="/sales-team"
            className="mt-3 inline-block text-[11px] font-medium text-brand-700 hover:underline"
          >
            Back to the directory
          </Link>
        </div>
      </div>
    );
  }

  const seed = isSeed(rep);
  const canInvite = !seed && !!rep.email;
  const canEdit = !seed && !readOnly;
  /** Props shared by every editable field on the page. */
  const field = (key: keyof SalesRep, label: string, placeholder: string, extra: Partial<EditableProps> = {}) => ({
    label,
    placeholder,
    value: String(rep[key] ?? ""),
    disabled: !canEdit,
    onSave: (v: string) => saveField({ [key]: v }),
    ...extra,
  });

  return (
    <div className="w-full space-y-4 p-5 md:px-7">
      <PageMeta
        title={rep.name}
        description="Contact, territory assignment, and agency team for this rep."
      />
      <BackLink />

      {/* ─── Identity header ─── */}
      <header className="flex flex-wrap items-start gap-4 rounded-xl border border-line bg-surface p-4 shadow-card">
        <RepAvatar rep={rep} size={48} />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-ink-muted">
            {rep.agency && (
              <span className="inline-flex items-center gap-1">
                <Building2 size={11} className="text-ink-subtle" />
                {rep.agency}
                {!!rep.agencyCode && (
                  <span className="text-ink-subtle">· {rep.agencyCode}</span>
                )}
              </span>
            )}
            {rep.territory && (
              <span className="inline-flex items-center gap-1">
                <Map size={11} className="text-ink-subtle" />
                {rep.territory}
              </span>
            )}
            {location(rep) && (
              <span className="inline-flex items-center gap-1">
                <MapPin size={11} className="text-ink-subtle" />
                {location(rep)}
              </span>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {rep.email && (
            <button
              type="button"
              onClick={() => setEmailOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:bg-brand-800"
            >
              <Mail size={12} /> Email
            </button>
          )}
          {rep.portal === "member" && (
            <span className="inline-flex items-center gap-1 rounded-lg border border-positive/25 bg-positive-soft px-2.5 py-1.5 text-[11px] font-medium text-positive">
              <Check size={12} /> Portal member
            </span>
          )}
          {rep.portal === "staff" && (
            <span
              className="inline-flex items-center rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary"
              title="Signs in as FMG staff, so no rep invitation is needed"
            >
              FMG staff
            </span>
          )}
          {canInvite && rep.portal !== "member" && rep.portal !== "staff" && (
            <button
              type="button"
              onClick={sendInvite}
              disabled={invite === "loading"}
              className={
                "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition " +
                (invite === "done"
                  ? "border-positive/25 bg-positive-soft text-positive"
                  : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink")
              }
            >
              {invite === "loading" ? (
                <Loader2 size={12} className="animate-spin" />
              ) : invite === "done" ? (
                <Check size={12} />
              ) : (
                <UserPlus size={12} />
              )}
              {invite === "done"
                ? "Invitation sent"
                : rep.portal === "invited"
                  ? "Invited · send again"
                  : "Invite to portal"}
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setDeleteError(null);
                setConfirmDelete(true);
              }}
              disabled={deleting}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary transition hover:border-critical/40 hover:text-critical disabled:opacity-50"
            >
              {deleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Delete rep
            </button>
          )}
        </div>
      </header>

      {inviteMsg && (
        <div
          className={
            "flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] " +
            (invite === "done"
              ? "border-positive/20 bg-positive-soft text-positive"
              : "border-critical/20 bg-critical-soft text-critical")
          }
        >
          {invite === "done" ? (
            <Check size={13} className="mt-px shrink-0" />
          ) : (
            <AlertTriangle size={13} className="mt-px shrink-0" />
          )}
          {inviteMsg}
        </div>
      )}

      {(seed || readOnly) && (
        <div className="flex items-start gap-2 rounded-xl border border-warning/20 bg-warning-soft px-3 py-2 text-[11px] text-warning">
          <AlertTriangle size={13} className="mt-px shrink-0" />
          <span>
            This rep comes from the built-in roster, so editing and portal invites
            are unavailable. Run the{" "}
            <code className="rounded bg-warning-soft px-1 font-mono">sales_reps</code>{" "}
            migration to manage reps from here.
          </span>
        </div>
      )}

      {canEdit && (
        <p className="flex min-h-5 items-center gap-1.5 text-[11px] text-ink-muted" aria-live="polite">
          {saveState === "saving" ? (
            <>
              <Loader2 size={12} className="animate-spin" /> Saving…
            </>
          ) : saveState === "saved" ? (
            <span className="inline-flex items-center gap-1 font-medium text-positive">
              <Check size={12} /> Saved
            </span>
          ) : saveState === "error" ? (
            <span className="inline-flex items-center gap-1 font-medium text-critical">
              <AlertTriangle size={12} /> {saveError}
            </span>
          ) : (
            "Click any detail to change it. It saves by itself when you click away."
          )}
        </p>
      )}

      {/* ─── Detail cards ─── */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Card title="Contact" icon={Mail}>
          <Editable {...field("name", "Name", "Full name")} />
          <Editable {...field("email", "Email", "Add an email", { type: "email" })} />
          <Editable {...field("phone", "Phone", "Add a phone number", { type: "tel" })} />
        </Card>

        <Card title="Mailing address" icon={MapPin}>
          <Editable {...field("address", "Street", "Street address", { autoComplete: "street-address" })} />
          <Editable {...field("city", "City", "City")} />
          <div className="grid grid-cols-2 gap-2">
            <Editable {...field("state", "State", "MN", { maxLength: 2, upper: true })} />
            <Editable {...field("zip", "Zip", "55317", { maxLength: 10 })} />
          </div>
          {!hasMailingAddress(rep) && (
            <p className="text-[11px] text-amber-700">
              Not complete yet. Mailings need street, city, state and zip.
            </p>
          )}
        </Card>

        <Card title="Assignment" icon={Map}>
          <Editable {...field("agency", "Agency", "Unassigned", { list: "rep-agencies" })} />
          <datalist id="rep-agencies">
            {[...new Set((reps ?? []).map((r) => r.agency).filter(Boolean))].sort().map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
          <Editable
            label="Agency code"
            placeholder="None"
            value={rep.agencyCode ? String(rep.agencyCode) : ""}
            disabled={!canEdit}
            digits
            onSave={(v) => saveField({ agency_code: v === "" ? null : Number(v) })}
          />
          <Editable {...field("territory", "Territory", "Not set")} />
          <Editable {...field("samples", "Samples tier", "Not set")} />
        </Card>

        <Card title={`Agency team${teammates.length ? ` · ${teammates.length}` : ""}`} icon={Users}>
          {teammates.length === 0 ? (
            <Empty>No other reps at this agency.</Empty>
          ) : (
            <ul className="-mx-1 max-h-56 overflow-y-auto">
              {teammates.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/sales-team/${t.id}`}
                    className="flex items-center gap-2 rounded-lg px-1 py-1.5 transition hover:bg-surface-muted"
                  >
                    <RepAvatar rep={t} size={20} />
                    <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-ink">
                      {t.name}
                    </span>
                    <span className="shrink-0 truncate text-[10px] text-ink-subtle">
                      {t.territory || location(t) || ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* ─── Placeholders for the fuller build-out ─── */}
      <div className="grid gap-3 lg:grid-cols-3">
        <Placeholder
          icon={TrendingUp}
          title="Sales performance"
          body="Revenue, order count and YoY trend for this rep's accounts."
        />
        <Placeholder
          icon={ShoppingBag}
          title="Accounts"
          body="Wholesale customers assigned to this rep, with order history."
        />
        <Placeholder
          icon={Activity}
          title="Activity"
          body="Portal logins, emails sent and sample requests."
        />
      </div>

      <DeleteRepDialog
        rep={confirmDelete ? rep : null}
        busy={deleting}
        error={deleteError}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={removeRep}
      />

      <RepEmailModal
        open={emailOpen}
        onClose={() => setEmailOpen(false)}
        reps={rep.email ? [rep] : []}
      />
    </div>
  );
}

/* ─── Building blocks ─── */

function BackLink() {
  return (
    <Link
      href="/sales-team"
      className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted transition hover:text-brand-700"
    >
      <ArrowLeft size={12} /> Rep Directory
    </Link>
  );
}

function Card({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof Mail;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-line bg-surface p-3.5 shadow-card">
      <h3 className="mb-2.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">
        <Icon size={11} />
        {title}
      </h3>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

type EditableProps = {
  label: string;
  value: string;
  placeholder: string;
  disabled?: boolean;
  type?: string;
  maxLength?: number;
  autoComplete?: string;
  list?: string;
  /** Uppercase as typed (state). */
  upper?: boolean;
  /** Digits only (agency code). */
  digits?: boolean;
  onSave: (value: string) => Promise<boolean>;
};

/**
 * A detail that reads like text and edits like a field. It saves when you
 * leave it or press Enter; Escape puts back what was there. If the save
 * fails the old value comes back, so the page never shows something that
 * isn't on file.
 */
function Editable({ label, value, placeholder, disabled, type = "text", maxLength, autoComplete, list, upper, digits, onSave }: EditableProps) {
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  // Follow the saved value (after a save, or when moving to a teammate's page).
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }

  async function commit() {
    const next = draft.trim();
    if (next === value.trim()) {
      setDraft(value);
      return;
    }
    setBusy(true);
    const ok = await onSave(next);
    setBusy(false);
    if (!ok) setDraft(value);
  }

  return (
    <label className="block">
      <span className="mb-0.5 block text-[10px] font-medium uppercase tracking-[0.08em] text-ink-subtle">{label}</span>
      <input
        type={type}
        value={draft}
        placeholder={placeholder}
        disabled={disabled || busy}
        maxLength={maxLength}
        autoComplete={autoComplete ?? "off"}
        list={list}
        onChange={(e) => {
          let v = e.target.value;
          if (digits) v = v.replace(/[^\d]/g, "");
          if (upper) v = v.toUpperCase();
          setDraft(v);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setDraft(value);
            requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
          }
        }}
        className="-mx-2 block w-[calc(100%+1rem)] rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-sm text-ink placeholder:text-ink-subtle transition hover:border-line hover:bg-surface focus:border-brand-400 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:cursor-default disabled:hover:border-transparent disabled:hover:bg-transparent"
      />
    </label>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <span className="text-[11px] text-ink-subtle">{children}</span>;
}

function Placeholder({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof TrendingUp;
  title: string;
  body: string;
}) {
  return (
    <section className="rounded-xl border border-dashed border-line-strong bg-surface-muted/60 p-3.5">
      <h3 className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">
        <Icon size={11} />
        {title}
      </h3>
      <p className="mt-1.5 text-[11px] text-ink-muted">{body}</p>
      <span className="mt-2 inline-block rounded bg-surface-sunken px-1.5 py-0.5 text-[10px] font-medium text-ink-subtle">
        Coming soon
      </span>
    </section>
  );
}
