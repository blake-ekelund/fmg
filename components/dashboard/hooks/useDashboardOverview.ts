"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { BrandFilter } from "@/types/brand";
import type { DashboardOverview } from "@/lib/dashboardOverview";
import { MARKETING_DAYS_LAST_YEAR } from "@/lib/marketingDays";

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function localISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Calendar window: the start of this month through the end of the last year
 * the calendar can page to (it runs as far as the promo-day list), and never
 * less than three months out.
 */
function calendarWindow(): { from: string; to: string } {
  const now = new Date();
  const threeMonths = localISO(new Date(now.getFullYear(), now.getMonth() + 4, 0));
  const lastYearEnd = `${MARKETING_DAYS_LAST_YEAR}-12-31`;
  return {
    from: localISO(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: lastYearEnd > threeMonths ? lastYearEnd : threeMonths,
  };
}

const EMPTY: DashboardOverview = {
  orders: [],
  ordersNewCount: 0,
  tickets: [],
  ticketsWaiting: 0,
  approvals: [],
  reviews: [],
  reviewsPending: 0,
  failedPosts: [],
  pendingPosts: [],
  postApprovalsReady: true,
  canApprovePosts: false,
  resolutions: [],
  canDecideResolutions: false,
  accounting: null,
  events: [],
  errors: [],
};

/** Refresh often enough that a waiting customer shows up without a reload. */
const POLL_MS = 60_000;

/** `as`: whose dashboard to answer for (Blake's switcher only; the server
 *  ignores it for anyone else). */
export function useDashboardOverview(brand: BrandFilter, as: string | null = null) {
  const [data, setData] = useState<DashboardOverview>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { from, to } = calendarWindow();
      const qs = new URLSearchParams({ brand, from, to });
      if (as) qs.set("as", as);
      const res = await fetch(`/api/dashboard/overview?${qs}`, {
        headers: await authHeader(),
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error ?? `Couldn't load (${res.status})`);
      } else {
        setData({ ...EMPTY, ...(json as DashboardOverview) });
        setError(null);
      }
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setLoading(false);
    }
  }, [brand, as]);

  useEffect(() => {
    setLoading(true);
    load();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [load]);

  /** Approve or deny a wholesale application, dropping it from the list on success. */
  const decide = useCallback(
    async (id: string, status: "approved" | "denied"): Promise<string | null> => {
      try {
        const res = await fetch("/api/partners", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", ...(await authHeader()) },
          body: JSON.stringify({ id, status }),
        });
        if (!res.ok) {
          const json = await res.json().catch(() => null);
          return json?.error ?? `Couldn't save (${res.status})`;
        }
        setData((d) => ({ ...d, approvals: d.approvals.filter((a) => a.id !== id) }));
        return null;
      } catch {
        return "Couldn't reach the server.";
      }
    },
    [],
  );

  /** Approve or reject a product review, dropping it from the list on success. */
  const moderateReview = useCallback(
    async (id: string, status: "approved" | "rejected"): Promise<string | null> => {
      try {
        const res = await fetch(`/api/product-reviews/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", ...(await authHeader()) },
          body: JSON.stringify({ status }),
        });
        if (!res.ok) {
          const json = await res.json().catch(() => null);
          return json?.error ?? `Couldn't save (${res.status})`;
        }
        setData((d) => ({
          ...d,
          reviews: d.reviews.filter((r) => r.id !== id),
          reviewsPending: Math.max(0, d.reviewsPending - 1),
        }));
        // Pull the next one in behind it.
        void load();
        return null;
      } catch {
        return "Couldn't reach the server.";
      }
    },
    [load],
  );

  /**
   * Publish a failed social post again, now. Only offered for posts where
   * nothing went out — the publish endpoint starts every platform over, so a
   * half-published post is fixed from its own page instead.
   */
  const retryPost = useCallback(
    async (id: string): Promise<string | null> => {
      try {
        const res = await fetch(`/api/social/posts/${id}/publish`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(await authHeader()) },
          body: "{}",
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) return json?.error ?? `Couldn't publish (${res.status})`;
        const status = json?.post?.status as string | undefined;
        if (status === "failed" || status === "partial") {
          void load();
          return json?.post?.last_error || "It failed again. Open the post to see why.";
        }
        setData((d) => ({ ...d, failedPosts: d.failedPosts.filter((p) => p.id !== id) }));
        return null;
      } catch {
        return "Couldn't reach the server.";
      }
    },
    [load],
  );

  /**
   * Approve a scheduled blog or social post so it can go out, or send it back
   * to its writer as a draft. Approving is owner / admin only (the endpoint
   * enforces it).
   */
  const decidePost = useCallback(
    async (kind: "blog" | "social", id: string, decision: "approve" | "sendBack"): Promise<string | null> => {
      try {
        const res = await fetch("/api/approvals", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(await authHeader()) },
          body: JSON.stringify({ kind, id, action: decision }),
        });
        if (!res.ok) {
          const json = await res.json().catch(() => null);
          return json?.error ?? `Couldn't save (${res.status})`;
        }
        setData((d) => ({
          ...d,
          pendingPosts: d.pendingPosts.filter((p) => !(p.kind === kind && p.id === id)),
        }));
        return null;
      } catch {
        return "Couldn't reach the server.";
      }
    },
    [],
  );

  /**
   * Approve or decline a chat resolution (store credit, replacement, refund).
   * Approving carries it out at once; owner only (the endpoint enforces it).
   */
  const decideResolution = useCallback(
    async (id: string, decision: "approve" | "decline", note?: string): Promise<string | null> => {
      try {
        const res = await fetch("/api/support/resolutions", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(await authHeader()) },
          body: JSON.stringify({ id, action: decision, note }),
        });
        if (!res.ok) {
          const json = await res.json().catch(() => null);
          // A failed approval stays listed, now carrying its error.
          void load();
          return json?.error ?? `Couldn't save (${res.status})`;
        }
        setData((d) => ({ ...d, resolutions: d.resolutions.filter((r) => r.id !== id) }));
        return null;
      } catch {
        return "Couldn't reach the server.";
      }
    },
    [load],
  );

  /** Mark a month's commissions paid, dropping the reminder on success. */
  const markCommissionPaid = useCallback(async (taskId: string): Promise<string | null> => {
    try {
      const res = await fetch("/api/dashboard/commissions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ taskId }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        return json?.error ?? `Couldn't save (${res.status})`;
      }
      setData((d) =>
        d.accounting
          ? {
              ...d,
              accounting: {
                ...d.accounting,
                commissions: d.accounting.commissions.filter((c) => c.taskId !== taskId),
              },
              events: d.events.filter((e) => e.id !== `task:${taskId}`),
            }
          : d,
      );
      return null;
    } catch {
      return "Couldn't reach the server.";
    }
  }, []);

  return {
    data,
    loading,
    error,
    decide,
    moderateReview,
    retryPost,
    decidePost,
    decideResolution,
    markCommissionPaid,
    reload: load,
  };
}
