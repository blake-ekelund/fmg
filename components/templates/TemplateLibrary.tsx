"use client";

/**
 * The template library — the "home" of /templates when no template is open.
 *
 * A gallery of real, rendered thumbnails (the same renderers the send path
 * uses, scaled down in a sandboxed iframe) with search, brand / audience /
 * purpose filters, sorting, and a quick-look preview. A compact list view is
 * kept for scanning many templates at once; the choice is remembered.
 *
 * Purely presentational: the page owns the data, grading and delete flows and
 * passes them in, so the editor's state machine is untouched.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Plus,
  Search,
  X,
  Mail,
  Type,
  FileCode,
  Copy,
  Trash2,
  Eye,
  Pencil,
  LayoutGrid,
  List,
  GraduationCap,
  Loader2,
  Workflow,
  Send,
  Monitor,
  Smartphone,
  Folder,
  FolderInput,
  FolderOpen,
  Check,
} from "lucide-react";
import clsx from "clsx";

import type { EmailTemplate, TemplatePurpose } from "./types";
import { TEMPLATE_PURPOSES, toPurposeArray } from "./types";
import { renderBlocksToEmailHtml } from "@/lib/email/renderBlocks";
import { renderRawHtmlEmail } from "@/lib/email/rawHtml";
import { renderTextEmail } from "@/lib/email/renderText";

type BrandFilter = "all" | "ni" | "sassy";
type ChannelFilter = "all" | "wholesale" | "d2c";
type SortKey = "updated" | "name" | "sends" | "grade" | "order";
type ViewMode = "grid" | "list";

const VIEW_KEY = "fmg.templates.view";

export type TemplateLibraryProps = {
  templates: EmailTemplate[];
  loading: boolean;
  /** template id → recipients / send jobs. */
  sendCounts: Record<string, { sends: number; campaigns: number }>;
  /** template id → names of automations that send it. */
  usage: Record<string, string[]>;
  grading: boolean;
  onGradeAll: () => void;
  onNew: () => void;
  onOpen: (t: EmailTemplate) => void;
  onDuplicate: (t: EmailTemplate) => void;
  onDelete: (t: EmailTemplate) => void;
  /** File templates in a folder (null = no folder). keepOrder = a rename, so sequence order stays. */
  onMove: (ids: string[], folder: string | null, keepOrder?: boolean) => Promise<boolean>;
  /** The grade badge (with its fixing / stale state) for a template, or null. */
  renderGrade: (t: EmailTemplate) => ReactNode;
  /** Overall score, for sorting; null when ungraded. */
  gradeScore: (t: EmailTemplate) => number | null;
};

/* ─── helpers ─── */

const PURPOSE_LABEL: Record<string, string> = Object.fromEntries(
  TEMPLATE_PURPOSES.map((p) => [p.value, p.label.split(" / ")[0]]),
);

/** The finished email document for a template, or null when there's nothing
 *  to show yet (an empty draft). */
function previewHtml(t: EmailTemplate): string | null {
  try {
    if (t.source === "html") return t.raw_html?.trim() ? renderRawHtmlEmail(t.raw_html) : null;
    if (t.source === "text") return t.text_body?.trim() ? renderTextEmail(t.text_body) : null;
    return t.blocks?.length ? renderBlocksToEmailHtml(t.blocks) : null;
  } catch {
    return null;
  }
}

function timeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function SourceIcon({ t, size = 16 }: { t: EmailTemplate; size?: number }) {
  return t.source === "html" ? <FileCode size={size} /> : t.source === "text" ? <Type size={size} /> : <Mail size={size} />;
}

function AudienceChips({ t }: { t: EmailTemplate }) {
  return (
    <>
      {t.brand && t.brand !== "both" && (
        <span
          className={clsx(
            "rounded px-1.5 py-0.5 text-[9px] font-bold uppercase",
            t.brand === "ni" ? "bg-emerald-100 text-emerald-700" : "bg-pink-100 text-pink-700",
          )}
        >
          {t.brand === "ni" ? "NI" : "Sassy"}
        </span>
      )}
      {t.channel && t.channel !== "both" && (
        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-gray-600">
          {t.channel === "wholesale" ? "Wholesale" : "D2C"}
        </span>
      )}
    </>
  );
}

