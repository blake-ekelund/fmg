"use client";

import { PageSkeleton } from "@/components/Skeletons";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  ImageIcon,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  Package,
  Sparkles,
  TrendingUp,
  Users,
  X,
  type PortalIcon,
} from "@/components/portal/icons";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useUser } from "@/components/UserContext";
import { getDefaultRoute } from "@/components/navConfig";
import Logo, { LogoMark } from "@/components/ui/Logo";
import AssistantWidget from "@/components/portal/AssistantWidget";
import FragranceTheme from "@/components/FragranceTheme";

// The sidebar's rows, in the same shape as the staff app's sidebar
// (components/Sidebar.tsx): an icon and a label, the current page filled in.
const TABS: { href: string; label: string; icon: PortalIcon }[] = [
  { href: "/portal", label: "Dashboard", icon: TrendingUp },
  { href: "/portal/customers", label: "Customers", icon: Users },
  { href: "/portal/orders", label: "Orders", icon: Package },
  { href: "/portal/inventory", label: "Availability", icon: Boxes },
  { href: "/portal/sales-hub", label: "Sales Hub", icon: Megaphone },
  { href: "/portal/assets", label: "Assets", icon: ImageIcon },
  { href: "/portal/contact", label: "Contact", icon: Mail },
];

// Same row styles as the staff sidebar.
const ROW =
  "flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-[14.5px] leading-tight transition-colors";
