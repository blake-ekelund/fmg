"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Loader2, Sparkles, Target } from "lucide-react";
import { useUser } from "@/components/UserContext";
import { getAllowedPaths } from "@/components/navConfig";
import { openHelpAssistant } from "@/components/HelpAssistant";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { MarketingPlan } from "@/lib/marketingPlan";

/**
 * Dashboard card for the monthly marketing plan.
 *
 * It asks for whatever the plan needs next:
 *   no plan for next month      → "Plan it with Sage"
 *   a draft waiting             → the goal, what's in it, Approve (owner/admin)
 *   approved                    → how much of it is built and done
 * It shows next month's plan, or this month's while next month has none and
 * this month's is still in flight. Self-contained (its own fetch), so the
 * dashboard's overview endpoint doesn't have to know about plans.
 */

type Payload = { ready: boolean; month: string; monthLabel: string; plan: MarketingPlan | null; canApprove: boolean };

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function fetchPlan(month: "this" | "next"): Promise<Payload | null> {
  const res = await fetch(`/api/marketing/plan?month=${month}`, { headers: await authHeader(), cache: "no-store" });
  return res.ok ? ((await res.json()) as Payload) : null;
}

export default function MarketingPlanCard() {
  const { profile } = useUser();
  const allowed = getAllowedPaths(profile?.access ?? null).includes("/marketing/plan");
  const [next, setNext] = useState<Payload | null>(null);
  const [current, setCurrent] = useState<Payload | null>(null);
  const [approving, setApproving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [n, c] = await Promise.all([fetchPlan("next"), fetchPlan("this")]);
      setNext(n);
      setCurrent(c);
    } catch {
      // the card just stays hidden
    }
  }, []);

  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);

  if (!allowed || !next || !next.ready) return null;

  const monthName = next.monthLabel.split(" ")[0];
  const href = (p: Payload) => `/marketing/plan?month=${p.month.slice(0, 7)}`;

  async function approve() {
    if (!next) return;
    setApproving(true);
    try {
      const res = await fetch("/api/marketing/plan", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ month: next.month, action: "approve" }),
      });
      if (res.ok) await load();
    } finally {
      setApproving(false);
    }
  }

  const shell = (children: React.ReactNode, tone: "plain" | "attention" = "plain") => (
    <section
      className={`overflow-hidden rounded-xl border bg-white ${tone === "attention" ? "border-amber-200" : "border-gray-200"}`}
    >
      {children}
    </section>
  );

  const header = (title: string, sub?: string) => (
    <div className="flex items-center gap-2.5 border-b border-gray-100 px-4 py-3">
      <Target size={15} className="shrink-0 text-gray-400" />
      <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
      {sub ? <span className="ml-auto text-xs text-gray-400">{sub}</span> : null}
    </div>
  );

  const counts = (plan: MarketingPlan) => {
    const n = (k: string) => plan.items.filter((i) => i.kind === k && i.status !== "skipped").length;
    return [
      [n("email"), "email"],
      [n("blog"), "blog"],
      [n("social"), "social"],
      [n("website"), "website"],
    ]
      .filter(([c]) => (c as number) > 0)
      .map(([c, l]) => `${c} ${l}`)
      .join(" · ");
  };

  const progress = (p: Payload) => {
    const items = p.plan!.items.filter((i) => i.status !== "skipped");
    const done = items.filter((i) => i.status === "done").length;
    const drafted = items.filter((i) => i.status === "drafted").length;
    return (
      <div className="px-4 py-3.5">
        <p className="line-clamp-2 text-sm font-medium text-gray-900">{p.plan!.goal || `${p.monthLabel} plan`}</p>
        <div className="mt-2.5 flex h-1.5 overflow-hidden rounded-full bg-gray-100">
          <div className="bg-emerald-500" style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} />
          <div className="bg-sky-400" style={{ width: `${items.length ? (drafted / items.length) * 100 : 0}%` }} />
        </div>
        <p className="mt-1.5 text-xs text-gray-500">
          {done} of {items.length} done{drafted ? ` · ${drafted} drafted` : ""}
        </p>
        <Link href={href(p)} className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-gray-600 hover:text-gray-900">
          Open the plan <ArrowRight size={12} />
        </Link>
      </div>
    );
  };

  // 1. Next month's plan is waiting for sign-off.
  if (next.plan && next.plan.status === "draft") {
    return shell(
      <>
        {header(`${monthName} plan`, "Needs approval")}
        <div className="px-4 py-3.5">
          <p className="line-clamp-2 text-sm font-medium text-gray-900">{next.plan.goal || "Next month's marketing plan"}</p>
          <p className="mt-1 text-xs text-gray-500">{counts(next.plan) || "No items yet"}</p>
          <div className="mt-3 flex items-center gap-2">
            {next.canApprove ? (
              <button
                onClick={() => void approve()}
                disabled={approving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-gray-800 disabled:opacity-50"
              >
                {approving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Approve
              </button>
            ) : null}
            <Link
              href={href(next)}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-50"
            >
              Review it <ArrowRight size={12} />
            </Link>
          </div>
        </div>
      </>,
      "attention",
    );
  }

  // 2. Next month is approved: show how it's coming along.
  if (next.plan) return shell(<>{header(`${monthName} plan`, "Approved")}{progress(next)}</>);

  // 3. Nothing for next month yet. Keep this month's plan in view if it's
  //    still in flight, and ask for next month's either way.
  const thisMonthName = current?.monthLabel.split(" ")[0];
  return shell(
    <>
      {current?.plan ? (
        <>
          {header(`${thisMonthName} plan`, current.plan.status === "approved" ? "Approved" : "Draft")}
          {progress(current)}
          <div className="border-t border-gray-100" />
        </>
      ) : (
        header("Marketing plan")
      )}
      <div className="px-4 py-3.5">
        <p className="text-sm font-medium text-gray-900">No plan for {monthName} yet</p>
        <p className="mt-0.5 text-xs text-gray-500">Emails, blog, social and website, built around the month&apos;s key dates.</p>
        <button
          onClick={() => openHelpAssistant(`Let's plan our marketing for ${next.monthLabel}.`, { fresh: true })}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-gray-800"
        >
          <Sparkles size={12} /> Plan {monthName} with Sage
        </button>
      </div>
    </>,
  );
}