/* ─── Thumbnail: the real email, scaled down ─── */

const THUMB_W = 640; // the width the email is laid out at before scaling
const THUMB_RATIO = 5 / 4; // card thumbnail is 4:5 (w:h)

function EmailThumb({ html, fallback }: { html: string | null; fallback: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / THUMB_W));
    ro.observe(el);
    // Only build the iframe once the card is near the viewport.
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "400px" },
    );
    io.observe(el);
    return () => {
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <div ref={ref} className="relative aspect-[4/5] overflow-hidden bg-gray-100">
      {html ? (
        visible &&
        scale > 0 && (
          <iframe
            srcDoc={html}
            sandbox=""
            scrolling="no"
            tabIndex={-1}
            aria-hidden
            title=""
            style={{
              width: THUMB_W,
              height: THUMB_W * THUMB_RATIO,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              border: 0,
              pointerEvents: "none",
            }}
          />
        )
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-gray-300">{fallback}</div>
      )}
      {/* Soft fade so a cropped email doesn't end on a hard edge */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/[0.06] to-transparent" />
    </div>
  );
}

/* ─── Quick-look preview ─── */

function QuickLook({
  template,
  onClose,
  onEdit,
}: {
  template: EmailTemplate;
  onClose: () => void;
  onEdit: () => void;
}) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const html = useMemo(() => previewHtml(template), [template]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="flex h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-gray-100 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-gray-900">{template.name || "Untitled"}</div>
            <div className="truncate text-xs text-gray-600">{template.subject || "(no subject)"}</div>
            {template.preview_text && <div className="truncate text-[11px] text-gray-400">{template.preview_text}</div>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex rounded-lg border border-gray-200 p-0.5">
              {(["desktop", "mobile"] as const).map((d) => (
                <button
                  key={d}
                  onClick={() => setDevice(d)}
                  title={d === "desktop" ? "Desktop" : "Phone"}
                  className={clsx("rounded-md p-1.5 transition", device === d ? "bg-gray-900 text-white" : "text-gray-400 hover:text-gray-700")}
                >
                  {d === "desktop" ? <Monitor size={14} /> : <Smartphone size={14} />}
                </button>
              ))}
            </div>
            <button
              onClick={onEdit}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-gray-800"
            >
              <Pencil size={12} />
              Edit
            </button>
            <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700" title="Close">
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-gray-100 p-4">
          {html ? (
            <iframe
              srcDoc={html}
              sandbox=""
              title={`Preview of ${template.name}`}
              className="mx-auto block h-full rounded-lg bg-white shadow-sm transition-all"
              style={{ width: device === "desktop" ? "100%" : 390, maxWidth: "100%", border: 0 }}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-gray-400">This draft is empty.</div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── Folders ─── */

/** "No folder" in the folder strip. */
const UNFILED = "\u0000unfiled";

/** Offered as one-click names when filing, until a folder with that name exists. */
const FOLDER_IDEAS = ["Welcome series", "Abandoned cart", "Win-back", "Promotions", "Newsletters", "Product launches"];

/** Pick (or name) the folder for one template. */
function MoveDialog({
  template,
  folders,
  onClose,
  onMove,
}: {
  template: EmailTemplate;
  folders: string[];
  onClose: () => void;
  onMove: (folder: string | null) => void;
}) {
  const [name, setName] = useState("");
  const current = template.folder ?? null;
  const ideas = FOLDER_IDEAS.filter((i) => !folders.some((f) => f.toLowerCase() === i.toLowerCase()));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const row = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-gray-50";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 border-b border-gray-100 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-gray-900">Move to folder</div>
            <div className="truncate text-xs text-gray-500">{template.name || "Untitled"}</div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700" title="Close">
            <X size={16} />
          </button>
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-2">
          {folders.map((f) => (
            <button key={f} onClick={() => onMove(f)} className={row}>
              <Folder size={15} className="shrink-0 text-amber-500" />
              <span className="min-w-0 flex-1 truncate text-gray-800">{f}</span>
              {current === f && <Check size={14} className="shrink-0 text-emerald-600" />}
            </button>
          ))}
          {current && (
            <button onClick={() => onMove(null)} className={clsx(row, "text-gray-500")}>
              <X size={15} className="shrink-0" />
              Remove from “{current}”
            </button>
          )}
          {folders.length === 0 && <p className="px-3 py-2 text-xs text-gray-400">No folders yet. Name one below to start it.</p>}
        </div>
        <form
          className="space-y-2 border-t border-gray-100 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onMove(name.trim());
          }}
        >
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              autoFocus
              placeholder="New folder name"
              className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-gray-400"
            />
            <button
              type="submit"
              disabled={!name.trim()}
              className="rounded-lg bg-gray-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-40"
            >
              Create
            </button>
          </div>
          {ideas.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {ideas.map((i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => onMove(i)}
                  className="rounded-full border border-gray-200 px-2.5 py-1 text-[11px] font-medium text-gray-600 transition hover:border-gray-300 hover:bg-gray-50"
                >
                  {i}
                </button>
              ))}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

/* ─── small controls ─── */

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number }[];
}) {
  return (
    <div className="flex rounded-xl border border-gray-200 bg-white p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            "whitespace-nowrap rounded-[10px] px-3 py-1.5 text-xs font-medium transition",
            value === o.value ? "bg-gray-900 text-white" : "text-gray-500 hover:text-gray-800",
          )}
        >
          {o.label}
          {o.count !== undefined && (
            <span className={clsx("ml-1.5 tabular-nums", value === o.value ? "text-white/60" : "text-gray-300")}>{o.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

const SELECT_CLS =
  "rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-600 outline-none transition hover:border-gray-300 focus:border-gray-400";

/* ─── The library ─── */

export default function TemplateLibrary({
  templates,
  loading,
  sendCounts,
  usage,
  grading,
  onGradeAll,
  onNew,
  onOpen,
  onDuplicate,
  onDelete,
  onMove,
  renderGrade,
  gradeScore,
}: TemplateLibraryProps) {
  const [query, setQuery] = useState("");
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [channel, setChannel] = useState<ChannelFilter>("all");
  const [purpose, setPurpose] = useState<TemplatePurpose | "all">("all");
  const [inUseOnly, setInUseOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>("updated");
  const [view, setView] = useState<ViewMode>("grid");
  const [quickLook, setQuickLook] = useState<EmailTemplate | null>(null);
  // Folders: null = everything, UNFILED = not in a folder, otherwise its name.
  const [folder, setFolder] = useState<string | null>(null);
  const [moving, setMoving] = useState<EmailTemplate | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  // The folder column arrives with a database update; until then, no folder UI.
  const foldersReady = templates.some((t) => "folder" in t);
  const folders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of templates) if (t.folder) counts.set(t.folder, (counts.get(t.folder) ?? 0) + 1);
    return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
  }, [templates]);
  const unfiledCount = useMemo(() => templates.filter((t) => !t.folder).length, [templates]);

  // Opening a folder shows it in its sequence order; leaving goes back.
  function openFolder(f: string | null) {
    setFolder(f);
    setRenaming(null);
    setSort((s) => (f && f !== UNFILED ? "order" : s === "order" ? "updated" : s));
    try {
      const url = new URL(window.location.href);
      if (f && f !== UNFILED) url.searchParams.set("folder", f);
      else url.searchParams.delete("folder");
      window.history.replaceState(null, "", url);
    } catch {
      /* ignore */
    }
  }
  // Deep link (Sage's "Open the folder" button): /templates?folder=<name>
  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("folder");
    if (f) {
      setFolder(f);
      setSort("order");
    }
  }, []);
  // A folder that just emptied (last email moved out or deleted) closes itself.
  useEffect(() => {
    if (!loading && folder && folder !== UNFILED && !folders.some((x) => x.name === folder)) openFolder(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folders, folder, loading]);

  async function renameFolder(to: string) {
    const from = folder;
    const name = to.trim().replace(/\s+/g, " ").slice(0, 60);
    setRenaming(null);
    if (!from || from === UNFILED || !name || name === from) return;
    const ids = templates.filter((t) => t.folder === from).map((t) => t.id);
    if (await onMove(ids, name, true)) openFolder(name);
  }

  // Remember grid vs list between visits.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      if (saved === "list" || saved === "grid") setView(saved);
    } catch {
      /* private mode — default view */
    }
  }, []);
  function chooseView(v: ViewMode) {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* ignore */
    }
  }

  // A "both" template works for either brand / audience, so it shows under each.
  const matchesBrand = (t: EmailTemplate, b: BrandFilter) => b === "all" || !t.brand || t.brand === "both" || t.brand === b;
  const matchesChannel = (t: EmailTemplate, c: ChannelFilter) =>
    c === "all" || !t.channel || t.channel === "both" || t.channel === c;

  const brandCounts = useMemo(
    () => ({
      all: templates.length,
      ni: templates.filter((t) => matchesBrand(t, "ni")).length,
      sassy: templates.filter((t) => matchesBrand(t, "sassy")).length,
    }),
    [templates],
  );

  // Only offer purposes that some template actually has.
  const purposeOptions = useMemo(() => {
    const seen = new Set<string>();
    for (const t of templates) for (const p of toPurposeArray(t.purpose)) seen.add(p);
    return TEMPLATE_PURPOSES.filter((p) => seen.has(p.value));
  }, [templates]);

  const inUseCount = useMemo(() => templates.filter((t) => (usage[t.id]?.length ?? 0) > 0).length, [templates, usage]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = templates.filter((t) => {
      if (folder === UNFILED ? !!t.folder : folder ? t.folder !== folder : false) return false;
      if (!matchesBrand(t, brand) || !matchesChannel(t, channel)) return false;
      if (purpose !== "all" && !toPurposeArray(t.purpose).includes(purpose)) return false;
      if (inUseOnly && !(usage[t.id]?.length ?? 0)) return false;
      if (!q) return true;
      return [t.name, t.subject, t.description, t.preview_text].some((s) => s?.toLowerCase().includes(q));
    });
    const sorted = [...list];
    if (sort === "name") sorted.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    else if (sort === "sends") sorted.sort((a, b) => (sendCounts[b.id]?.sends ?? 0) - (sendCounts[a.id]?.sends ?? 0));
    else if (sort === "order")
      // A sequence reads first email → last; unnumbered ones follow by name.
      sorted.sort(
        (a, b) => (a.folder_order ?? Infinity) - (b.folder_order ?? Infinity) || (a.name || "").localeCompare(b.name || "", undefined, { numeric: true }),
      );
    else if (sort === "grade")
      // Lowest score first — the ones that need work; ungraded last.
      sorted.sort((a, b) => (gradeScore(a) ?? Infinity) - (gradeScore(b) ?? Infinity));
    else sorted.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    return sorted;
    // gradeScore is a fresh closure each render; grades only matter when sorting by grade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templates, folder, query, brand, channel, purpose, inUseOnly, sort, sendCounts, usage, sort === "grade" ? gradeScore : null]);

  const filtered = query.trim() !== "" || brand !== "all" || channel !== "all" || purpose !== "all" || inUseOnly;
  function clearFilters() {
    setQuery("");
    setBrand("all");
    setChannel("all");
    setPurpose("all");
    setInUseOnly(false);
  }

  const newButton = (
    <button
      onClick={onNew}
      className="inline-flex items-center gap-2 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-gray-800"
    >
      <Plus size={16} />
      New template
    </button>
  );

  return (
    <div className="space-y-4">
      {/* Search + primary actions */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 md:max-w-md">
          <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, subject, or notes"
            className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-10 pr-9 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-gray-400"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700"
              title="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={onGradeAll}
            disabled={grading || templates.length === 0}
            title="Have AI score every template for content, design, subject line, deliverability, accessibility, and brand"
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {grading ? <Loader2 size={16} className="animate-spin" /> : <GraduationCap size={16} />}
            {grading ? "Grading…" : "Grade emails"}
          </button>
          {newButton}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          value={brand}
          onChange={setBrand}
          options={[
            { value: "all", label: "All brands", count: brandCounts.all },
            { value: "ni", label: "Natural Inspirations", count: brandCounts.ni },
            { value: "sassy", label: "Sassy", count: brandCounts.sassy },
          ]}
        />
        <Segmented
          value={channel}
          onChange={setChannel}
          options={[
            { value: "all", label: "Everyone" },
            { value: "wholesale", label: "Wholesale" },
            { value: "d2c", label: "D2C" },
          ]}
        />
        {purposeOptions.length > 0 && (
          <select value={purpose} onChange={(e) => setPurpose(e.target.value as TemplatePurpose | "all")} className={SELECT_CLS}>
            <option value="all">Any purpose</option>
            {purposeOptions.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        )}
        {inUseCount > 0 && (
          <button
            onClick={() => setInUseOnly((v) => !v)}
            title="Only templates an automation sends"
            className={clsx(
              "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition",
              inUseOnly ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-gray-200 bg-white text-gray-600 hover:border-gray-300",
            )}
          >
            <Workflow size={13} />
            In automations
            <span className={clsx("tabular-nums", inUseOnly ? "text-indigo-400" : "text-gray-300")}>{inUseCount}</span>
          </button>
        )}

        <div className="ml-auto flex items-center gap-2">
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={SELECT_CLS} title="Sort">
            {folder && folder !== UNFILED && <option value="order">Sequence order</option>}
            <option value="updated">Recently edited</option>
            <option value="name">Name A–Z</option>
            <option value="sends">Most sent</option>
            <option value="grade">Needs work (lowest grade)</option>
          </select>
          <div className="flex rounded-xl border border-gray-200 bg-white p-0.5">
            {(["grid", "list"] as const).map((v) => (
              <button
                key={v}
                onClick={() => chooseView(v)}
                title={v === "grid" ? "Gallery" : "List"}
                className={clsx("rounded-[10px] p-1.5 transition", view === v ? "bg-gray-900 text-white" : "text-gray-400 hover:text-gray-700")}
              >
                {v === "grid" ? <LayoutGrid size={15} /> : <List size={15} />}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Folders: emails that belong together (a welcome series, abandoned cart…) */}
      {foldersReady && folders.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => openFolder(null)}
            className={clsx(
              "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition",
              folder === null ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-600 hover:border-gray-300",
            )}
          >
            All emails
            <span className={clsx("tabular-nums", folder === null ? "text-white/60" : "text-gray-300")}>{templates.length}</span>
          </button>
          {folders.map((f) => {
            const on = folder === f.name;
            return (
              <button
                key={f.name}
                onClick={() => openFolder(on ? null : f.name)}
                title={`${f.count} email${f.count === 1 ? "" : "s"} in ${f.name}`}
                className={clsx(
                  "inline-flex max-w-[16rem] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition",
                  on ? "border-amber-300 bg-amber-50 text-amber-900" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
                )}
              >
                {on ? <FolderOpen size={14} className="shrink-0 text-amber-500" /> : <Folder size={14} className="shrink-0 text-amber-500" />}
                <span className="truncate">{f.name}</span>
                <span className={clsx("tabular-nums", on ? "text-amber-500" : "text-gray-300")}>{f.count}</span>
              </button>
            );
          })}
          {unfiledCount > 0 && (
            <button
              onClick={() => openFolder(folder === UNFILED ? null : UNFILED)}
              className={clsx(
                "inline-flex items-center gap-1.5 rounded-xl border border-dashed px-3 py-2 text-xs font-medium transition",
                folder === UNFILED ? "border-gray-400 bg-gray-100 text-gray-800" : "border-gray-200 text-gray-500 hover:border-gray-300",
              )}
            >
              Not in a folder
              <span className="tabular-nums text-gray-300">{unfiledCount}</span>
            </button>
          )}
        </div>
      )}

      {/* Open folder: its name (click to rename) */}
      {folder && folder !== UNFILED && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-100 bg-amber-50/60 px-4 py-2.5">
          <FolderOpen size={16} className="shrink-0 text-amber-500" />
          {renaming !== null ? (
            <form
              className="flex min-w-0 flex-1 items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void renameFolder(renaming);
              }}
            >
              <input
                value={renaming}
                onChange={(e) => setRenaming(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
                maxLength={60}
                autoFocus
                className="min-w-0 flex-1 rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-sm outline-none focus:border-amber-400 md:max-w-xs"
              />
              <button type="submit" className="rounded-lg bg-gray-900 px-2.5 py-1 text-xs font-medium text-white">
                Save
              </button>
              <button type="button" onClick={() => setRenaming(null)} className="text-xs text-gray-500 hover:text-gray-800">
                Cancel
              </button>
            </form>
          ) : (
            <>
              <span className="min-w-0 truncate text-sm font-semibold text-gray-900">{folder}</span>
              <button
                onClick={() => setRenaming(folder)}
                className="rounded-lg p-1 text-gray-400 transition hover:bg-white hover:text-gray-700"
                title="Rename folder"
              >
                <Pencil size={13} />
              </button>
              <span className="ml-auto hidden text-xs text-gray-500 sm:inline">
                Emails that belong together, shown in the order they send.
              </span>
            </>
          )}
        </div>
      )}

      {/* Count + grade run status (the result arrives as a toast) */}
      <div className="flex items-center gap-4 text-xs">
        <span className="text-gray-500">
          {filtered || folder ? `${shown.length} of ${templates.length} templates` : `${templates.length} templates`}
        </span>
        {filtered && (
          <button onClick={clearFilters} className="font-medium text-gray-500 underline-offset-2 hover:text-gray-800 hover:underline">
            Clear filters
          </button>
        )}
        {grading && (
          <span className="text-gray-400">Scoring each template with AI — you can keep working; a notice says when it&apos;s done.</span>
        )}
      </div>

      {/* Body */}
      {loading ? (
        <div className="flex items-center justify-center py-20 text-sm text-gray-400">Loading templates...</div>
      ) : templates.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Mail size={48} className="mb-4 text-gray-200" />
          <h3 className="text-lg font-semibold text-gray-700">No templates yet</h3>
          <p className="mt-1 text-sm text-gray-500">
            Start a plain-text email, a blank builder, or import an HTML file — the wizard walks you through it.
          </p>
          <div className="mt-4">{newButton}</div>
        </div>
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 py-16 text-center">
          <Search size={28} className="mb-3 text-gray-200" />
          <div className="text-sm font-medium text-gray-700">No templates match</div>
          <button onClick={clearFilters} className="mt-2 text-xs font-medium text-indigo-600 hover:underline">
            Clear filters
          </button>
        </div>
      ) : view === "grid" ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
          {shown.map((t) => (
            <TemplateCard
              key={t.id}
              t={t}
              sends={sendCounts[t.id]}
              usedBy={usage[t.id] ?? []}
              grade={renderGrade(t)}
              onOpen={() => onOpen(t)}
              onPreview={() => setQuickLook(t)}
              onDuplicate={() => onDuplicate(t)}
              onDelete={() => onDelete(t)}
              onMove={foldersReady ? () => setMoving(t) : undefined}
              onOpenFolder={openFolder}
              inFolder={!!folder && folder !== UNFILED}
            />
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50 text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                  <th className="px-4 py-2.5 font-semibold">Template</th>
                  <th className="px-3 py-2.5 font-semibold">Type</th>
                  <th className="hidden px-3 py-2.5 font-semibold md:table-cell">Audience</th>
                  <th className="hidden px-3 py-2.5 font-semibold xl:table-cell">Used in</th>
                  <th className="px-3 py-2.5 font-semibold">Grade</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Sends</th>
                  <th className="hidden px-3 py-2.5 font-semibold lg:table-cell">Edited</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map((t) => {
                  const count = sendCounts[t.id];
                  const usedBy = usage[t.id] ?? [];
                  return (
                    <tr key={t.id} onClick={() => onOpen(t)} className="group cursor-pointer transition hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-400">
                            <SourceIcon t={t} />
                          </div>
                          <div className="min-w-0">
                            <div className="max-w-[280px] truncate font-medium text-gray-800">{t.name || "Untitled"}</div>
                            <div className="max-w-[280px] truncate text-[11px] text-gray-500">{t.subject || "(no subject)"}</div>
                            {t.folder && folder !== t.folder && (
                              <div className="mt-0.5 inline-flex max-w-[280px] items-center gap-1 text-[10px] font-medium text-amber-700">
                                <Folder size={10} className="shrink-0" />
                                <span className="truncate">{t.folder}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={clsx(
                            "inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                            t.source === "html" && "bg-gray-800 text-white",
                            t.source === "text" && "bg-gray-200 text-gray-600",
                            t.source === "blocks" && "bg-indigo-100 text-indigo-700",
                          )}
                        >
                          {t.source === "html" ? "HTML" : t.source === "text" ? "Text" : "Designed"}
                        </span>
                      </td>
                      <td className="hidden px-3 py-3 md:table-cell">
                        <div className="flex items-center gap-1.5">
                          <AudienceChips t={t} />
                          {(!t.brand || t.brand === "both") && (!t.channel || t.channel === "both") && (
                            <span className="text-[11px] text-gray-300">—</span>
                          )}
                        </div>
                      </td>
                      <td className="hidden px-3 py-3 xl:table-cell">
                        {usedBy.length ? (
                          <span className="block max-w-[200px] truncate text-[11px] text-gray-600" title={usedBy.join(", ")}>
                            {usedBy.join(", ")}
                          </span>
                        ) : (
                          <span className="text-[11px] text-gray-300">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3">{renderGrade(t) ?? <span className="text-[11px] text-gray-300">—</span>}</td>
                      <td className="px-3 py-3 text-right">
                        {count && count.sends > 0 ? (
                          <span
                            className="font-medium tabular-nums text-gray-700"
                            title={`${count.campaigns} send${count.campaigns === 1 ? "" : "s"} · ${count.sends} recipients`}
                          >
                            {count.sends.toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-[11px] text-gray-300">0</span>
                        )}
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 text-[11px] text-gray-400 lg:table-cell">{timeAgo(t.updated_at)}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setQuickLook(t);
                            }}
                            className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
                            title="Preview"
                          >
                            <Eye size={14} />
                          </button>
                          {foldersReady && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setMoving(t);
                              }}
                              className="rounded-lg p-1.5 text-gray-400 transition hover:bg-amber-50 hover:text-amber-600"
                              title="Move to folder"
                            >
                              <FolderInput size={14} />
                            </button>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDuplicate(t);
                            }}
                            className="rounded-lg p-1.5 text-gray-400 transition hover:bg-blue-50 hover:text-blue-600"
                            title="Duplicate"
                          >
                            <Copy size={14} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDelete(t);
                            }}
                            className="rounded-lg p-1.5 text-gray-400 transition hover:bg-rose-50 hover:text-rose-600"
                            title="Delete"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {moving && (
        <MoveDialog
          template={moving}
          folders={folders.map((f) => f.name)}
          onClose={() => setMoving(null)}
          onMove={(f) => {
            const t = moving;
            setMoving(null);
            if ((t.folder ?? null) !== f) void onMove([t.id], f);
          }}
        />
      )}

      {quickLook && (
        <QuickLook
          template={quickLook}
          onClose={() => setQuickLook(null)}
          onEdit={() => {
            const t = quickLook;
            setQuickLook(null);
            onOpen(t);
          }}
        />
      )}
    </div>
  );
}

/* ─── Gallery card ─── */

function TemplateCard({
  t,
  sends,
  usedBy,
  grade,
  onOpen,
  onPreview,
  onDuplicate,
  onDelete,
  onMove,
  onOpenFolder,
  inFolder,
}: {
  t: EmailTemplate;
  sends?: { sends: number; campaigns: number };
  usedBy: string[];
  grade: ReactNode;
  onOpen: () => void;
  onPreview: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Absent until folders exist in the database. */
  onMove?: () => void;
  onOpenFolder: (folder: string) => void;
  /** True while its own folder is open: show its place in the sequence instead of the folder name. */
  inFolder: boolean;
}) {
  // Re-render the thumbnail only when the template's content changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const html = useMemo(() => previewHtml(t), [t.id, t.updated_at]);
  const purposes = toPurposeArray(t.purpose);
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  return (
    <div
      onClick={onOpen}
      className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-gray-200 bg-white transition hover:border-gray-300 hover:shadow-md"
    >
      <div className="relative border-b border-gray-100">
        <EmailThumb
          html={html}
          fallback={
            <>
              <SourceIcon t={t} size={28} />
              <span className="text-[11px] font-medium text-gray-400">Empty draft</span>
            </>
          }
        />

        {/* Hover actions */}
        <div className="absolute inset-0 flex items-center justify-center gap-2 bg-gray-900/0 opacity-0 transition group-hover:bg-gray-900/25 group-hover:opacity-100">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-gray-900 shadow">
            <Pencil size={12} />
            Edit
          </span>
          <button
            onClick={stop(onPreview)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-gray-900 shadow transition hover:bg-gray-100"
          >
            <Eye size={12} />
            Preview
          </button>
        </div>
        {/* Its place in the sequence, while the folder is open */}
        {inFolder && t.folder_order != null && (
          <div className="absolute left-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-gray-900 px-1.5 text-[11px] font-semibold tabular-nums text-white shadow">
            {t.folder_order}
          </div>
        )}
        <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition group-hover:opacity-100">
          {onMove && (
            <button
              onClick={stop(onMove)}
              title="Move to folder"
              className="rounded-lg bg-white p-1.5 text-gray-500 shadow transition hover:text-amber-600"
            >
              <FolderInput size={13} />
            </button>
          )}
          <button
            onClick={stop(onDuplicate)}
            title="Duplicate"
            className="rounded-lg bg-white p-1.5 text-gray-500 shadow transition hover:text-blue-600"
          >
            <Copy size={13} />
          </button>
          <button
            onClick={stop(onDelete)}
            title="Delete"
            className="rounded-lg bg-white p-1.5 text-gray-500 shadow transition hover:text-rose-600"
          >
            <Trash2 size={13} />
          </button>
        </div>

        {/* Always-on badge: the automations that send this email */}
        {usedBy.length > 0 && (
          <div
            className="absolute bottom-2 left-2 inline-flex max-w-[calc(100%-16px)] items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm"
            title={`Sent by: ${usedBy.join(", ")}`}
          >
            <Workflow size={10} className="shrink-0" />
            <span className="truncate">{usedBy.length === 1 ? usedBy[0] : `${usedBy.length} automations`}</span>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 px-3.5 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-gray-900" title={t.name}>
              {t.name || "Untitled"}
            </div>
            <div className="truncate text-xs text-gray-500" title={t.subject ?? ""}>
              {t.subject || "(no subject)"}
            </div>
          </div>
          {grade && <div className="shrink-0">{grade}</div>}
        </div>
        {t.folder && !inFolder && (
          <button
            onClick={stop(() => onOpenFolder(t.folder!))}
            title={`Open the ${t.folder} folder`}
            className="inline-flex max-w-full items-center gap-1 self-start rounded text-[11px] font-medium text-amber-700 hover:underline"
          >
            <Folder size={11} className="shrink-0" />
            <span className="truncate">{t.folder}</span>
          </button>
        )}
        <div className="mt-auto flex items-center gap-1.5 pt-1 text-[11px] text-gray-400">
          <AudienceChips t={t} />
          {purposes.length > 0 && (
            <span className="truncate rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-600">
              {PURPOSE_LABEL[purposes[0]] ?? purposes[0]}
              {purposes.length > 1 && ` +${purposes.length - 1}`}
            </span>
          )}
          {sends && sends.sends > 0 && (
            <span
              className="inline-flex shrink-0 items-center gap-1 tabular-nums text-gray-500"
              title={`${sends.campaigns} send${sends.campaigns === 1 ? "" : "s"} · ${sends.sends} recipients`}
            >
              <Send size={10} />
              {sends.sends.toLocaleString()}
            </span>
          )}
          <span className="ml-auto shrink-0 whitespace-nowrap">{timeAgo(t.updated_at)}</span>
        </div>
      </div>
    </div>
  );
}
