"use client";

import { useState, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

import Sidebar from "@/components/Sidebar";
import MobileNav from "@/components/MobileNav";
import TopBar from "@/components/TopBar";
import Toaster from "@/components/ui/Toaster";
import HelpAssistant from "@/components/HelpAssistant";
import { PageMetaProvider } from "@/components/PageMeta";
import { useUser } from "@/components/UserContext";
import { getAllowedPaths, getDefaultRoute, isKnownPath } from "@/components/navConfig";
import AppShellSkeleton from "@/components/AppShellSkeleton";
import { PEOPLE, type DashboardPerson } from "@/lib/dashboardPeople";
import { setViewAs } from "@/lib/viewAs";

/** Shown on every page while Blake views the app as someone else. */
function ViewAsBar({ who }: { who: DashboardPerson }) {
  const router = useRouter();
  const p = PEOPLE.find((x) => x.key === who)!;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
      <span>
        Viewing as <strong>{p.name}</strong> ({p.job}). The sidebar, menus and pages show what {p.name} can see.
      </span>
      <button
        type="button"
        onClick={() => {
          setViewAs(null);
          router.push("/dashboard");
        }}
        className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100"
      >
        Back to my view
      </button>
    </div>
  );
}
import { supabaseBrowser } from "@/lib/supabase/browser";

const COLLAPSED_WIDTH = 64;
const DEFAULT_WIDTH = 224; // ~w-56

export default function LayoutShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const isAuthRoute = pathname.startsWith("/auth");
  // Customer-facing public routes — no sidebar / dashboard chrome.
  const isPublicRoute = pathname.startsWith("/quarterly-check-in");
  // External sales-rep portal — its own isolated shell, never the admin chrome.
  const isPortalRoute = pathname.startsWith("/portal");
  const { profile, storeAccount, loading, viewingAs } = useUser();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_WIDTH);

  /* ---- Route guard: redirect restricted roles to their allowed pages ---- */
  useEffect(() => {
    if (isAuthRoute || isPublicRoute || loading || !profile) return;

    const allowed = getAllowedPaths(profile.access);
    // Check if current path starts with any allowed path
    const isAllowed = allowed.some(
      (p) => pathname === p || pathname.startsWith(p + "/")
    );

    // A page that doesn't exist shows the 404; only a real page this role
    // can't open sends them home. Reps are kept inside /portal regardless.
    if (!isAllowed && (isKnownPath(pathname) || profile.access === "rep")) {
      router.replace(getDefaultRoute(profile.access));
    }
  }, [pathname, profile, loading, isAuthRoute, router]);

  if (isAuthRoute || isPublicRoute || isPortalRoute) {
    return <>{children}</>;
  }

  /* Block render until profile is loaded — prevents nav flash. The skeleton
     has the app's shape, so the wait reads as the page arriving. */
  if (loading) return <AppShellSkeleton />;

  /* Signed in but no profile row (deleted user's stale session, or a profile
     that was removed) — an infinite spinner here once locked Blake out of the
     whole app. Give the dead session an exit instead. */
  if (!profile) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-surface-muted">
        <div className="max-w-sm space-y-4 rounded-2xl border border-gray-200 bg-white p-6 text-center">
          <div className="text-sm font-semibold text-gray-900">
            {storeAccount ? "This isn't an FMG team account" : "Your session can't be loaded"}
          </div>
          <p className="text-sm text-gray-500">
            {storeAccount
              ? "This email is set up for shopping on our stores, not for this workspace. If you're on the team, ask an owner to add you, then sign in with that account."
              : "This sign-in no longer matches an active account (it may have been deleted). Sign out and sign back in with your current account."}
          </p>
          <button
            type="button"
            onClick={async () => {
              await supabaseBrowser().auth.signOut();
              router.replace("/auth/sign-in");
            }}
            className="inline-flex items-center justify-center rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  const marginLeft = sidebarCollapsed ? COLLAPSED_WIDTH : sidebarWidth;

  return (
    <PageMetaProvider>
    <div className="min-h-screen bg-surface-muted">
      {/* Desktop sidebar */}
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed((v) => !v)}
        width={sidebarWidth}
        onWidthChange={setSidebarWidth}
      />

      {/* Main content.

          The sidebar offset must be md-only: the rail itself is `hidden
          md:flex`, so applying the margin unconditionally (as an inline style
          did) shoved every page ~224px off-screen on phones, leaving a sliver
          of usable width. The width rides in on a custom property so the
          md-only utility can consume it. */}
      <div
        className="flex min-h-screen flex-col pt-16 md:pt-0 md:ml-[var(--sidebar-w)]"
        style={
          {
            "--sidebar-w": `${marginLeft}px`,
            transition: "margin-left 200ms ease",
          } as React.CSSProperties
        }
      >
        <MobileNav />
        {viewingAs ? <ViewAsBar who={viewingAs} /> : null}
        <TopBar />

        {/* pb-20 keeps the floating "Ask Sage" launcher (fixed bottom-right) off
            every page's last row — pagination, totals, Save bars. Pages that
            fill the viewport exactly mark their root .app-full-height and
            opt out. */}
        <main className="flex-1 pb-20 has-[.app-full-height]:pb-0">{children}</main>
      </div>
      <HelpAssistant />
      <Toaster />
    </div>
    </PageMetaProvider>
  );
}
