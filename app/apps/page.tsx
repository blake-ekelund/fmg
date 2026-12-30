"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Search, X } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { useWorkspaceNav } from "@/components/WorkspaceNav";
import { appDirectory } from "@/lib/appDirectory";

export default function AppsPage() {
  const sections = useWorkspaceNav();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const groups = appDirectory(sections);
  const filter = groups.some(g => g.label === group) ? group : "";
  const matches = appDirectory(sections, filter, query);
  const total = matches.reduce((n, section) => n + section.items.length, 0);

  return (
    <div className="mx-auto max-w-[1440px] space-y-7 p-4 md:p-7">
      <PageMeta description="Find a tool by name, task or team." />
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-[1_1_18rem]">
          <Search size={19} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden />
          <input type="text" aria-label="Search apps" placeholder="Search apps or tasks" value={query}
            onChange={e => setQuery(e.target.value)}
            className="h-12 w-full rounded-xl border border-line-strong bg-surface px-12 text-base shadow-card focus:outline-brand-500" />
          {query && <button aria-label="Clear search" onClick={() => setQuery("")}
            className="absolute inset-y-0 right-0 grid w-12 place-items-center text-ink-muted"><X size={17} /></button>}
        </div>
        <select aria-label="Filter apps by section" value={filter} onChange={e => setGroup(e.target.value)}
          className="h-12 max-w-full rounded-xl border border-line-strong bg-surface px-4 text-sm font-medium text-ink">
          <option value="">All sections</option>
          {groups.map(g => <option key={g.label}>{g.label}</option>)}
        </select>
        <span className="text-sm text-ink-muted" role="status">{total} {total === 1 ? "app" : "apps"}</span>
      </div>
      {matches.map(section => (
        <section key={section.label}>
          <h2 className="mb-3 text-base font-semibold text-brand-800">{section.label}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,255px),1fr))] gap-3">
            {section.items.map(({ label, icon: Icon, href }) => (
              <Link key={href} href={href} prefetch={false}
                className="group flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card transition hover:border-brand-300 hover:shadow-raised">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 group-hover:bg-brand-100">
                  <Icon size={20} strokeWidth={1.8} aria-hidden />
                </span>
                <span className="flex-1 text-sm font-medium text-ink">{label}</span>
                <ArrowUpRight size={16} className="shrink-0 text-ink-subtle group-hover:text-brand-700" aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      ))}
      {!total && <div className="rounded-2xl border border-line bg-surface p-9 text-center">
        <p className="font-semibold text-ink">No matching apps</p>
        <button className="mt-2 py-2 text-sm font-medium text-brand-600 underline"
          onClick={() => { setQuery(""); setGroup(""); }}>Show all apps</button>
      </div>}
    </div>
  );
}
