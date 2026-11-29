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
import { useDashboardRepSales } from "./hooks/useDashboardRepSales";
import { useDashboardAlerts } from "./hooks/useDashboardAlerts";
import PulseRow from "./PulseRow";
import TodaysMoves from "./TodaysMoves";
import { useDashboardOverview } from "./hooks/useDashboardOverview";
import {
  RecentOrdersPanel,
  SupportTicketsPanel,
  WholesaleApprovalsPanel,
} from "./ActionPanels";
import UpcomingCalendar from "./UpcomingCalendar";
import PageMeta from "@/components/PageMeta";
import { ChevronDown } from "lucide-react";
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

function fmt(n: number): string {
  return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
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
   Zone A: Header (greeting + summary sentence)
   Zone B: Sales KPIs (pulse tiles)
   Zone C: Work queues — recent orders, open support tickets, wholesale
           accounts to approve — beside the upcoming-items calendar
           (the "Do today" ranked moves sit between B and C)
   Zone D: The category widget wall, collapsed
   (Bottom-right belongs to Sage; the old "+" quick-create button is gone.)
   ═══════════════════════════════════════════════════ */
export default function DashboardPage() {
  const { profile } = useUser();
  const { brand } = useBrand();

  const [showAll, setShowAll] = useState(false);

  /* Every source is fetched once here and handed down, so the pulse tiles and
     the action list are guaranteed to be reading the same rows. */
  const { kpis: salesKpis, loading: salesLoading } = useDashboardSales(brand);
  const { pace, loading: monthlyLoading } = useMonthlySales(brand);
  const { kpis: custKpis, loading: custLoading } =
    useDashboardCustomers(brand, "wholesale");
  const { items, kpis: invKpis, loading: invLoading } =
    useDashboardInventory(brand);
  const { rows: repRows, loading: repLoading } = useDashboardRepSales(brand);
  const { overdue } = useDashboardTasks(profile?.first_name);

  const pulseLoading =
    salesLoading || monthlyLoading || custLoading || invLoading;

  const { alerts, reviews, totalAtStake, loading: alertsLoading } =
    useDashboardAlerts({
      brand,
      items,
      repRows,
      loading: invLoading || repLoading,
    });

  const {
    data: overview,
    loading: overviewLoading,
    error: overviewError,
    decide,
  } = useDashboardOverview(brand);

  const greeting = getGreeting();
  const todayStr = formatToday();

  /* One-line read of the business, so the page says something before any
     widget renders. */
  const summaryParts: string[] = [];
  if (!salesLoading && salesKpis.total_variance !== 0) {
    const dir = salesKpis.total_variance > 0 ? "up" : "down";
    summaryParts.push(
      `Sales ${dir} ${fmt(Math.abs(salesKpis.total_variance))} YTD`
    );
  }
  if (!monthlyLoading && pace.paceRevenue > 0) {
    summaryParts.push(`${pace.monthLabel} pacing to ${fmt(pace.paceRevenue)}`);
  }
  if (!overviewLoading && !overviewError) {
    const waiting: string[] = [];
    if (overview.ordersNewCount > 0) {
      waiting.push(
        `${overview.ordersNewCount} order${overview.ordersNewCount > 1 ? "s" : ""} to enter in Fishbowl`
      );
    }
    if (overview.ticketsWaiting > 0) {
      waiting.push(
        `${overview.ticketsWaiting} customer${overview.ticketsWaiting > 1 ? "s" : ""} waiting on support`
      );
    }
    if (overview.approvals.length > 0) {
      waiting.push(
        `${overview.approvals.length} wholesale account${overview.approvals.length > 1 ? "s" : ""} to approve`
      );
    }
    if (waiting.length > 0) summaryParts.push(waiting.join(", "));
  }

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
        {summaryParts.length > 0 && (
          <motion.div variants={itemVariants}>
            <p className="text-sm text-gray-500">{summaryParts.join(". ")}.</p>
          </motion.div>
        )}

        {/* ═══ Zone B: Pulse — four vital signs ═══ */}
        <motion.div variants={itemVariants}>
          <PulseRow
            sales={salesKpis}
            pace={pace}
            custKpis={custKpis}
            invKpis={invKpis}
            loading={pulseLoading}
          />
        </motion.div>

        {/* ═══ Do today — at most five ranked moves + standing reviews ═══ */}
        <motion.div variants={itemVariants}>
          <TodaysMoves
            alerts={alerts}
            reviews={reviews}
            totalAtStake={totalAtStake}
            overdueTaskCount={overdue.length}
            loading={alertsLoading}
          />
        </motion.div>

        {/* ═══ Zone C: Work queues + calendar ═══ */}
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
        <motion.div
          variants={itemVariants}
          className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3"
        >
          <div className="space-y-4 xl:col-span-2">
            <RecentOrdersPanel
              orders={overview.orders}
              newCount={overview.ordersNewCount}
              loading={overviewLoading}
            />
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
              <SupportTicketsPanel
                tickets={overview.tickets}
                waiting={overview.ticketsWaiting}
                loading={overviewLoading}
              />
              <WholesaleApprovalsPanel
                approvals={overview.approvals}
                loading={overviewLoading}
                onDecide={decide}
              />
            </div>
          </div>
          <UpcomingCalendar
            events={overview.events}
            overdueTaskCount={overdue.length}
            loading={overviewLoading}
          />
        </motion.div>

        {/* ═══ Zone D: Everything else, collapsed ═══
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
      </motion.div>

    </>
  );
}
