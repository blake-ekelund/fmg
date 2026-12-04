"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Settings,
  ChevronRight,
} from "lucide-react";
import clsx from "clsx";
import { useRef, useCallback, useEffect, useState } from "react";
import { getNavForRole, isNavItemActive, type NavSection } from "./navConfig";
import Logo from "./ui/Logo";
import { useUser } from "./UserContext";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { PEOPLE, canSwitchDashboards, homePerson, type DashboardPerson } from "@/lib/dashboardPeople";
import { setViewAs } from "@/lib/viewAs";

/* ---------------------------
   Constants
--------------------------- */
const MIN_WIDTH = 232;
const MAX_WIDTH = 340;
const COLLAPSED_WIDTH = 68;

type Props = {
  collapsed: boolean;
  onToggle: () => void;
  width: number;
  onWidthChange: (w: number) => void;
};

export default function Sidebar({
  collapsed,
  onToggle,
  width,
  onWidthChange,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const supabase = supabaseBrowser();
  const { profile, realProfile, viewingAs } = useUser();
  /* Blake's dashboard switcher lives here: Dashboard opens to a list of
     people, and picking one shows the whole app as they see it. */
  const canSwitch = canSwitchDashboards(profile?.id);
  const myPerson = homePerson(realProfile ?? profile);
  const shownPerson: DashboardPerson = viewingAs ?? myPerson;
  const [peopleOpen, setPeopleOpen] = useState(false);
  function showAs(person: DashboardPerson) {
    setViewAs(person === myPerson ? null : person);
    router.push("/dashboard");
  }
  const sections = getNavForRole(profile?.access ?? null);
  const dragRef = useRef<boolean>(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(0);

  const isActive = useCallback(
    (href: string) => isNavItemActive(pathname, href),
    [pathname]
  );

  function sectionHasActive(section: NavSection) {
    return section.items.some((item) => isActive(item.href));
  }

  /* Sections start collapsed on load — we track the ones the user opened, so a
     first load shows a clean stack of section headers instead of the whole tree. */
  const [openSections, setOpenSections] = useState<Set<string>>(new Set());

  // Always open the section containing the active page, so the user can see
  // where they are even though everything else starts collapsed.
  useEffect(() => {
    for (const section of sections) {
      if (!section.label) continue;
      const hasActive = section.items.some((item) => isActive(item.href));
      if (hasActive) {
        setOpenSections((prev) => {
          if (prev.has(section.label)) return prev;
          const next = new Set(prev);
          next.add(section.label);
          return next;
        });
      }
    }
  }, [pathname, sections.length]);

  function toggleSection(label: string) {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/auth/sign-in");
  }

  /* ---- Drag-to-resize ---- */
  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!dragRef.current) return;
      const delta = e.clientX - startXRef.current;
      const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidthRef.current + delta));
      onWidthChange(next);
    },
    [onWidthChange]
  );

  const handleMouseUp = useCallback(() => {
    dragRef.current = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }, []);

  useEffect(() => {
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  function startDrag(e: React.MouseEvent) {
    e.preventDefault();
    dragRef.current = true;
    startXRef.current = e.clientX;
    startWidthRef.current = width;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }

  const sidebarWidth = collapsed ? COLLAPSED_WIDTH : width;

  const firstName = profile?.first_name || profile?.email || "";
  const initial = (firstName.trim()[0] ?? "?").toUpperCase();

  return (
    <aside
      className="glass hidden md:fixed md:inset-y-0 md:left-0 md:flex flex-col z-40 select-none border-r border-brand-900/10"
      style={{
        // Follows the UI scale in globals.css, like every stylesheet size.
        width: `calc(${sidebarWidth}px * var(--ui-scale, 1))`,
        transition: dragRef.current ? "none" : "width 200ms ease",
      }}
    >
      {/* Header */}
      <div
        className={clsx(
          "h-14 flex items-center shrink-0",
          collapsed ? "justify-center px-0" : "justify-between pl-4 pr-2.5"
        )}
      >
        {!collapsed && <Logo size={30} className="min-w-0" />}
        <button
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={onToggle}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-brand-900/[0.06] hover:text-ink transition"
        >
          {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>

      {/* Navigation */}
      {/* Collapsed mode needs overflow visible so the hover flyouts aren't clipped;
          it's only a column of icons, so it never needs to scroll. */}
      <nav
        className={clsx(
          "flex-1 px-2.5 pb-3 pt-1 space-y-0.5",
          collapsed ? "overflow-visible" : "overflow-y-auto"
        )}
      >
        {sections.map((section) => {
          const isRoot = !section.label;
          const isOpen = openSections.has(section.label);
          const hasActive = sectionHasActive(section);

          /* ─── Root items (Dashboard, Task List…) — no dropdown ─── */
          if (isRoot) {
            return (
              <div
                key="__root"
                className="mb-2 space-y-0.5 border-b border-brand-900/[0.08] pb-2"
              >
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  if (item.href === "/dashboard" && canSwitch) {
                    const people = PEOPLE.map((p) => {
                      const on = active && shownPerson === p.key;
                      return (
                        <button
                          key={p.key}
                          type="button"
                          onClick={() => showAs(p.key)}
                          aria-current={on ? "page" : undefined}
                          className={clsx(
                            "flex min-h-9 w-full items-center gap-1.5 rounded-lg px-3 py-2 text-left text-[14px] leading-tight transition-colors",
                            on ? ROW_ACTIVE : ROW_IDLE
                          )}
                        >
                          <span className="truncate">{p.name}</span>
                          <span className={clsx("truncate text-[12.5px]", on ? "text-white/70" : "text-ink-subtle")}>
                            {p.job}
                          </span>
                        </button>
                      );
                    });
                    const who = PEOPLE.find((p) => p.key === shownPerson)?.name;
                    if (collapsed) {
                      return (
                        <div key={item.href} className="relative group">
                          <Link
                            href={item.href}
                            aria-label={item.label}
                            className={clsx(ROW, "justify-center px-0", active ? ROW_ACTIVE : ROW_IDLE)}
                          >
                            <Icon size={18} strokeWidth={active ? 2.1 : 1.75} />
                          </Link>
                          <div className="absolute left-full top-0 z-50 hidden pl-3 group-hover:block group-focus-within:block">
                            <div className="min-w-[220px] rounded-2xl border border-line bg-surface p-2 shadow-overlay">
                              <div className="px-2.5 pb-1.5 pt-1 text-[13px] font-semibold text-ink">Dashboard for</div>
                              {people}
                            </div>
                          </div>
                        </div>
                      );
                    }
                    const isOpen = peopleOpen;
                    return (
                      <div key={item.href}>
                        <div className={clsx(ROW, "gap-0 p-0", active ? "font-semibold text-brand-700" : "text-ink-secondary")}>
                          <Link
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className="flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-l-xl px-3 py-2 hover:bg-brand-900/[0.06] hover:text-ink"
                          >
                            <Icon size={18} className="shrink-0" strokeWidth={active ? 2.1 : 1.75} />
                            <span className="truncate">{item.label}</span>
                            {viewingAs && who ? (
                              <span className="truncate rounded-full bg-accent-100 px-2 py-0.5 text-[12px] font-semibold text-accent-700">
                                as {who}
                              </span>
                            ) : null}
                          </Link>
                          <button
                            type="button"
                            onClick={() => setPeopleOpen((v) => !v)}
                            aria-expanded={isOpen}
                            aria-label="Choose whose dashboard to show"
                            title="Choose whose dashboard to show"
                            className="flex min-h-10 w-10 shrink-0 items-center justify-center rounded-r-xl text-ink-subtle hover:bg-brand-900/[0.06] hover:text-ink"
                          >
                            <ChevronRight size={16} className={clsx("transition-transform duration-150", isOpen && "rotate-90")} />
                          </button>
                        </div>
                        <div
                          className={clsx(
                            "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                            isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                          )}
                        >
                          <div className="overflow-hidden" inert={!isOpen}>
                            <div className="ml-[21px] space-y-0.5 border-l border-brand-900/10 py-1 pl-2.5">{people}</div>
                          </div>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      aria-current={active ? "page" : undefined}
                      className={clsx(ROW, collapsed && "justify-center px-0", active ? ROW_ACTIVE : ROW_IDLE)}
                    >
                      <Icon size={18} className="shrink-0" strokeWidth={active ? 2.1 : 1.75} />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            );
          }

          /* ─── Collapsed sidebar: section icon links to its first page, and
                 hovering reveals the full section as a flyout ─── */
          if (collapsed) {
            const SectionIcon = section.icon ?? section.items[0].icon;
            return (
              <div key={section.label} className="relative group">
                <Link
                  href={section.items[0].href}
                  aria-label={section.label}
                  className={clsx(ROW, "justify-center px-0", hasActive ? ROW_ACTIVE : ROW_IDLE)}
                >
                  <SectionIcon size={18} strokeWidth={hasActive ? 2.1 : 1.75} />
                </Link>

                {/* Flyout. The gap to the sidebar is transparent padding (pl-3), not a
                    margin, so the pointer never leaves the hover group on its way
                    across — with a margin the flyout vanished before you reached it. */}
                <div className="absolute left-full top-0 z-50 hidden pl-3 group-hover:block group-focus-within:block">
                  <div className="min-w-[220px] rounded-2xl border border-line bg-surface p-2 shadow-overlay">
                    <div className="px-2.5 pb-1.5 pt-1 text-[13px] font-semibold text-ink">
                      {section.label}
                    </div>
                    {section.items.map((item) => {
                      const active = isActive(item.href);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={clsx(
                            "flex min-h-9 items-center rounded-lg px-2.5 py-2 text-[14px] transition-colors",
                            active
                              ? "bg-brand-700 font-medium text-white"
                              : "text-ink-secondary hover:bg-surface-sunken hover:text-ink"
                          )}
                        >
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          }

          /* ─── Expanded: a section is a plain row (icon, name, arrow) that
                 opens its pages underneath, hung off a guide line ─── */
          const SectionIcon = section.icon ?? section.items[0].icon;
          return (
            <div key={section.label}>
              <button
                onClick={() => toggleSection(section.label)}
                aria-expanded={isOpen}
                className={clsx(
                  ROW,
                  "w-full text-left",
                  hasActive ? "font-semibold text-brand-700" : "text-ink-secondary",
                  "hover:bg-brand-900/[0.06] hover:text-ink"
                )}
              >
                <SectionIcon size={18} className="shrink-0" strokeWidth={hasActive ? 2.1 : 1.75} />
                <span className="truncate">{section.label}</span>
                <ChevronRight
                  size={16}
                  className={clsx(
                    "ml-auto shrink-0 text-ink-subtle transition-transform duration-150",
                    isOpen && "rotate-90"
                  )}
                />
              </button>

              <div
                className={clsx(
                  "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                  isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                )}
              >
                <div className="overflow-hidden" inert={!isOpen}>
                  <div className="ml-[21px] space-y-0.5 border-l border-brand-900/10 py-1 pl-2.5">
                    {section.items.map((item) => {
                      const active = isActive(item.href);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={clsx(
                            "flex min-h-9 items-center rounded-lg px-3 py-2 text-[14px] leading-tight transition-colors",
                            active ? ROW_ACTIVE : ROW_IDLE
                          )}
                        >
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </nav>

      {/* Who's signed in + the two things people look for down here */}
      <div className="shrink-0 border-t border-brand-900/[0.08] p-2.5">
        {!collapsed && profile && (
          <div className="mb-1 flex items-center gap-2.5 px-2 py-1.5">
            {profile.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatar_url}
                alt=""
                className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-brand-900/10"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-700 text-[14px] font-semibold text-white">
                {initial}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold leading-tight text-ink">
                {firstName}
              </div>
              {profile.first_name && (
                <div className="truncate text-[12.5px] leading-snug text-ink-muted">
                  {profile.email}
                </div>
              )}
            </div>
          </div>
        )}
        <Link
          href="/settings"
          title={collapsed ? "Settings" : undefined}
          className={clsx(
            ROW,
            collapsed && "justify-center px-0",
            isActive("/settings") ? ROW_ACTIVE : ROW_IDLE
          )}
        >
          <Settings size={18} className="shrink-0" strokeWidth={1.75} />
          {!collapsed && <span>Settings</span>}
        </Link>
        <button
          onClick={handleLogout}
          title={collapsed ? "Log out" : undefined}
          className={clsx(ROW, "w-full", collapsed && "justify-center px-0", ROW_IDLE)}
        >
          <LogOut size={18} className="shrink-0" strokeWidth={1.75} />
          {!collapsed && <span>Log out</span>}
        </button>
      </div>

      {/* Drag handle */}
      {!collapsed && (
        <div
          onMouseDown={startDrag}
          className="absolute top-0 -right-0.5 bottom-0 w-1.5 cursor-col-resize hover:bg-brand-400/50 transition-colors"
          title="Drag to resize"
        />
      )}
    </aside>
  );
}

/* One row shape for everything in the rail: 40px tall, 14.5px type, so every
   target is easy to read and easy to hit. The current page is a solid navy
   pill — no guessing where you are. */
const ROW =
  "flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-[14.5px] leading-tight transition-colors";
const ROW_ACTIVE =
  "bg-brand-700 font-medium text-white shadow-[0_6px_16px_-8px_rgb(16_41_58/0.6)]";
const ROW_IDLE = "text-ink-secondary hover:bg-brand-900/[0.06] hover:text-ink";
