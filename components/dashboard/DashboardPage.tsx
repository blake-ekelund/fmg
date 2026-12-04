"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import clsx from "clsx";
import { useUser } from "@/components/UserContext";
import { useBrand } from "@/components/BrandContext";
import { useDashboardSales } from "./hooks/useDashboardSales";
import { useDashboardTasks } from "./hooks/useDashboardTasks";
import { useMonthlySales } from "./hooks/useMonthlySales";
import { useDashboardCustomers } from "./hooks/useDashboardCustomers";
import { useDashboardInventory } from "./hooks/useDashboardInventory";
import PulseRow from "./PulseRow";
import CustomerHealthSection from "./CustomerHealthSection";
import { useDashboardOverview } from "./hooks/useDashboardOverview";
import {
  AccountingPanel,
  FailedPostsPanel,
  RecentOrdersPanel,
  SupportTicketsPanel,
} from "./ActionPanels";
import ApprovalsPanel from "./ApprovalsPanel";
import UpcomingCalendar from "./UpcomingCalendar";
import KeyDatesCard from "./KeyDatesCard";
import MarketingPlanCard from "./MarketingPlanCard";
import TodayView from "./TodayView";
import AskSageCard from "./AskSageCard";
import { CreativeView, CustomerCareView, MyTasksCard, TeamWorkload } from "./PersonViews";
import { PEOPLE, homePerson, visiblePeople, type DashboardPerson } from "@/lib/dashboardPeople";
import { setViewAs } from "@/lib/viewAs";
import PageMeta from "@/components/PageMeta";
import PinnedTiles from "./PinnedTiles";
import { ChevronDown, Eye } from "lucide-react";
import InventoryCategory from "./categories/InventoryCategory";
import AssetLibraryCategory from "./categories/AssetLibraryCategory";
import WorkflowCategory from "./categories/WorkflowCategory";
import WholesaleCategory from "./categories/WholesaleCategory";
import D2CCategory from "./categories/D2CCategory";
import MonthlySalesCategory from "./categories/MonthlySalesCategory";


