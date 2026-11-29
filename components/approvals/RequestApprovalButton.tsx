"use client";

import { useState } from "react";
import clsx from "clsx";
import { Hourglass, Loader2, UserCheck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";

/**
 * "Send for approval" for a draft blog or social post.
 *
 * Sending flags the draft so it shows on the dashboard's Approvals card; the
 * post stays an ordinary draft the writer can keep editing. Once sent, the
 * button turns into a "Waiting for approval" note with Withdraw.
 */

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function RequestApprovalButton({
  kind,
  id,
  requestedAt,
  disabled,
  beforeRequest,
  className,
}: {
  kind: "blog" | "social";
  id: string;
  /** The post's review_requested_at; undefined before the database update. */
  requestedAt: string | null | undefined;
  disabled?: boolean;
  /** Save unsaved edits first (the blog editor doesn't autosave). */
  beforeRequest?: () => Promise<void>;
  className?: string;
}) {
  // What this button last did, kept only while the post it was done to is
  // still the one on screen and its saved value hasn't changed underneath.
  const stamp = `${id}:${requestedAt ?? ""}`;
  const [local, setLocal] = useState<{ stamp: string; waiting: boolean } | null>(null);
  const waiting = local && local.stamp === stamp ? local.waiting : !!requestedAt;
  const setWaiting = (w: boolean) => setLocal({ stamp, waiting: w });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(action: "request" | "clear") {
    setBusy(true);
    setError(null);
    try {
      if (action === "request" && beforeRequest) await beforeRequest();
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ kind, id, action }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) setError(json?.error ?? `Couldn't save (${res.status})`);
      else setWaiting(action === "request");
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={clsx("min-w-0", className)}>
      {waiting ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <Hourglass size={14} className="shrink-0 text-amber-600" />
          <span className="min-w-0 flex-1 truncate font-medium">Waiting for approval</span>
          <button
            type="button"
            disabled={busy || disabled}
            onClick={() => send("clear")}
            className="shrink-0 text-xs font-medium text-amber-800 underline underline-offset-2 hover:text-amber-950 disabled:opacity-50"
          >
            {busy ? "Saving…" : "Withdraw"}
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy || disabled}
          onClick={() => send("request")}
          className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-800 transition hover:bg-gray-50 disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <UserCheck size={14} />}
          Send for approval
        </button>
      )}
      {error && <p className="mt-1 text-xs text-rose-700">{error}</p>}
    </div>
  );
}
