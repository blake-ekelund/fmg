"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, Check, Eye } from "lucide-react";
import { getAllowedPaths } from "@/components/navConfig";
import { useUser } from "@/components/UserContext";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { DashboardOverview } from "@/lib/dashboardOverview";
import { needsCount, todayLines, todaySummary, type TodayArea, type TodayInput, type TodayLine } from "@/lib/todayLines";
import type { useDashboardOverview } from "./hooks/useDashboardOverview";
import { AccountingPanel, SupportTicketsPanel } from "./ActionPanels";
import ApprovalsPanel from "./ApprovalsPanel";
import MarketingPlanCard from "./MarketingPlanCard";
import AskSageCard from "./AskSageCard";

/** A question for Sage about each line that needs her, so the first click is easy. */
const SAGE_ASK: Record<TodayArea, string> = {
  sales: "Why are sales down this year?",
  marketing: "What marketing is waiting on me?",
  approvals: "What is waiting for my approval?",
  accounting: "What accounting entries are due?",
  inventory: "What should we reorder first?",
  service: "Which customers are waiting on us?",
};
const SAGE_ALWAYS = [
  "How is the business doing this month?",
  "Who are our top customers this year?",
  "Show me how to do something",
  "Something isn't working",
];

type Actions = Pick<
  ReturnType<typeof useDashboardOverview>,
  "decide" | "moderateReview" | "decidePost" | "decideResolution" | "markCommissionPaid"
>;

/** Where "Review" goes when there's nothing to do inline. */
const LINK: Partial<Record<TodayArea, { href: string; label: string }>> = {
  sales: { href: "/sales", label: "See sales" },
  inventory: { href: "/inventory?filter=understock", label: "Review" },
};

