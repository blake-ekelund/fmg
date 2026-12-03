"use client";

import clsx from "clsx";
import { useState } from "react";
import { Globe, Loader2, Lock, Send, Users } from "lucide-react";
import type { UserRole } from "@/components/UserContext";
import { getAllowedPaths } from "@/components/navConfig";
import { describeSchedule } from "@/lib/reports/schedule";
import type { Audience, Report } from "@/lib/reports/types";

/* Publish a report (or change who can see a published one): everyone on the
   team, only some roles, or just its creator. Whoever opens it still sees only
   the data their own role allows. */

const ROLE_LABEL: Partial<Record<UserRole, string>> = {
  owner: "Owners",
  admin: "Admins",
  user: "Staff",
  sales: "Sales",
  marketing: "Marketing",
  operations: "Operations",
  investor: "Investors",
};

/** Roles that can open Reports at all — the ones worth offering. */
const REPORT_ROLES = (Object.keys(ROLE_LABEL) as UserRole[]).filter((r) => getAllowedPaths(r).includes("/reports"));

export function audienceLabel(report: Pick<Report, "audience" | "audience_roles">): string {
  const a = report.audience ?? "team";
  if (a === "private") return "Only you";
  if (a === "roles") {
    const names = (report.audience_roles ?? []).map((r) => ROLE_LABEL[r as UserRole] ?? r);
    return names.length ? names.join(", ") : "Some roles";
  }
  return "Everyone on the team";
}

export default function PublishDialog({
  report,
  mode,
  onClose,
  onSubmit,
}: {
  report: Report;
  /** publish = a draft's first publish; share = change a published report's audience. */
  mode: "publish" | "share";
  onClose: () => void;
  onSubmit: (choice: { audience: Audience; audience_roles: string[] } | null) => Promise<void>;
}) {
  // Before the publish migration there's no audience to choose: it goes to the team.
  const canChoose = report.audience !== undefined;
  const [audience, setAudience] = useState<Audience>(report.audience ?? "team");
  const [roles, setRoles] = useState<string[]>(report.audience_roles?.length ? report.audience_roles : ["owner", "admin"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (canChoose && audience === "roles" && !roles.length) {
      setError("Pick at least one role.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(canChoose ? { audience, audience_roles: audience === "roles" ? roles : [] } : null);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't publish the report.");
      setBusy(false);
    }
  }

  const option = (key: Audience, Icon: typeof Globe, title: string, body: string) => (
    <label
      className={clsx(
        "flex cursor-pointer items-start gap-3 rounded-xl border p-3",
        audience === key ? "border-brand-700 bg-brand-50/60" : "border-line hover:border-line-strong",
      )}
    >
      <input type="radio" name="audience" checked={audience === key} onChange={() => setAudience(key)} className="mt-1" />
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="block text-xs text-ink-secondary">{body}</span>
      </span>
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold text-ink">{mode === "publish" ? "Publish this report" : "Who can see this report"}</h2>
        <p className="mt-1 text-sm text-ink-secondary">
          {mode === "publish"
            ? "Publishing puts it on the Reports list for the people you pick. Changes you make later stay with you until you publish them."
            : "Changes here apply straight away."}
        </p>

        {canChoose ? (
          <div className="mt-4 space-y-2">
            {option("team", Globe, "Everyone on the team", "Anyone at FMG who can open Reports.")}
            {option("roles", Users, "Only some roles", "Pick the roles below.")}
            {audience === "roles" && (
              <div className="ml-9 flex flex-wrap gap-x-4 gap-y-1.5">
                {REPORT_ROLES.map((r) => (
                  <label key={r} className="flex items-center gap-1.5 text-sm text-ink-secondary">
                    <input
                      type="checkbox"
                      checked={roles.includes(r)}
                      onChange={(e) => setRoles((list) => (e.target.checked ? [...list, r] : list.filter((x) => x !== r)))}
                    />
                    {ROLE_LABEL[r]}
                  </label>
                ))}
              </div>
            )}
            {option("private", Lock, "Just me", "Keep it to yourself; nobody else sees it on the list.")}
            <p className="pt-1 text-xs text-ink-muted">Whoever opens it only sees the numbers their own role allows.</p>
          </div>
        ) : (
          <p className="mt-4 rounded-xl bg-surface-sunken px-3 py-2 text-xs text-ink-secondary">
            It will be shared with everyone on the team. Choosing who sees it needs a database update (migration 20261202030000).
          </p>
        )}

        {mode === "publish" && report.schedule && (
          <p className="mt-3 text-xs text-ink-secondary">
            Its email ({describeSchedule(report.schedule)}) starts when you publish.
          </p>
        )}

        {error && <p className="mt-3 text-sm text-critical">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink-secondary hover:border-line-strong">
            Cancel
          </button>
          <button
            onClick={() => void submit()}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {mode === "publish" ? "Publish" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
