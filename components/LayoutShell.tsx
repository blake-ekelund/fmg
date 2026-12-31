"use client";

import { useState, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

import Sidebar from "@/components/Sidebar";
import MobileNav from "@/components/MobileNav";
import TopBar from "@/components/TopBar";
import Toaster from "@/components/ui/Toaster";
import HelpAssistant from "@/components/HelpAssistant";
import FragranceTheme from "@/components/FragranceTheme";
import PageMain from "@/components/PageMain";
import { WorkspaceNav } from "@/components/WorkspaceNav";
import { TeamChatProvider } from "@/components/chat/TeamChatProvider";
import { PageMetaProvider } from "@/components/PageMeta";
import { useUser } from "@/components/UserContext";
import { securityCall, securityStep, type PasswordStanding } from "@/components/auth/SecurityForms";
import { canOpenPath, getDefaultRoute, isKnownPath, isAmazonPaymentPath } from "@/components/navConfig";
import AppShellSkeleton from "@/components/AppShellSkeleton";
import UploadDetailsHost from "@/components/image-library/UploadDetailsHost";

import { supabaseBrowser } from "@/lib/supabase/browser";

const COLLAPSED_WIDTH = 68;
const DEFAULT_WIDTH = 256; // w-64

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
  const { profile, realProfile, storeAccount, loading, viewingAs } = useUser();

  /* ---- Sign-in security: the second step, and (when enforced) the password rules ----
     null = still checking. Anyone with something left to do goes to /auth/secure,
     which sends them back when it's done. Internal API routes refuse an
     unfinished session themselves when enforcement is on (lib/email/server-auth.ts). */
  const staffId = realProfile && realProfile.access !== "rep" ? realProfile.id : null;
  const [secured, setSecured] = useState<{ id: string; payments: boolean } | null>(null);
  useEffect(() => {
    if (!staffId) {
      // Signed out: the next sign-in is checked afresh, even for the same person.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (secured && !loading) setSecured(null);
      return;
    }
    if (isAuthRoute || isPublicRoute || isPortalRoute) {
      if (secured) setSecured(null);
      return;
    }
    if (secured?.id === staffId) return;
    let live = true;
    void (async () => {
      const standing = await securityCall<PasswordStanding & { amazonPayments?: boolean }>("GET").catch(() => null);
      if (!live) return;
      if (!standing || securityStep(standing) !== "done") router.replace("/auth/secure");
      else setSecured({ id: staffId, payments: standing.amazonPayments === true });
    })();
    return () => {
      live = false;
    };
  }, [staffId, secured, loading, isAuthRoute, isPublicRoute, isPortalRoute, router]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_WIDTH);

  // Never grant access via the dashboard preview. The API independently checks the real account.
  const payments = secured?.id === staffId && secured.payments &&
    (!viewingAs || viewingAs === "blake" || viewingAs === "julie");
  const checking = !!staffId && secured?.id !== staffId;

  /* ---- Route guard: redirect restricted roles to their allowed pages ---- */
  useEffect(() => {
    if (isAuthRoute || isPublicRoute || loading || checking || !profile) return;

    const isAllowed = canOpenPath(profile.access, pathname, payments);

    // A page that doesn't exist shows the 404; only a real page this role
    // can't open sends them home. Reps are kept inside /portal regardless.
    if (!isAllowed && (isKnownPath(pathname) || profile.access === "rep")) {
      router.replace(getDefaultRoute(profile.access));
    }
  }, [pathname, profile, loading, checking, payments, isAuthRoute, isPublicRoute, router]);

  if (isAuthRoute || isPublicRoute || isPortalRoute) {
    return <>{children}</>;
  }

  /* Block render until profile is loaded — prevents nav flash. The skeleton
     has the app's shape, so the wait reads as the page arriving. */
  if (loading || checking || (profile && isAmazonPaymentPath(pathname) && !payments)) return <AppShellSkeleton />;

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
    <TeamChatProvider actor={!viewingAs && canOpenPath(profile.access, "/chat") ? profile.id : null}>
    <div className="min-h-screen">
      {/* Soft tinted backdrop the glass chrome and cards sit on */}
      <div className="app-backdrop" aria-hidden="true" />
      <FragranceTheme />
      {/* Asks for a photo's name, folder and sharing before any upload (lib/images/uploadPrompt.ts) */}
      <UploadDetailsHost />
      {/* Desktop sidebar */}
      <Sidebar
        payments={payments}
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
            "--sidebar-w": `calc(${marginLeft}px * var(--ui-scale, 1))`,
            transition: "margin-left 200ms ease",
          } as React.CSSProperties
        }
      >
        <MobileNav payments={payments} />
        <TopBar />

        {/* The footer below keeps the floating "Ask Sage" launcher (fixed bottom-right) off
            every page's last row — pagination, totals, Save bars. Pages that
            fill the viewport exactly mark their root .app-full-height and
            opt out. */}
        <WorkspaceNav role={profile.access} payments={payments}>
          <PageMain>{children}</PageMain>
        </WorkspaceNav>
        {/* What we stand for, and whose portal this is. Hidden under pages that
            fill the window exactly (.app-full-height), which have no bottom. */}
        <footer className="app-footer">
          <p className="app-footer-tagline">Authentically natural. Beautifully indulgent.</p>
          <p className="app-footer-legal">© {new Date().getFullYear()} Fragrance Marketing Group</p>
        </footer>
      </div>
      <HelpAssistant />
      <Toaster />
    </div>
    </TeamChatProvider>
    </PageMetaProvider>
  );
}
