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
  events: [],
  errors: [],
};

/** Refresh often enough that a waiting customer shows up without a reload. */
const POLL_MS = 60_000;

export function useDashboardOverview(brand: BrandFilter) {
  const [data, setData] = useState<DashboardOverview>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { from, to } = calendarWindow();
      const qs = new URLSearchParams({ brand, from, to });
      const res = await fetch(`/api/dashboard/overview?${qs}`, {
        headers: await authHeader(),
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error ?? `Couldn't load (${res.status})`);
      } else {
        setData(json as DashboardOverview);
        setError(null);
      }
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setLoading(false);
    }
  }, [brand]);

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

  return { data, loading, error, decide, reload: load };
}
