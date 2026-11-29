"use client";

import { useState } from "react";
import clsx from "clsx";
import { BadgeCheck, Check, Hourglass, Info } from "lucide-react";
import { useUser } from "@/components/UserContext";
import { supabaseBrowser } from "@/lib/supabase/browser";

/**
 * Where a blog or social post stands on approval, shown in its editor.
 *
 *   draft      a reminder that scheduling is what sends it for approval
 *   scheduled  "Needs approval before it goes out" — with an Approve button
 *              for an owner or admin — or "Approved"
 *
 * Renders nothing when the post has no `approved_at` field at all, which is
 * the case until the approvals database update has been applied.
 */

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function ApprovalNote({
  kind,
  id,
  status,
  approvedAt,
  leadDays,
  className,
}: {
  kind: "blog" | "social";
  id: string;
  status: string;
  /** The post's approved_at; undefined before the database update. */
  approvedAt: string | null | undefined;
  /** Blog only: how far ahead a writer has to schedule. */
  leadDays?: number;
  className?: string;
}) {
  const { profile } = useUser();
  const approver = profile?.access === "owner" || profile?.access === "admin";

  // What was approved from this note, kept only while the same saved state is
  // on screen (an edit that voids approval changes approvedAt underneath).
  const stamp = `${id}:${status}:${approvedAt ?? ""}`;
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (approvedAt === undefined) return null;
  const approved = !!approvedAt || done === stamp;

  async function approve() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ kind, id, action: "approve" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) setError(json?.error ?? `Couldn't save (${res.status})`);
      else setDone(stamp);
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  }

  if (status === "draft") {
    return (
      <p className={clsx("flex items-start gap-1.5 text-xs text-gray-500", className)}>
        <Info size={13} className="mt-0.5 shrink-0 text-gray-400" />
        <span>
          Scheduling sends this for approval. It won&apos;t go out until it&apos;s approved
          {leadDays && !approver ? `, so schedule it at least ${leadDays} days ahead.` : "."}
        </span>
      </p>
    );
  }
  if (status !== "scheduled") return null;

  return (
    <div className={clsx("min-w-0", className)}>
      {approved ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          <BadgeCheck size={15} className="shrink-0 text-emerald-600" />
          <span className="truncate">Approved — it will go out as scheduled</span>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <Hourglass size={14} className="shrink-0 text-amber-600" />
          <span className="min-w-0 flex-1 font-medium">Needs approval before it goes out</span>
          {approver && (
            <button
              type="button"
              disabled={busy}
              onClick={approve}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-green-700 disabled:opacity-50"
            >
              <Check size={12} /> {busy ? "Saving…" : "Approve"}
            </button>
          )}
        </div>
      )}
      {error && <p className="mt-1 text-xs text-rose-700">{error}</p>}
    </div>
  );
}
