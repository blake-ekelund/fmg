"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { FilterSelect } from "@/components/listPage";

/**
 * Sage Rules (/sage-rules, System): every action Sage can take, with the
 * wording she is given for it: when to use it and the rules that go with it.
 * Owners and admins read; the owner can reword an action or put the original
 * back (table sage_tool_rules, through /api/help/rules).
 */

type Rule = {
  tool: string;
  page: string;
  original: string;
  description: string;
  edited: boolean;
  edited_by: string | null;
  edited_at: string | null;
  /** v1.0 is the built-in wording; v1.1 the first change (see /api/help/rules). */
  version: string;
  size: number;
  /** Set when the app builds most of this wording, so it can't be edited here. */
  fixed: string | null;
};

/** Sage's internal action names, in plain words. */
const NAMES: Record<string, string> = {
  query_data: "Look up data",
  export_report: "Make a spreadsheet",
  create_report: "Build a report",
  update_report: "Change a report",
  find_reports: "Find a report",
  create_task: "Add a task",
  update_task: "Update a task",
  create_email_template: "Draft an email",
  create_email_sequence: "Draft an email series",
  create_email_automation: "Build an automation",
  update_email_template: "Change an email",
  find_images: "Search images",
  create_social_post: "Draft a social post",
  create_blog_post: "Draft a blog post",
  propose_publishing: "Offer to schedule a post",
  discount_product_options: "Check discount product choices",
  create_discount_code: "Create a discount code",
  update_discount_code: "Change a discount code",
  get_product_copy: "Read a product's copy",
  draft_product_copy: "Prepare product copy for review",
  update_product_copy: "Change a product's copy",
  set_fragrance_notes: "Set fragrance notes",
  check_email_connection: "Check an Outlook connection",
  report_problem: "Send a problem to Blake",
  get_inventory: "Check inventory",
  sales_summary: "Pull sales numbers",
  customer_lookup: "Look up a customer",
  list_sales_reps: "Check the rep directory",
  update_sales_rep: "Change a rep's details",
  get_key_dates: "Check key dates",
  marketing_plan_context: "Gather marketing facts",
  get_marketing_plan: "Read the marketing plan",
  save_marketing_plan: "Save a marketing plan",
  update_plan_items: "Update the marketing plan",
  inventory_journal: "Work out the inventory journal",
  purchasing_plan: "Build a purchasing plan",
  recipe_lookup: "Look up a recipe",
  set_ordering_rule: "Save an ordering rule",
  import_amazon_settlement: "Import an Amazon settlement",
  investigate_amazon_fishbowl: "Check Amazon against Fishbowl",
  site_inventory: "Check stock on the sites",
  get_sales_order: "Look up a sales order",
  recall_conversations: "Look through past chats",
  read_guide: "Read the user guide",
  preview_import_file: "Look inside an attached file",
  propose_import: "Prepare a mass import",
  show_import: "Bring back an import",
  propose_products: "Add or copy products",
  new_product_template: "Give the new product template",
  product_details_sheet: "Download every product detail",
  import_ar_aging: "Add an A/R report",
};

const nameOf = (tool: string) => NAMES[tool] ?? tool.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const whereOf = (page: string) => (page === "*" ? "Every page" : page);
const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

type Version = {
  id: string;
  label: string;
  description: string;
  is_original: boolean;
  kind: string;
  restored_from: string | null;
  saved_by: string | null;
  saved_at: string;
};

