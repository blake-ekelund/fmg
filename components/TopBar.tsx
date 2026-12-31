"use client";

import { useState, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Search, Settings, LogOut, ChevronDown, Blocks } from "lucide-react";
import clsx from "clsx";
import Link from "next/link";
import { navItems } from "./navConfig";
import { useBrand } from "./BrandContext";
import type { BrandFilter } from "@/types/brand";
import CommandPalette from "./CommandPalette";
import NotificationBell from "./NotificationBell";
import HelpMenu from "./HelpMenu";
import QuickCreateMenu from "./QuickCreateMenu";
import SupportInboxButton from "./SupportInboxButton";
import { useUser } from "./UserContext";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { usePageMetaValue } from "./PageMeta";
import { FragranceTrim } from "./FragranceTheme";

const BRAND_OPTIONS: { value: BrandFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "NI", label: "NI" },
  { value: "Sassy", label: "Sassy" },
];

/** Derive the page title from the current pathname using navConfig — the
 *  fallback for pages that don't publish their own via <PageMeta>. */
export function useNavTitle(): string {
  const pathname = usePathname();

  for (const item of navItems) {
    const base = item.href.split("?")[0];
    if (pathname === base) return item.label;
  }

  if (pathname === "/customer-service") return "Customer Service";
  if (pathname.startsWith("/marketing/blog/")) return "Blog Post";
  if (pathname.startsWith("/products/")) return "Product Detail";
  if (pathname.startsWith("/sales-team/")) return "Rep Detail";
  if (pathname.startsWith("/customers/")) return "Customer Detail";

  const segment = pathname.split("/").filter(Boolean)[0];
  if (segment) return segment.charAt(0).toUpperCase() + segment.slice(1);
  return "FMG";
}

export default function TopBar() {
  const pathname = usePathname();
  const { brand, setBrand } = useBrand();
  const navTitle = useNavTitle();
  const meta = usePageMetaValue();
  const title = meta.title ?? navTitle;
  const [cmdOpen, setCmdOpen] = useState(false);

  /* ⌘K / Ctrl+K shortcut */
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <>
      <header className="sticky top-0 z-30 hidden md:flex items-center justify-between h-18 px-8 glass border-b border-brand-900/10">
        {pathname !== "/dashboard" && pathname !== "/chat" && pathname !== "/studio" && !pathname.startsWith("/projects") && <FragranceTrim />}
        {/* Left: page title + one-sentence description (from <PageMeta>) */}
        <div className="min-w-0 flex-1 pr-6">
          <h1 className="truncate text-[17px] font-semibold leading-tight text-ink tracking-tight">
            {title}
          </h1>
          {meta.description && (
            <p className="truncate text-[11px] leading-snug text-ink-muted" title={meta.description}>
              {meta.description}
            </p>
          )}
        </div>

        {/* Right: global actions */}
        <div className="flex shrink-0 items-center gap-3">
          {/* Search trigger */}
          <button
            onClick={() => setCmdOpen(true)}
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-[13.5px] text-ink-muted hover:text-ink hover:bg-white bg-white/70 border border-brand-900/10 shadow-card transition"
          >
            <Search size={16} />
            <span className="hidden lg:inline">Search…</span>
            <kbd className="hidden lg:inline-flex items-center rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-subtle ml-4">
              ⌘K
            </kbd>
          </button>

          {/* Quick create (+) */}
          <QuickCreateMenu />

          {/* Divider */}
          <div className="h-5 w-px bg-line" />

          {/* Brand toggle */}
          <div className="flex gap-0.5 rounded-xl bg-brand-900/[0.07] p-1">
            {BRAND_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setBrand(opt.value)}
                className={clsx(
                  "rounded-lg px-3 py-1 text-[13.5px] font-medium transition",
                  brand === opt.value
                    ? "bg-surface text-brand-700 shadow-card"
                    : "text-ink-muted hover:text-ink"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Divider */}
          <div className="h-5 w-px bg-line" />

          {/* Help: report a bug, what's new, Sage, user guide */}
          <HelpMenu />

          {/* Customer Service inbox (storefront chats waiting on a person) */}
          <SupportInboxButton />

          {/* Notifications */}
          <NotificationBell />

          {/* User menu */}
          <UserMenu />
        </div>
      </header>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </>
  );
}

function UserMenu() {
  const { profile } = useUser();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const isAdmin = profile?.access === "owner" || profile?.access === "admin";

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function logout() {
    setOpen(false);
    await supabaseBrowser().auth.signOut();
    router.replace("/auth/sign-in");
  }

  const initials = ((profile?.first_name || profile?.email || "?").trim()[0] ?? "?").toUpperCase();
  const avatar = profile?.avatar_url ?? null;

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 hover:bg-surface-muted transition"
        aria-label="Open user menu"
      >
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatar}
            style={{borderRadius:"50%",aspectRatio:"1/1",flexShrink:0}}
            alt=""
            className="h-8 w-8 rounded-full object-cover ring-1 ring-brand-900/10"
          />
        ) : (
          <div className="h-8 w-8 rounded-full bg-brand-700 text-white text-[13px] font-semibold flex items-center justify-center ring-1 ring-brand-900/10">
            {initials}
          </div>
        )}
        <ChevronDown size={12} className="text-ink-subtle" />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-60 rounded-xl border border-line bg-surface shadow-overlay z-40 overflow-hidden">
          {profile && (
            <div className="flex items-center gap-2.5 px-3 py-3 border-b border-line bg-surface-muted">
              {avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatar} alt="" style={{borderRadius:"50%",aspectRatio:"1/1"}} className="h-8 w-8 rounded-full object-cover shrink-0" />
              ) : (
                <div className="h-8 w-8 rounded-full bg-brand-700 text-white text-[12px] font-semibold flex items-center justify-center shrink-0">
                  {initials}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink truncate">
                  {profile.first_name || profile.email}
                </div>
                <div className="text-[11px] text-ink-muted truncate">
                  {profile.email}
                </div>
              </div>
            </div>
          )}
          <div className="p-1">
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-secondary hover:bg-surface-muted hover:text-ink transition"
            >
              <Settings size={14} className="text-ink-subtle" />
              Settings
            </Link>
            {isAdmin && (
              <Link
                href="/integrations"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-secondary hover:bg-surface-muted hover:text-ink transition"
              >
                <Blocks size={14} className="text-ink-subtle" />
                Integrations
              </Link>
            )}
          </div>
          <button
            onClick={logout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-ink-secondary hover:bg-surface-muted hover:text-ink transition border-t border-line"
          >
            <LogOut size={14} className="text-ink-subtle" />
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
