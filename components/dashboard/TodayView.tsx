"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, Boxes, Calculator, Check, ClipboardCheck, Headphones, Megaphone, TrendingDown, TrendingUp, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { getAllowedPaths } from "@/components/navConfig";
import { useUser } from "@/components/UserContext";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { DashboardOverview } from "@/lib/dashboardOverview";
import { needsCount, todayLines, type TodayArea, type TodayInput, type TodayLine } from "@/lib/todayLines";
import type { useDashboardOverview } from "./hooks/useDashboardOverview";
import { AccountingPanel, SupportTicketsPanel } from "./ActionPanels";
import ApprovalsPanel from "./ApprovalsPanel";
import MarketingPlanCard from "./MarketingPlanCard";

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
  onSagePrompts,
}: {
  overview: DashboardOverview;
  loading: boolean;
  actions: Actions;
  sales: TodayInput["sales"];
  runningLow: number;
  onShowEverything: () => void;
  /** Hands the questions that fit today up to the header card's Sage box. */
  onSagePrompts?: (prompts: string[]) => void;
}) {
  const [open, setOpen] = useState<TodayArea | null>(null);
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

  // The Sage box lives in the header card; tell it what to offer today.
  const sagePrompts = loading
    ? ""
    : [...lines.filter((l) => l.state !== "ok").slice(0, 2).map((l) => SAGE_ASK[l.area]), ...SAGE_ALWAYS].slice(0, 4).join("\n");
  useEffect(() => {
    if (sagePrompts) onSagePrompts?.(sagePrompts.split("\n"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sagePrompts]);

  return (
    <div className="w-full space-y-5">
      <div className="divide-y divide-brand-900/[0.07] overflow-hidden glass-card rounded-2xl">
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
        <button
          type="button"
          onClick={onShowEverything}
          className="live-btn inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-white/70 px-3.5 font-semibold text-ink-secondary hover:bg-white hover:text-ink"
        >
          Numbers and plans <ArrowRight size={15} className="nudge" />
        </button>
        <span className="text-gray-500">Sales charts, customers, key dates and the calendar.</span>
      </div>
    </div>
  );
}

/* What each line is about, at a glance. */
const AREA_ICON: Record<TodayArea, LucideIcon> = {
  sales: TrendingUp,
  marketing: Megaphone,
  approvals: ClipboardCheck,
  accounting: Calculator,
  inventory: Boxes,
  service: Headphones,
};

/** An eye whose pupil looks around while its button is hovered (see .live-btn in globals.css). */
function LookingEye({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="eye shrink-0">
      <path
        d="M2.2 12S5.8 5.2 12 5.2 21.8 12 21.8 12 18.2 18.8 12 18.8 2.2 12 2.2 12Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <circle className="eye-pupil" cx="12" cy="12" r="3.1" fill="currentColor" />
    </svg>
  );
}

/** "$647.6K" → 647600, for the share bars. NaN when it isn't a figure. */
function moneyValue(v: string): number {
  const m = /([\d,.]+)\s*([KMB])?/i.exec(v);
  if (!m) return NaN;
  const n = parseFloat(m[1].replace(/,/g, ""));
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase() as "K" | "M" | "B"] ?? 1;
  return n * mult;
}

const BTN = "live-btn inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-[15px] font-semibold";
const BTN_PRIMARY = "bg-brand-700 text-white shadow-[0_8px_18px_-10px_rgb(16_41_58/0.7)] hover:bg-brand-600";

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
  const Icon = AREA_ICON[line.area];
  const total = line.split ? line.split.reduce((sum, s) => sum + (moneyValue(s.value) || 0), 0) : 0;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-6 py-5">
        <span
          className={clsx(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl",
            loading
              ? "bg-gray-100 text-gray-400"
              : line.state === "ok"
                ? "bg-emerald-50 text-emerald-700"
                : "bg-amber-50 text-amber-700",
          )}
        >
          <Icon size={20} strokeWidth={1.9} />
        </span>
        <div className="min-w-0 flex-[1_1_16rem]">
          <p className="text-[17px] font-semibold leading-tight text-ink">{line.label}</p>
          {loading ? (
            <span className="mt-2 block h-3.5 w-2/3 animate-pulse rounded-full bg-gray-100" />
          ) : (
            <p className={clsx("mt-1 text-[15px] leading-snug", line.state === "watch" ? "text-amber-800" : "text-ink-secondary")}>
              {line.text}
            </p>
          )}
        </div>
        {loading ? null : inline ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className={clsx(BTN, open ? "border border-line-strong bg-white text-ink-secondary hover:bg-surface-muted" : BTN_PRIMARY)}
          >
            {open ? <X size={17} /> : <LookingEye />}
            {open ? "Close" : "Review"}
          </button>
        ) : link && (line.state !== "ok" || line.area === "sales") ? (
          <Link
            href={link.href}
            className={clsx(
              BTN,
              line.state === "needs"
                ? BTN_PRIMARY
                : line.link
                  ? "border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  : "border border-line bg-white/70 text-ink-secondary hover:bg-white hover:text-ink",
            )}
          >
            {line.link && line.state !== "needs" ? <TrendingDown size={17} className="bob shrink-0" /> : <LookingEye />}
            {link.label}
            <ArrowRight size={16} className="nudge shrink-0" />
          </Link>
        ) : (
          <span className="check-pop inline-flex min-h-9 items-center gap-1.5 rounded-full bg-emerald-50 px-3.5 text-sm font-semibold text-emerald-700">
            <Check size={16} strokeWidth={2.8} /> All set
          </span>
        )}

        {/* Sales by channel: two figures side by side, each with its change
            on last year and its share of the total. */}
        {!loading && line.split ? (
          <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 sm:pl-[3.75rem]">
            {line.split.map((s) => {
              const share = total > 0 ? Math.round(((moneyValue(s.value) || 0) / total) * 100) : null;
              const up = (s.change ?? 0) > 0;
              const down = (s.change ?? 0) < 0;
              return (
                <div key={s.label} className="rounded-2xl bg-white/75 px-4 py-3.5 ring-1 ring-brand-900/[0.07]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-ink-muted">{s.label}</span>
                    {s.change != null ? (
                      <span
                        className={clsx(
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-semibold tabular-nums",
                          up ? "bg-emerald-50 text-emerald-700" : down ? "bg-rose-50 text-rose-700" : "bg-gray-100 text-gray-600",
                        )}
                      >
                        {up ? <TrendingUp size={14} /> : down ? <TrendingDown size={14} /> : null}
                        {up ? "Up" : down ? "Down" : "Flat"} {Math.abs(s.change)}%
                      </span>
                    ) : (
                      <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[13px] font-semibold text-gray-600">New</span>
                    )}
                  </div>
                  <div className="mt-1.5 text-[1.75rem] font-semibold leading-none tracking-tight tabular-nums text-ink">{s.value}</div>
                  {share != null ? (
                    <div className="mt-3 flex items-center gap-2.5">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-brand-900/[0.08]">
                        <div
                          className={clsx("grow-bar h-full rounded-full", down ? "bg-rose-400" : "bg-emerald-500")}
                          style={{ width: `${share}%` }}
                        />
                      </div>
                      <span className="shrink-0 text-[13px] text-ink-muted">{share}% of sales</span>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
      {open ? <div className="px-6 pb-6 sm:pl-[5.25rem]">{children}</div> : null}
    </div>
  );
}