/** Every saved version of one action's wording, newest first, with a way back to each. */
function VersionHistory({
  tool,
  current,
  canEdit,
  busy,
  onRestore,
}: {
  tool: string;
  current: string;
  canEdit: boolean;
  busy: boolean;
  onRestore: (id: string) => void;
}) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch("/api/help/rules?history=" + encodeURIComponent(tool), { cache: "no-store", headers: await authHeaders() });
        const json = (await res.json().catch(() => null)) as { versions?: Version[] } | null;
        if (!live) return;
        if (!res.ok || !json) throw new Error();
        setVersions(json.versions ?? []);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [tool, current]);

  if (failed) return <p className="text-xs text-gray-500">The version history couldn&apos;t load. Close this action and open it again.</p>;
  if (versions === null) return <div className="h-4 w-48 animate-pulse rounded bg-gray-200" />;
  if (!versions.length) {
    return <p className="text-xs text-gray-500">Version {current}: the built-in wording, never changed. Each save from here is kept as v1.1, v1.2 and so on.</p>;
  }

  const what = (v: Version) =>
    v.kind === "restore" ? `Brought back ${v.restored_from ?? "an earlier version"}` : v.is_original ? "Built-in wording" : "Reworded";

  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-gray-700">Version history</div>
      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-xs">
          <tbody>
            {versions.map((v) => (
              <Fragment key={v.id}>
                <tr className="border-b border-gray-50 last:border-0">
                  <td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums text-gray-900">
                    {v.label}
                    {v.label === current && <span className="ml-2 rounded-full bg-green-100 px-1.5 py-0.5 font-medium text-green-800">In use</span>}
                  </td>
                  <td className="px-3 py-2 text-gray-700">{what(v)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-gray-500">
                    {v.saved_by ?? ""}
                    {v.saved_by && v.saved_by !== "Built in" ? `, ${when(v.saved_at)}` : ""}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <button type="button" onClick={() => setViewing(viewing === v.id ? null : v.id)} className="font-medium text-gray-700 hover:underline">
                      {viewing === v.id ? "Hide" : "View"}
                    </button>
                    {canEdit && v.label !== current && (
                      <button type="button" disabled={busy} onClick={() => onRestore(v.id)} className="ml-3 font-medium text-gray-900 hover:underline disabled:opacity-40">
                        Bring back
                      </button>
                    )}
                  </td>
                </tr>
                {viewing === v.id && (
                  <tr className="border-b border-gray-50 last:border-0">
                    <td colSpan={4} className="whitespace-pre-wrap bg-gray-50 px-3 py-2 text-sm leading-relaxed text-gray-800">
                      {v.description}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500">Bringing a version back saves it as a new version, so nothing here is ever lost.</p>
    </div>
  );
}

type Show = "all" | "edited";

export default function SageRulesPage() {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [ready, setReady] = useState(true);
  const [hasVersions, setHasVersions] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function load(): Promise<Rule[]> {
    try {
      const res = await fetch("/api/help/rules", { cache: "no-store", headers: await authHeaders() });
      const json = (await res.json().catch(() => null)) as { ready?: boolean; hasVersions?: boolean; canEdit?: boolean; tools?: Rule[]; error?: string } | null;
      if (!res.ok || !json) throw new Error(json?.error ?? "Sage's rules couldn't load. Refresh the page to try again.");
      setRules(json.tools ?? []);
      setCanEdit(json.canEdit === true);
      setReady(json.ready !== false);
      setHasVersions(json.hasVersions !== false);
      setError(null);
      return json.tools ?? [];
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sage's rules couldn't load. Refresh the page to try again.");
      setRules([]);
      return [];
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rules ?? []).filter(
      (r) =>
        (show === "all" || r.edited) &&
        (!q || `${nameOf(r.tool)} ${r.tool} ${r.page} ${r.description}`.toLowerCase().includes(q)),
    );
  }, [rules, query, show]);

  const totalSize = useMemo(() => (rules ?? []).reduce((n, r) => n + r.size, 0), [rules]);
  const editedCount = useMemo(() => (rules ?? []).filter((r) => r.edited).length, [rules]);

  function toggle(r: Rule) {
    setSaveError(null);
    if (open === r.tool) return setOpen(null);
    setOpen(r.tool);
    setDraft(r.description);
  }

  async function save(tool: string, description: string | null, restore?: string) {
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/help/rules", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify(restore ? { tool, restore } : { tool, description }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(json?.error ?? "That didn't save. Please try again.");
      const fresh = await load();
      // Stay open after bringing a version back, so the history shows the result.
      if (!restore) setOpen(null);
      else setDraft(fresh.find((x) => x.tool === tool)?.description ?? "");
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "That didn't save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const select =
    "shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-300";

  return (
    <div className="px-4 md:px-8 py-4 md:py-5 space-y-3">
      <PageMeta title="Sage Rules" description="Every action Sage can take, and the rules she is given for it." />

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] max-w-[460px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search actions or rules…"
            aria-label="Search Sage's rules"
            className="w-full rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-3 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-300"
          />
        </div>
        <FilterSelect value={show} onChange={(e) => setShow(e.target.value as Show)} aria-label="Which actions" className={select}>
          <option value="all">Every action</option>
          <option value="edited">Reworded ({editedCount})</option>
        </FilterSelect>
      </div>

      <p className="text-sm text-gray-600">
        Sage is sent this wording with every question: when to use each action and the rules that go with it.{" "}
        {canEdit ? "Click an action to read or reword it." : "Click an action to read it. Only the owner can reword one."}{" "}
        Shorter wording costs less; the list is {totalSize.toLocaleString("en-US")} characters in all.
      </p>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
      {!ready && !error && canEdit && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          You can read the rules now. Rewording one needs a database update first: apply the Sage rules migration, then
          come back.
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-[11px] uppercase tracking-wider text-gray-500">
              <th className="w-8 px-3 py-2.5" />
              <th className="px-3 py-2.5 font-semibold">Action</th>
              <th className="px-3 py-2.5 font-semibold">Used on</th>
              <th className="px-3 py-2.5 font-semibold">Rules</th>
              <th className="px-3 py-2.5 text-right font-semibold">Size</th>
              <th className="px-3 py-2.5 font-semibold">Wording</th>
            </tr>
          </thead>
          <tbody>
            {rules === null &&
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={i} className="border-b border-gray-50">
                  <td colSpan={6} className="px-3 py-3">
                    <div className="h-4 w-full animate-pulse rounded bg-gray-100" />
                  </td>
                </tr>
              ))}
            {rules !== null && shown.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-sm text-gray-500">
                  {show === "edited" && !query ? "No action has been reworded. All of them use the original wording." : "No actions match your search."}
                </td>
              </tr>
            )}
            {shown.map((r) => {
              const isOpen = open === r.tool;
              const changed = draft.trim() !== r.description.trim();
              return (
                <Fragment key={r.tool}>
                  <tr
                    onClick={() => toggle(r)}
                    className={`cursor-pointer border-b border-gray-50 align-top hover:bg-gray-50 ${isOpen ? "bg-gray-50" : ""}`}
                  >
                    <td className="px-3 py-2.5 text-gray-400">
                      <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? "Close" : "Open"} ${nameOf(r.tool)}`}>
                        {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <div className="font-medium text-gray-900">{nameOf(r.tool)}</div>
                      <div className="font-mono text-[11px] text-gray-400">{r.tool}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-gray-600">{whereOf(r.page)}</td>
                    <td className="px-3 py-2.5 text-gray-700">
                      <div className="line-clamp-2 max-w-[640px]">{r.description}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-gray-600">{r.size.toLocaleString("en-US")}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <span className="mr-2 font-mono text-xs font-semibold tabular-nums text-gray-700">{r.version}</span>
                      {r.edited ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
                          Reworded{r.edited_by ? ` by ${r.edited_by}` : ""}
                          {r.edited_at ? `, ${when(r.edited_at)}` : ""}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-500">Original</span>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="border-b border-gray-100 bg-gray-50">
                      <td />
                      <td colSpan={5} className="px-3 pb-4 pt-1">
                        {canEdit && !r.fixed ? (
                          <div className="max-w-[900px] space-y-2">
                            <textarea
                              value={draft}
                              onChange={(e) => setDraft(e.target.value)}
                              rows={Math.min(18, Math.max(5, Math.ceil(draft.length / 110) + 1))}
                              aria-label={`Wording for ${nameOf(r.tool)}`}
                              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm leading-relaxed text-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-300"
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={saving || !changed}
                                onClick={() => void save(r.tool, draft)}
                                className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-40"
                              >
                                {saving ? "Saving…" : "Save wording"}
                              </button>
                              {r.edited && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void save(r.tool, null)}
                                  className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-40"
                                >
                                  Put the original back
                                </button>
                              )}
                              <span className="text-xs text-gray-500">
                                {draft.trim().length.toLocaleString("en-US")} characters. Sage uses new wording within a minute.
                              </span>
                            </div>
                            {saveError && <div className="text-sm text-red-700">{saveError}</div>}
                            <p className="text-xs text-gray-500">
                              This changes what Sage is told, not what the action can do. Confirm buttons, drafts that stay
                              drafts and automations that start switched off are built into the portal and stay as they are.
                            </p>
                            {hasVersions ? (
                              <VersionHistory tool={r.tool} current={r.version} canEdit busy={saving} onRestore={(id) => void save(r.tool, null, id)} />
                            ) : (
                              r.edited && (
                                <details className="text-sm text-gray-600">
                                  <summary className="cursor-pointer text-xs font-medium text-gray-700">See the original wording</summary>
                                  <div className="mt-1 whitespace-pre-wrap rounded-lg border border-gray-200 bg-white px-3 py-2">{r.original}</div>
                                </details>
                              )
                            )}
                          </div>
                        ) : (
                          <div className="max-w-[900px] space-y-2">
                            {r.fixed && <p className="text-xs text-gray-500">{r.fixed} It can&apos;t be reworded here.</p>}
                            <div className="max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm leading-relaxed text-gray-800">
                              {r.description}
                            </div>
                            {hasVersions && !r.fixed && (
                              <VersionHistory tool={r.tool} current={r.version} canEdit={false} busy={false} onRestore={() => undefined} />
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {rules !== null && (
        <div className="text-xs text-gray-500">
          Showing {shown.length} of {rules.length} actions
        </div>
      )}
    </div>
  );
}
