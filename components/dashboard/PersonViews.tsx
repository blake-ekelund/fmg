"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Compass, ListChecks, Users } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { PEOPLE } from "@/lib/dashboardPeople";
import type { DashboardOverview, OverviewEvent } from "@/lib/dashboardOverview";
import { useDashboardTasks } from "./hooks/useDashboardTasks";
import type { useDashboardOverview } from "./hooks/useDashboardOverview";
import { AllClear, FailedPostsPanel, Panel, RecentOrdersPanel, SupportTicketsPanel } from "./ActionPanels";
import ApprovalsPanel from "./ApprovalsPanel";
import UpcomingCalendar from "./UpcomingCalendar";
import KeyDatesCard from "./KeyDatesCard";
import MarketingPlanCard from "./MarketingPlanCard";
import AssetLibraryCategory from "./categories/AssetLibraryCategory";

/**
 * The per-person dashboard tabs that aren't Julie's Today view or Blake's full
 * layout: Brooke's creative desk and Karen's customer-care desk, plus the two
 * cards they share with Julie's tab (a person's own tasks, the team's load).
 */

type Actions = Pick<
  ReturnType<typeof useDashboardOverview>,
  "decide" | "moderateReview" | "decidePost" | "decideResolution" | "retryPost"
>;

function dueText(d: string | null): string {
  if (!d) return "";
  const today = new Date().toLocaleDateString("en-CA");
  if (d === today) return "Today";
  const date = new Date(`${d}T12:00:00`);
  const label = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return d < today ? `${label} · late` : label;
}

/** One person's open tasks: late, today, then the rest of this week. */
export function MyTasksCard({ name }: { name: string }) {
  const { pushed, overdue, dueToday, dueThisWeek, loading } = useDashboardTasks(name);
  const rows = [...overdue, ...dueToday, ...pushed, ...dueThisWeek];
  return (
    <Panel
      icon={ListChecks}
      title={`${name}'s tasks this week`}
      count={rows.length ? `${overdue.length ? `${overdue.length} late · ` : ""}${rows.length} open` : undefined}
      countTone={overdue.length ? "amber" : "gray"}
      href="/task-list"
      linkLabel="Task list"
      loading={loading}
    >
      {rows.length === 0 ? (
        <AllClear>Nothing due this week.</AllClear>
      ) : (
        <ul className="divide-y divide-gray-50">
          {rows.slice(0, 8).map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate text-gray-900">{t.name}</span>
              {t.pushed_by ? <span className="shrink-0 text-xs text-gray-400">from {t.pushed_by}</span> : null}
              <span
                className={clsx(
                  "shrink-0 text-xs",
                  t.due_date && t.due_date < new Date().toLocaleDateString("en-CA") ? "font-medium text-amber-700" : "text-gray-500",
                )}
              >
                {dueText(t.due_date)}
              </span>
            </li>
          ))}
          {rows.length > 8 ? (
            <li className="px-4 py-2 text-xs text-gray-500">and {rows.length - 8} more on the task list</li>
          ) : null}
        </ul>
      )}
    </Panel>
  );
}

type Load = { name: string; open: number; late: number; week: number };

