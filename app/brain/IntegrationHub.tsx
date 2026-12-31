"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import {
  ArrowLeft, ArrowUpRight, BookOpen, Boxes, Camera, ChevronRight, CircleCheck, CircleHelp,
  CircleAlert, CreditCard, Image, Landmark, Mail, MessagesSquare, PackageCheck, RefreshCw,
  Search, Send, Share2, ShoppingBag, Sparkles, Store, Truck, Warehouse, X,
} from "lucide-react";
import { useUser } from "@/components/UserContext";
import { useWorkspaceNav } from "@/components/WorkspaceNav";
import { canOpenPath } from "@/components/navConfig";
import type { BrainPage } from "@/lib/assistant/brainTopics";
import {
  businessUses, services, type BusinessUse, type ServiceKey, type ServiceStatus, type StatusReport,
} from "@/lib/assistant/integrationCatalog";

const groups = Object.keys(businessUses) as BusinessUse[];
const icons = {
  markettime: Store, faire: ShoppingBag, amazon: PackageCheck, shopify: Store,
  fishbowl: Boxes, "point-b": Warehouse, tracking: Truck, stripe: CreditCard,
  "quickbooks-online": Landmark, "quickbooks-desktop": BookOpen, meta: Share2,
  higgsfield: Camera, unsplash: Image, resend: Send, outlook: Mail, slack: MessagesSquare, anthropic: Sparkles,
};
const tones = {
  sales: "bg-brand-100 text-brand-800", shipping: "bg-teal-100 text-teal-900",
  accounting: "bg-indigo-100 text-indigo-900", marketing: "bg-rose-100 text-rose-900",
  team: "bg-sky-100 text-sky-900",
};
const button = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-[length:max(16px,1rem)] font-medium transition focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-60";
const outline = button + " border border-line-strong bg-surface text-brand-800 hover:bg-brand-50";
const needsAttention = (status?: ServiceStatus) =>
  !!status && ["Needs review","Setup needed","Partial setup","Disconnected","Unavailable"].includes(status.state);

function Indicator({status, fallback}: {status?: ServiceStatus; fallback: string}) {
  const ready = status?.state === "Configured" || status?.state === "Connected";
  const attention = needsAttention(status);
  const Icon = ready ? CircleCheck : attention ? CircleAlert : CircleHelp;
  return <span className={clsx("inline-flex items-center gap-1.5 text-[length:max(14px,0.875rem)] font-semibold",
    ready ? "text-positive" : attention ? "text-amber-800 dark:text-amber-300" : "text-ink-secondary")}>
    <Icon size={16} aria-hidden/>{status?.state ?? fallback}
  </span>;
}

type Props = {
  pages: BrainPage[];
  selected?: ServiceKey;
  choose: (topic: string) => void;
  busy: boolean;
  editing: boolean;
  children: ReactNode;
  loadStatus: () => Promise<StatusReport>;
};

