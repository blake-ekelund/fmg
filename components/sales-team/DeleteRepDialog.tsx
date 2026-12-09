"use client";

import { useEffect } from "react";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import type { SalesRep } from "./reps";
import { agencyTint, initials } from "./repShared";

/**
 * "Delete this rep?" — shown instead of the browser's own confirm box, on the
 * rep's page and in the edit pop-up. It names who is about to go, says what
 * deleting does and doesn't do, and keeps any failure in view.
 */
export default function DeleteRepDialog({
  rep,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  /** The rep to delete; null keeps the dialog closed. */
  rep: SalesRep | null;
  busy: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  // Escape closes it, unless the delete is already under way.
  useEffect(() => {
    if (!rep || busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rep, busy, onCancel]);

  if (!rep) return null;

  const hasLogin = rep.portal === "member" || rep.portal === "invited";

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" onClick={busy ? undefined : onCancel}>
      <div className="absolute inset-0 bg-gray-900/40 backdrop-blur-sm" />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-rep-title"
        className="relative w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 pt-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-50 text-red-600">
            <Trash2 size={18} />
          </div>
          <h3 id="delete-rep-title" className="mt-4 text-lg font-semibold text-gray-900">
            Delete this rep?
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-gray-600">
            They come off the Rep Directory for good. This can&apos;t be undone.
          </p>

          {/* Who is about to go */}
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5">
            <span
              className={
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold " + agencyTint(rep)
              }
            >
              {initials(rep.name)}
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-gray-900">{rep.name}</div>
              <div className="truncate text-xs text-gray-500">
                {[rep.agency, rep.territory, rep.email].filter(Boolean).join(" · ") || "No details on file"}
              </div>
            </div>
          </div>

          {hasLogin && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-800">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>
                {rep.portal === "member"
                  ? "This rep has a portal login. Deleting them here does not switch that login off."
                  : "This rep has been invited to the portal. Deleting them here does not cancel that invitation."}
              </span>
            </div>
          )}

          {error && (
            <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2.5 text-xs leading-relaxed text-red-700">
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 px-6 pb-6 pt-5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            autoFocus
            className="rounded-xl px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-100 disabled:opacity-50"
          >
            Keep rep
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            {busy ? "Deleting…" : "Delete rep"}
          </button>
        </div>
      </div>
    </div>
  );
}