/** Next month's marketing plan, when it waits for this person's OK. */
function usePlanToApprove(): string | null {
  const { profile } = useUser();
  const allowed = getAllowedPaths(profile?.access ?? null).includes("/marketing/plan");
  const [month, setMonth] = useState<string | null>(null);
  useEffect(() => {
    if (!allowed) return;
    let here = true;
    (async () => {
      try {
        const { data } = await supabaseBrowser().auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch("/api/marketing/plan?month=next", {
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const p = res.ok ? await res.json() : null;
        if (here) setMonth(p?.ready && p.plan?.status === "draft" && p.canApprove ? String(p.monthLabel).split(" ")[0] : null);
      } catch {
        // The line simply leaves the plan out.
      }
    })();
    return () => {
      here = false;
    };
  }, [allowed]);
  return month;
}

/**
 * The owner's day in six lines (Sales, Marketing, Approvals, Accounting,
 * Inventory, Customer service), each either all set or saying what waits, with
 * the work opening right under it. Built so the page can say "all caught up".
 */
export default function TodayView({
  overview,
  loading,
  actions,
  sales,
  runningLow,
  onShowEverything,
}: {
  overview: DashboardOverview;
  loading: boolean;
  actions: Actions;
  sales: TodayInput["sales"];
  runningLow: number;
  onShowEverything: () => void;
}) {
  const [open, setOpen] = useState<TodayArea | null>(null);
  const { profile } = useUser();
  const planToApprove = usePlanToApprove();
  const acct = overview.accounting;

  const lines = todayLines({
    sales,
    marketing: {
      postsToApprove: overview.postApprovalsReady && overview.canApprovePosts ? overview.pendingPosts.length : 0,
      planToApprove,
    },
    approvals: {
      shops: overview.approvals.length,
      reviews: overview.reviewsPending,
      refunds: overview.canDecideResolutions ? overview.resolutions.length : 0,
    },
    accounting: acct
      ? {
          commissionsDue: acct.commissions[0]?.dueDate ?? (acct.commissions.length ? "" : null),
          amazonDue: acct.amazon.length,
          faireDays: (acct.faire?.recentCount ?? 0) + (acct.faire?.olderCount ?? 0),
        }
      : null,
    inventory: { runningLow },
    service: { waiting: overview.ticketsWaiting },
  });
  const left = needsCount(lines);

  const body = (area: TodayArea) => {
    switch (area) {
      case "marketing":
        return (
          <div className="space-y-3">
            {overview.pendingPosts.length ? (
              <ApprovalsPanel
                resolutions={[]}
                canDecideResolutions={false}
                onDecideResolution={actions.decideResolution}
                posts={overview.pendingPosts}
                postsReady={overview.postApprovalsReady}
                canApprovePosts={overview.canApprovePosts}
                reviews={[]}
                reviewsPending={0}
                accounts={[]}
                loading={loading}
                onDecidePost={actions.decidePost}
                onModerateReview={actions.moderateReview}
                onDecideAccount={actions.decide}
              />
            ) : null}
            {planToApprove ? <MarketingPlanCard /> : null}
          </div>
        );
      case "approvals":
        return (
          <ApprovalsPanel
            resolutions={overview.resolutions}
            canDecideResolutions={overview.canDecideResolutions}
            onDecideResolution={actions.decideResolution}
            posts={[]}
            postsReady={overview.postApprovalsReady}
            canApprovePosts={false}
            reviews={overview.reviews}
            reviewsPending={overview.reviewsPending}
            accounts={overview.approvals}
            loading={loading}
            onDecidePost={actions.decidePost}
            onModerateReview={actions.moderateReview}
            onDecideAccount={actions.decide}
          />
        );
      case "accounting":
        return <AccountingPanel accounting={acct} loading={loading} onCommissionPaid={actions.markCommissionPaid} />;
      case "service":
        return <SupportTicketsPanel tickets={overview.tickets} waiting={overview.ticketsWaiting} loading={loading} />;
      default:
        return null;
    }
  };

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm leading-relaxed text-gray-700 sm:max-w-[70%]">{loading ? "Getting your day ready…" : todaySummary(lines)}</p>
        {loading ? null : left ? (
          <span className="rounded-full bg-amber-50 px-3.5 py-1.5 text-sm font-semibold text-amber-800">
            {left === 1 ? "1 thing needs you" : `${left} things need you`}
          </span>
        ) : (
          <span className="rounded-full bg-emerald-50 px-3.5 py-1.5 text-sm font-semibold text-emerald-800">All caught up</span>
        )}
      </div>

      {loading ? null : (
        <AskSageCard
          name={profile?.first_name?.trim() || undefined}
          prompts={[
            ...lines.filter((l) => l.state !== "ok").slice(0, 2).map((l) => SAGE_ASK[l.area]),
            ...SAGE_ALWAYS,
          ].slice(0, 4)}
        />
      )}

      <div className="divide-y divide-gray-100 overflow-hidden glass-card rounded-2xl">
        {lines.map((l) => {
          // A line that has just been cleared folds shut on its own.
          const isOpen = open === l.area && l.state === "needs";
          return (
            <Row key={l.area} line={l} loading={loading} open={isOpen} onToggle={() => setOpen(isOpen ? null : l.area)}>
              {isOpen ? body(l.area) : null}
            </Row>
          );
        })}
      </div>

      {!loading && !left ? (
        <div className="rounded-2xl bg-emerald-50 px-6 py-7 text-center">
          <p className="text-2xl font-semibold text-emerald-900">You&apos;re all caught up.</p>
          <p className="mt-1 text-sm text-emerald-800">Nothing else needs you today.</p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-sm">
        <button type="button" onClick={onShowEverything} className="inline-flex items-center gap-1.5 font-medium text-gray-700 hover:text-gray-900">
          Numbers and plans <ArrowRight size={14} />
        </button>
        <span className="text-gray-500">Sales charts, customers, key dates and the calendar.</span>
      </div>
    </div>
  );
}

function Row({
  line,
  loading,
  open,
  onToggle,
  children,
}: {
  line: TodayLine;
  loading: boolean;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const link = line.link ?? LINK[line.area];
  const inline = line.state === "needs" && !link;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-4 sm:px-6">
        <p className="w-40 shrink-0 text-base font-semibold text-gray-900">{line.label}</p>
        {loading ? (
          <span className="h-4 min-w-0 flex-1 animate-pulse rounded-full bg-gray-100" />
        ) : (
          <div className="min-w-0 flex-[1_1_18rem] space-y-2">
            <p className={clsx("text-[15px]", line.state === "watch" ? "text-amber-800" : "text-gray-600")}>{line.text}</p>
            {line.split ? (
              <div className="flex flex-wrap gap-2">
                {line.split.map((s) => (
                  <span
                    key={s.label}
                    className="inline-flex items-baseline gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-sm"
                  >
                    <span className="text-gray-500">{s.label}</span>
                    <span className="font-semibold tabular-nums text-gray-900">{s.value}</span>
                    {s.change != null ? (
                      <span
                        className={clsx(
                          "text-xs font-semibold tabular-nums",
                          s.change > 0 ? "text-emerald-700" : s.change < 0 ? "text-rose-700" : "text-gray-500",
                        )}
                      >
                        {s.change > 0 ? "▲" : s.change < 0 ? "▼" : ""} {Math.abs(s.change)}%
                      </span>
                    ) : (
                      <span className="text-xs text-gray-400">new</span>
                    )}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        )}
        {loading ? null : inline ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className={clsx(
              "min-h-11 rounded-lg px-5 text-sm font-semibold transition",
              open ? "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50" : "bg-gray-900 text-white hover:bg-gray-800",
            )}
          >
            {open ? "Close" : "Review"}
          </button>
        ) : link && (line.state !== "ok" || line.area === "sales") ? (
          <Link
            href={link.href}
            className={clsx(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold transition",
              line.state === "needs"
                ? "bg-gray-900 text-white hover:bg-gray-800"
                : line.link
                  ? "border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  : "text-gray-600 hover:bg-gray-50 hover:text-gray-900",
            )}
          >
            {line.area === "sales" ? <Eye size={15} /> : null}
            {link.label}
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
            <Check size={17} strokeWidth={2.6} /> All set
          </span>
        )}
      </div>
      {open ? <div className="px-5 pb-5 sm:px-6">{children}</div> : null}
    </div>
  );
}