export default function IntegrationHub({pages, selected, choose, busy, editing, children, loadStatus}: Props) {
  const {profile, viewingAs} = useUser();
  const nav = useWorkspaceNav().flatMap(section => section.items);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<BusinessUse | "all">("all");
  const [filter, setFilter] = useState("all");
  const [report, setReport] = useState<StatusReport>();
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef<ServiceKey | undefined>(undefined);
  const profileId = profile?.id;
  useEffect(() => {
    let live = true;
    if (viewingAs || !profileId) return;
    loadStatus().then(result => {
      if (live) { setReport(result); setFailed(false); }
    }).catch(() => {
      if (live) { setReport(undefined); setFailed(true); }
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [refresh, viewingAs, profileId, loadStatus]);
  useEffect(() => {
    const target = selected ? heading.current : previous.current ? document.getElementById("open-" + previous.current) : null;
    target?.focus({preventScroll: true});
    target?.scrollIntoView({block: selected ? "start" : "nearest"});
    previous.current = selected;
  }, [selected]);

  const status = viewingAs || !profile ? undefined : report?.services;
  const fallback = viewingAs ? "Preview" : failed ? "Unavailable" : "Checking…";
  const checkTime = report ? new Date(report.checkedAt).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"}) : "";
  const refreshButton = !viewingAs && <button disabled={loading} className={outline} onClick={() => {
    setLoading(true); setRefresh(n => n + 1);
  }}><RefreshCw size={17} className={loading ? "animate-spin" : ""} aria-hidden/>Refresh status</button>;
  const notice = <p role="status" className="text-base leading-relaxed text-ink-secondary">
    {viewingAs ? "Statuses are hidden during role preview." : loading ? "Checking FMG settings…" :
      failed ? "Status checks failed. You can still read and edit guides. Try refreshing." :
        "Checked at " + checkTime + ". “Configured” means settings are saved. Refresh checks FMG records only."}
  </p>;

  const service = services.find(s => s.key === selected);
  if (service) {
    const Icon = icons[service.key];
    const result = status?.[service.key];
    const links = service.controls.filter(([, href, restriction]) => {
      if (!profile || (restriction === "owner" && (profile.access !== "owner" || viewingAs))) return false;
      const path = href.split(/[?#]/)[0];
      if (["/settings", "/integrations", "/marketing/photography"].includes(path)) return !viewingAs && canOpenPath(profile.access, path);
      if (path === "/products/marketplaces") return nav.some(item => item.href === "/products") && canOpenPath(profile.access, path);
      return nav.some(item => item.href === path);
    });
    return <section aria-label="Integration details" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button className={outline} onClick={() => choose("integrations")} disabled={busy}>
          <ArrowLeft size={18} aria-hidden/>All integrations
        </button>
        {refreshButton}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(300px,0.52fr)_minmax(0,1fr)]">
        <aside className="min-w-0 space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card">
          <div className="flex items-center gap-3">
            <span className={clsx("shrink-0 rounded-xl p-3", tones[service.uses[0]])}><Icon size={24} aria-hidden/></span>
            <h2 ref={heading} tabIndex={-1} className="scroll-mt-48 text-2xl font-semibold text-brand-900 outline-none">{service.name}</h2>
          </div>
          <p className="text-base text-ink-secondary">{service.summary}</p>
          <div className="space-y-2 rounded-xl bg-surface-muted p-4">
            <Indicator status={result} fallback={fallback}/>
            {result && <p className="text-base leading-relaxed text-ink">{result.detail}</p>}
            {notice}
          </div>
          <h3 className="text-lg font-semibold text-brand-900">Open in FMG</h3>
          {links.length ? <div className="grid gap-2">{links.map(([label,href]) =>
            <Link key={href} href={href} target={editing ? "_blank" : undefined} rel="noopener" className={outline+" justify-between"}>
              {label}<ArrowUpRight size={18} aria-hidden/>
            </Link>)}</div> : <p className="text-base text-ink-secondary">Ask an administrator about controls for this service.</p>}
          <p className="text-sm leading-relaxed text-ink-secondary">{service.uses.map(use => businessUses[use]).join(" · ")}</p>
        </aside>
        {children}
      </div>
    </section>;
  }

  const words = query.toLowerCase().trim().split(/\s+/);
  const results = services.filter(s => {
    if (group !== "all" && !s.uses.some(use => use === group)) return false;
    if (filter === "attention" && !needsAttention(status?.[s.key])) return false;
    if (filter === "draft" && pages.find(p => p.integration === s.key)?.current?.action !== "draft") return false;
    const haystack = [s.name, s.search, s.summary, ...s.uses.map(u => businessUses[u]), ...s.controls.map(c => c[0])].join(" ").toLowerCase();
    return words.every(word => haystack.includes(word));
  });
  return <section aria-label="Integrations" className="space-y-6">
    <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold text-brand-900">Integrations</h2>
        {refreshButton}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search size={20} aria-hidden className="absolute left-4 top-3.5 text-ink-muted"/>
          <input aria-label="Search integrations" placeholder="Search by service or task" value={query} onChange={e => setQuery(e.target.value)}
            className="min-h-12 w-full rounded-xl border border-line-strong bg-surface py-2 pl-12 pr-11 text-base text-ink focus:outline-2 focus:outline-brand-600"/>
          {query && <button aria-label="Clear search" onClick={()=>setQuery("")} className="absolute right-0 top-0 grid size-12 place-items-center text-ink-secondary"><X size={18}/></button>}
        </div>
        <select aria-label="Business use" value={group} onChange={e => setGroup(e.target.value as BusinessUse | "all")}
          className="min-h-12 rounded-xl border border-line-strong bg-surface px-4 text-base text-ink sm:hidden">
          <option value="all">All business uses</option>
          {groups.map(key => <option key={key} value={key}>{businessUses[key]}</option>)}
        </select>
        <select aria-label="Filter integrations" value={filter} onChange={e => setFilter(e.target.value)}
          className="min-h-12 rounded-xl border border-line-strong bg-surface px-4 text-base text-ink">
          <option value="all">All statuses</option>
          <option value="attention" disabled={!status}>Needs attention</option>
          <option value="draft">Draft guides</option>
        </select>
      </div>
      <div role="group" aria-label="Business use" className="hidden flex-wrap gap-2 sm:flex">
        {(["all", ...groups] as const).map(key =>
          <button key={key} aria-pressed={group === key} onClick={() => setGroup(key)}
            className={clsx(button, group === key ? "bg-brand-700 text-white" : "bg-surface-muted text-ink-secondary hover:bg-brand-100")}>
            {key === "all" ? "All services" : businessUses[key]}
          </button>)}
      </div>
      {notice}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-base text-ink-secondary">
      <span aria-live="polite">{results.length} {results.length === 1 ? "service" : "services"}</span>
      <span>Choose a service to see its controls and edit Sage’s guidance.</span>
    </div>
    {!results.length && <div className="space-y-3 rounded-2xl border border-line bg-surface p-6 text-center">
      <p className="text-lg font-semibold text-ink">No services match your filters.</p>
      <button className={outline} onClick={() => {setGroup("all"); setFilter("all"); setQuery("");}}>Clear filters</button>
    </div>}
    {groups.map(key => {
      const items = results.filter(s => (group === "all" ? s.uses[0] : group) === key);
      if (!items.length) return null;
      return <section key={key} aria-label={businessUses[key]} className="space-y-3">
        <h3 className="text-xl font-semibold text-brand-900">{businessUses[key]}</h3>
        <div className={clsx("grid gap-3 md:grid-cols-2",items.length !== 4 && "xl:grid-cols-3")}>
          {items.map(s => {
            const Icon = icons[s.key];
            const page = pages.find(p => p.integration === s.key)!;
            return <button key={s.key} id={"open-"+s.key} className="group flex min-w-0 scroll-mt-24 flex-col gap-3 rounded-2xl border border-line bg-surface p-5 text-left shadow-card transition hover:border-brand-400 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600"
              onClick={() => choose(page.id)} disabled={busy}>
              <span className="flex w-full items-center gap-3">
                <span className={clsx("shrink-0 rounded-xl p-2.5", tones[key])}><Icon size={22} aria-hidden/></span>
                <span className="min-w-0 flex-1 text-[length:max(18px,1.125rem)] font-semibold leading-snug text-brand-900 [overflow-wrap:anywhere]">{s.name}</span>
                <ChevronRight size={20} className="shrink-0 text-ink-muted group-hover:text-brand-700" aria-hidden/>
              </span>
              <span className="flex-1 text-[length:max(16px,1rem)] leading-relaxed text-ink-secondary">{s.summary}</span>
              <span className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <Indicator status={status?.[s.key]} fallback={fallback}/>
                {page.current?.action === "draft" && <span className="text-sm font-semibold text-brand-700">Draft guide</span>}
                {page.current?.action === "approve" && <span className="text-sm font-semibold text-brand-700">Approved guide</span>}
              </span>
            </button>;
          })}
        </div>
      </section>;
    })}
  </section>;
}