function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatToday(): string {
  return new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/* ─── Stagger animation variants ─── */
const containerVariants = {
  hidden: {},
  show: {
    transition: { staggerChildren: 0.08 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" as const } },
};

/* ═══════════════════════════════════════════════════
   Main Page — Zoned Layout
   Zone A: Header (greeting; shown in the top bar)
   Left column:  sales KPIs (pulse tiles), orders to enter in Fishbowl,
                 social posts that failed, customer health (Wholesale + D2C)
   Right column: open support tickets, approvals (blog + social posts,
                 reviews, wholesale accounts),
                 accounting (Amazon payouts, commissions, Faire payouts),
                 the upcoming-items calendar
   Zone E: The category widget wall, collapsed
   (Bottom-right belongs to Sage; the old "+" quick-create button is gone.)
   ═══════════════════════════════════════════════════ */
export default function DashboardPage() {
  const { profile } = useUser();
  const { brand } = useBrand();

  const [showAll, setShowAll] = useState(false);
  /* One view per person: Julie (CEO), Brooke (creative), Blake (operations, the
     full layout) and Karen (customer care). Everyone sees only their own.
     Blake gets a switcher, and someone else's view is loaded with THEIR
     permissions (see lib/dashboardPeople.ts). His pick is remembered in this
     browser. */
  // Switching sets "view as" for the whole app (lib/viewAs.ts), so the
  // sidebar and pages follow; `profile` already carries their role then.
  const { viewingAs: appViewingAs } = useUser();
  const tabs = PEOPLE.filter((p) => visiblePeople(profile).includes(p.key));
  const view: DashboardPerson = appViewingAs ?? homePerson(profile);
  const asPerson = appViewingAs;
  const shownName = PEOPLE.find((p) => p.key === view)?.name;
  // Julie's Today can open the full numbers underneath it.
  const [numbersOpen, setNumbersOpen] = useState(false);
  const setView = (v: DashboardPerson) => {
    setViewAs(v === homePerson(profile) ? null : v);
    setNumbersOpen(false);
    window.scrollTo({ top: 0 });
  };

  /* Every source is fetched once here and handed down, so the pulse tiles and
     the action list are guaranteed to be reading the same rows. */
  const { kpis: salesKpis, loading: salesLoading } = useDashboardSales(brand);
  const { pace, loading: monthlyLoading } = useMonthlySales(brand);
  const {
    customers: wsCustomers,
    kpis: custKpis,
    loading: custLoading,
  } = useDashboardCustomers(brand, "wholesale");
  const {
    customers: d2cCustomers,
    kpis: d2cKpis,
    loading: d2cLoading,
  } = useDashboardCustomers(brand, "d2c");
  const { kpis: invKpis, loading: invLoading } = useDashboardInventory(brand);
  const { overdue } = useDashboardTasks(asPerson ? shownName : profile?.first_name);

  const pulseLoading =
    salesLoading || monthlyLoading || custLoading || invLoading;

  const {
    data: overview,
    loading: overviewLoading,
    error: overviewError,
    decide,
    moderateReview,
    retryPost,
    decidePost,
    decideResolution,
    markCommissionPaid,
  } = useDashboardOverview(brand, asPerson);

  const greeting = getGreeting();
  const todayStr = formatToday();

  /* The full dashboard: Blake's view, and what "Numbers and plans" opens
     under Julie's Today. */
  const fullLayout = (
        <>
        {/* ═══ Two columns ═══
             Left: the numbers and the order queue. Right, from the top of the
             page: the two short "someone is waiting on you" lists, then the
             calendar. On narrow screens the right column follows the left. */}
        <motion.div
          variants={itemVariants}
          className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3"
        >
          <div className="space-y-4 xl:col-span-2">
            <PulseRow
              sales={salesKpis}
              pace={pace}
              custKpis={custKpis}
              invKpis={invKpis}
              loading={pulseLoading}
            />
            <RecentOrdersPanel
              orders={overview.orders}
              newCount={overview.ordersNewCount}
              loading={overviewLoading}
            />
            <FailedPostsPanel
              posts={overview.failedPosts}
              loading={overviewLoading}
              onRetry={retryPost}
            />
            <CustomerHealthSection
              wholesale={{ customers: wsCustomers, kpis: custKpis, loading: custLoading }}
              d2c={{ customers: d2cCustomers, kpis: d2cKpis, loading: d2cLoading }}
            />
          </div>

          <div className="space-y-4">
            {/* Deadlines that can't be missed: late, due soon, or under way. */}
            <KeyDatesCard />
            <SupportTicketsPanel
              tickets={overview.tickets}
              waiting={overview.ticketsWaiting}
              loading={overviewLoading}
            />
            {/* Next month's marketing plan: plan it, approve it, or track it. */}
            <MarketingPlanCard />
            <ApprovalsPanel
              posts={overview.pendingPosts}
              postsReady={overview.postApprovalsReady}
              canApprovePosts={overview.canApprovePosts}
              reviews={overview.reviews}
              reviewsPending={overview.reviewsPending}
              accounts={overview.approvals}
              loading={overviewLoading}
              resolutions={overview.resolutions}
              canDecideResolutions={overview.canDecideResolutions}
              onDecideResolution={decideResolution}
              onDecidePost={decidePost}
              onModerateReview={moderateReview}
              onDecideAccount={decide}
            />
            {/* Owner / admin only — the endpoint sends null to everyone else. */}
            {(overviewLoading || overview.accounting) && (
              <AccountingPanel
                accounting={overview.accounting}
                loading={overviewLoading}
                onCommissionPaid={markCommissionPaid}
              />
            )}
            <UpcomingCalendar
              events={overview.events}
              overdueTaskCount={overdue.length}
              loading={overviewLoading}
            />
          </div>
        </motion.div>

        {/* ═══ Zone E: Everything else, collapsed ═══
             Every category widget lives here, one click away. */}
        <motion.div variants={itemVariants} className="pt-2">
          <button
            onClick={() => setShowAll((v) => !v)}
            aria-expanded={showAll}
            className="flex w-full items-center gap-3 text-xs font-medium uppercase tracking-wider text-gray-400 transition-colors hover:text-gray-600"
          >
            <span className="h-px flex-1 bg-gray-200" />
            <span className="inline-flex items-center gap-1.5">
              <ChevronDown
                size={14}
                className={clsx(
                  "transition-transform duration-150",
                  showAll && "rotate-180"
                )}
              />
              {showAll ? "Hide detail" : "More detail"}
            </span>
            <span className="h-px flex-1 bg-gray-200" />
          </button>

          {showAll && (
            <div className="mt-6 space-y-6">
              <MonthlySalesCategory />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <WholesaleCategory />
                <D2CCategory />
              </div>

              <div className="space-y-4">
                <InventoryCategory />
                <AssetLibraryCategory />
                <WorkflowCategory />
              </div>
            </div>
          )}
        </motion.div>
        </>
  );

  return (
    <>
      <motion.div
        className="px-4 md:px-8 py-6 md:py-8 space-y-6 scroll-smooth"
        variants={containerVariants}
        initial="hidden"
        animate="show"
      >
        {/* ═══ Zone A: Header (title + date live in the top bar) ═══ */}
        <PageMeta
          title={`${greeting}${profile?.first_name ? `, ${profile.first_name}` : ""}`}
          description={todayStr}
        />

        {overviewError && (
          <motion.div variants={itemVariants}>
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              Orders, support tickets and approvals couldn&apos;t load: {overviewError}
            </div>
          </motion.div>
        )}
        {!overviewError && overview.errors.length > 0 && (
          <motion.div variants={itemVariants}>
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Some of this page couldn&apos;t load ({overview.errors.join(", ")}) — the rest is current.
            </div>
          </motion.div>
        )}

        {/* One tab per person */}
        {tabs.length > 1 && (
          <motion.div variants={itemVariants} className="flex flex-col items-center gap-2">
            <div
              role="tablist"
              aria-label="Whose dashboard"
              className="flex max-w-full overflow-x-auto rounded-xl bg-gray-100 p-1"
            >
              {tabs.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  role="tab"
                  aria-selected={view === p.key}
                  onClick={() => setView(p.key)}
                  className={clsx(
                    "min-h-10 shrink-0 rounded-lg px-4 text-sm font-medium transition sm:px-5",
                    view === p.key ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"
                  )}
                >
                  {p.name}
                  <span className="ml-1.5 hidden font-normal text-gray-400 sm:inline">{p.job}</span>
                </button>
              ))}
            </div>
            {asPerson ? (
              <p className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-center text-xs text-amber-900">
                <Eye size={13} className="shrink-0" />
                You&apos;re viewing the app as {shownName}: this page, the sidebar and the menus show what {shownName} can see. Anything you approve or change is still done as you.
              </p>
            ) : (
              <p className="text-center text-xs text-gray-500">{PEOPLE.find((p) => p.key === view)?.owns}</p>
            )}
          </motion.div>
        )}

        {view === "julie" ? (
          <motion.div variants={itemVariants} className="space-y-4">
            <TodayView
              overview={overview}
              loading={overviewLoading || salesLoading || invLoading}
              actions={{ decide, moderateReview, decidePost, decideResolution, markCommissionPaid }}
              sales={{
                wholesale: salesKpis.wholesale_ytd_2026,
                wholesalePrior: salesKpis.wholesale_ytd_2025,
                d2c: salesKpis.d2c_ytd_2026,
                d2cPrior: salesKpis.d2c_ytd_2025,
                through: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" }),
              }}
              runningLow={invKpis.at_risk}
              onShowEverything={() => setNumbersOpen((v) => !v)}
            />
            <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
              <TeamWorkload />
              <MyTasksCard name="Julie" />
            </div>
            {numbersOpen ? <div className="space-y-6 pt-4">{fullLayout}</div> : null}
          </motion.div>
        ) : view === "brooke" ? (
          <motion.div variants={itemVariants} className="space-y-4">
            <AskSageCard
              prompts={[
                "Draft an email for this week",
                "Create a discount code",
                "Rewrite a product description",
                "Plan next month's marketing",
              ]}
            />
            <CreativeView
              overview={overview}
              loading={overviewLoading}
              actions={{ decide, moderateReview, decidePost, decideResolution, retryPost }}
            />
          </motion.div>
        ) : view === "karen" ? (
          <motion.div variants={itemVariants} className="space-y-4">
            <AskSageCard
              prompts={[
                "Find a customer's order",
                "Is a product in stock?",
                "Which discount codes are live?",
                "Something isn't working",
              ]}
            />
            <CustomerCareView
              overview={overview}
              loading={overviewLoading}
              actions={{ decide, moderateReview, decidePost, decideResolution, retryPost }}
            />
          </motion.div>
        ) : (
          fullLayout
        )}

        {/* Report tiles this person pinned — only shows once something is pinned. */}
        {asPerson ? null : (
          <motion.div variants={itemVariants}>
            <PinnedTiles />
          </motion.div>
        )}
      </motion.div>

    </>
  );
}