/** Who is carrying what, so Julie can see where to delegate. */
export function TeamWorkload() {
  const [load, setLoad] = useState<Load[] | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const { data } = await supabase.from("tasks").select("owner, due_date").neq("status", "done").limit(2000);
      const today = new Date().toLocaleDateString("en-CA");
      const week = new Date(Date.now() + 7 * 86_400_000).toLocaleDateString("en-CA");
      const by = new Map<string, Load>(PEOPLE.map((p) => [p.name.toLowerCase(), { name: p.name, open: 0, late: 0, week: 0 }]));
      for (const t of (data ?? []) as { owner: string | null; due_date: string | null }[]) {
        const key = (t.owner ?? "").trim().split(/\s+/)[0]?.toLowerCase();
        if (!key) continue;
        const row = by.get(key) ?? { name: t.owner!.trim().split(/\s+/)[0], open: 0, late: 0, week: 0 };
        row.open++;
        if (t.due_date && t.due_date < today) row.late++;
        else if (t.due_date && t.due_date <= week) row.week++;
        by.set(key, row);
      }
      if (live) setLoad([...by.values()].filter((r) => r.open || PEOPLE.some((p) => p.name === r.name)));
    })();
    return () => {
      live = false;
    };
  }, []);

  const max = Math.max(1, ...(load ?? []).map((r) => r.open));
  return (
    <Panel icon={Users} title="Who's carrying what" href="/task-list" linkLabel="Task list" loading={!load}>
      <ul className="divide-y divide-gray-50">
        {(load ?? []).map((r) => (
          <li key={r.name} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3 px-4 py-2.5 text-sm">
            <span className="font-medium text-gray-900">{r.name}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-gray-100">
              <span className="block h-full rounded-full bg-gray-400" style={{ width: `${(r.open / max) * 100}%` }} />
            </span>
            <span className="text-xs text-gray-500">
              {r.open} open
              {r.late ? <span className="font-medium text-amber-700"> · {r.late} late</span> : null}
              {r.week ? ` · ${r.week} due this week` : ""}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const CREATIVE_KINDS = new Set<OverviewEvent["kind"]>(["social", "blog", "email", "promo", "content", "key"]);

/** Brooke: what's going out, what's waiting on approval, what broke, the plan. */
export function CreativeView({
  overview,
  loading,
  actions,
}: {
  overview: DashboardOverview;
  loading: boolean;
  actions: Actions;
}) {
  const events = overview.events.filter((e) => CREATIVE_KINDS.has(e.kind));
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <MyTasksCard name="Brooke" />
        <FailedPostsPanel posts={overview.failedPosts} loading={loading} onRetry={actions.retryPost} />
        <UpcomingCalendar events={events} overdueTaskCount={0} loading={loading} />
        <AssetLibraryCategory />
      </div>
      <div className="space-y-4">
        <MarketingPlanCard />
        <ApprovalsPanel
          posts={overview.pendingPosts}
          postsReady={overview.postApprovalsReady}
          canApprovePosts={overview.canApprovePosts}
          reviews={[]}
          reviewsPending={0}
          accounts={[]}
          loading={loading}
          resolutions={[]}
          canDecideResolutions={false}
          onDecideResolution={actions.decideResolution}
          onDecidePost={actions.decidePost}
          onModerateReview={actions.moderateReview}
          onDecideAccount={actions.decide}
        />
        <KeyDatesCard />
        <Shortcuts
          links={[
            ["/marketing/assets", "Image Library"],
            ["/marketing/photography", "Photography"],
            ["/templates", "Email templates"],
            ["/marketing/social", "Social posts"],
            ["/marketing/blog", "Blog"],
            ["/storefronts/website", "Website editor"],
          ]}
        />
      </div>
    </div>
  );
}

/** Karen: customers waiting, orders to enter, accounts and reviews to decide. */
export function CustomerCareView({
  overview,
  loading,
  actions,
}: {
  overview: DashboardOverview;
  loading: boolean;
  actions: Actions;
}) {
  const events = overview.events.filter((e) => e.kind === "task" || e.kind === "key");
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <SupportTicketsPanel tickets={overview.tickets} waiting={overview.ticketsWaiting} loading={loading} />
        <RecentOrdersPanel orders={overview.orders} newCount={overview.ordersNewCount} loading={loading} />
        <MyTasksCard name="Karen" />
      </div>
      <div className="space-y-4">
        <ApprovalsPanel
          posts={[]}
          postsReady
          canApprovePosts={false}
          reviews={overview.reviews}
          reviewsPending={overview.reviewsPending}
          accounts={overview.approvals}
          loading={loading}
          resolutions={overview.resolutions}
          canDecideResolutions={overview.canDecideResolutions}
          onDecideResolution={actions.decideResolution}
          onDecidePost={actions.decidePost}
          onModerateReview={actions.moderateReview}
          onDecideAccount={actions.decide}
        />
        <UpcomingCalendar events={events} overdueTaskCount={0} loading={loading} />
        <Shortcuts
          links={[
            ["/customer-service", "Customer Service inbox"],
            ["/storefronts/purchases", "Storefront orders"],
            ["/storefronts/accounts", "Accounts"],
            ["/storefronts/reviews", "Reviews"],
          ]}
        />
      </div>
    </div>
  );
}

function Shortcuts({ links }: { links: [string, string][] }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
        <Compass size={16} className="text-gray-400" /> Go to
      </h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {links.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
          >
            {label}
          </Link>
        ))}
      </div>
    </section>
  );
}