const ROW_ACTIVE = "bg-brand-700 font-medium text-white shadow-[0_6px_16px_-8px_rgb(16_41_58/0.6)]";
const ROW_IDLE = "text-ink-secondary hover:bg-brand-900/[0.06] hover:text-ink";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  const { profile, loading } = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);

  /* Admin preview: Team → Rep Portal Preview embeds this shell as
     /portal?previewAgency=<code>. Owners and admins are let through so they can
     see exactly what a rep sees; the data itself is still gated server-side by
     resolvePortalAgency. Everyone else internal is still bounced. */
  /* Read straight off the URL rather than useSearchParams(), which would force
     this client layout to sit inside a Suspense boundary at build time. The
     lazy initializer runs on the first client render, before the guard effect
     below, so a previewing admin is never bounced. */
  const [previewAgency] = useState<string | null>(() =>
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("previewAgency"),
  );
  const isPreviewer =
    !!previewAgency && (profile?.access === "owner" || profile?.access === "admin");

  // Guard: only provisioned reps belong here. Internal users get sent to their
  // own landing page; signed-out users fall through to AuthGate → sign-in.
  useEffect(() => {
    if (loading || !profile || isPreviewer) return;
    if (profile.access !== "rep") {
      router.replace(getDefaultRoute(profile.access));
    }
  }, [loading, profile, router, isPreviewer]);

  /* Close the mobile menu whenever the route changes — including back/forward,
     which an onClick on the links alone would miss. Adjusted during render
     rather than in an effect, so the new page never paints with the menu still
     covering it. */
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setMenuOpen(false);
  }

  useEffect(() => {
    if (!menuOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [menuOpen]);

  if (loading || !profile || (profile.access !== "rep" && !isPreviewer)) {
    return (
      <div className="portal-ni min-h-screen">
        <div className="app-backdrop" aria-hidden="true" />
        <PageSkeleton padded />
      </div>
    );
  }

  async function signOut() {
    await supabaseBrowser().auth.signOut();
    router.replace("/auth/sign-in");
  }

  /** Carry the preview agency across tabs, or the next click 401s. */
  function tabHref(href: string) {
    return previewAgency
      ? `${href}?previewAgency=${encodeURIComponent(previewAgency)}`
      : href;
  }

  function isActive(href: string) {
    return href === "/portal" ? pathname === "/portal" : pathname.startsWith(href);
  }

  return (
    <div className="portal-ni flex min-h-screen flex-col">
      {/* The same fragrance-washed backdrop and frosted glass as the staff
          dashboard (see the .portal-ni rules in app/globals.css). */}
      <div className="app-backdrop" aria-hidden="true" />
      <FragranceTheme />
      {/* Desktop: a frosted sidebar down the left, like the staff app's. */}
      <aside className="glass hidden select-none flex-col border-r border-brand-900/10 md:fixed md:inset-y-0 md:left-0 md:z-40 md:flex md:w-60">
        <Link href={tabHref("/portal")} className="flex h-18 shrink-0 items-center pl-4 pr-2.5">
          <Logo size={30} className="min-w-0" />
        </Link>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2">
          <div className="px-3 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-subtle">
            Rep Portal
          </div>
          {TABS.map((t) => {
            const active = isActive(t.href);
            return (
              <Link
                key={t.href}
                href={tabHref(t.href)}
                aria-current={active ? "page" : undefined}
                className={`${ROW} ${active ? ROW_ACTIVE : ROW_IDLE}`}
              >
                <t.icon size={18} className="shrink-0" strokeWidth={active ? 2.1 : 1.75} />
                <span className="truncate">{t.label}</span>
              </Link>
            );
          })}
        </nav>
        {/* Who is signed in, and the way out. Sign out is inert in preview: it
            would log the admin out of the internal app. */}
        <div className="shrink-0 border-t border-brand-900/[0.08] p-2.5">
          <div className="flex items-center gap-3 px-3 py-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-700 text-sm font-semibold text-white">
              {(profile.first_name || "?").trim().charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-medium text-ink">{profile.first_name || "Signed in"}</div>
              <div className="truncate text-xs text-ink-muted">{isPreviewer ? "Previewing as a rep" : "Sales rep"}</div>
            </div>
          </div>
          <button
            onClick={isPreviewer ? undefined : signOut}
            disabled={isPreviewer}
            title={isPreviewer ? "Disabled while previewing" : undefined}
            className={`${ROW} ${ROW_IDLE} w-full disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <LogOut size={18} className="shrink-0" strokeWidth={1.75} />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      {/* Phones: one bar with the brand and a menu button. */}
      <header className="glass sticky top-0 z-20 border-b border-white/70 md:hidden">
        <div className="flex h-16 items-center gap-4 px-4">
          <Link href={tabHref("/portal")} className="flex shrink-0 items-center gap-3">
            <LogoMark size={36} className="rounded-[10px]" />
            <div className="text-sm font-semibold leading-tight text-ink">Rep Portal</div>
          </Link>
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            className="ml-auto rounded-lg border border-line p-2 text-ink-secondary transition hover:bg-surface-muted hover:text-ink"
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </header>

      {/* Mobile menu */}
      {menuOpen && (
        <div className="fixed inset-0 top-16 z-30 overflow-y-auto bg-surface md:hidden">
          <nav className="px-4 py-3">
            {TABS.map((t) => (
              <Link
                key={t.href}
                href={tabHref(t.href)}
                className={`flex items-center gap-3 rounded-lg px-3 py-3 text-[15px] font-medium transition ${
                  isActive(t.href)
                    ? "bg-surface-muted text-brand-700"
                    : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                }`}
              >
                <t.icon size={18} className="shrink-0" />
                {t.label}
              </Link>
            ))}

            {/* Assistant — same reach on mobile as the floating launcher gives
                on desktop. Opening it closes the menu underneath. */}
            <button
              onClick={() => {
                setMenuOpen(false);
                setAssistantOpen(true);
              }}
              className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-3 py-3 text-[15px] font-medium text-brand-700 transition hover:bg-surface-muted"
            >
              <Sparkles size={17} />
              Ask the assistant
            </button>

            <div className="mt-3 border-t border-line pt-3">
              <div className="px-3 pb-2 text-xs text-ink-muted">
                Signed in as {profile.first_name || "there"}
              </div>
              <button
                onClick={isPreviewer ? undefined : signOut}
                disabled={isPreviewer}
                title={isPreviewer ? "Disabled while previewing" : undefined}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-3 text-[15px] font-medium text-ink-secondary transition hover:bg-surface-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
              >
                <LogOut size={17} />
                Sign out
              </button>
            </div>
          </nav>
        </div>
      )}

      <main className="w-full flex-1 px-4 py-6 md:pl-[calc(15rem+2rem)] md:pr-8 md:py-8">
        <div className="mx-auto w-full max-w-6xl">{children}</div>
      </main>

      {/* Floating assistant — available on every portal page, scoped server-side
          to this rep's agency. Controlled here so the mobile menu can open it
          too, and so the launcher hides while that menu is up. */}
      <AssistantWidget
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        showLauncher={!menuOpen}
      />

      <PortalFooter tabHref={tabHref} />
    </div>
  );
}

function PortalFooter({ tabHref }: { tabHref: (href: string) => string }) {
  return (
      <footer className="border-t border-white/60 md:ml-60">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-1 px-4 py-6 text-center md:flex-row md:justify-between md:gap-3 md:px-8 md:text-left">
          <p className="text-xs text-ink-muted">
            <span className="portal-ni-tagline">Beautifully indulgent. Authentically natural.</span>
            <span className="mx-2 hidden md:inline">·</span>
            <span className="block md:inline">© {new Date().getFullYear()} Fragrance Marketing Group</span>
          </p>
          <p className="text-xs text-ink-subtle">
            Rep Portal · Questions?{" "}
            <Link
              href={tabHref("/portal/contact")}
              className="underline underline-offset-2 hover:text-ink-secondary"
            >
              Contact us
            </Link>
          </p>
        </div>
      </footer>
  );
}
