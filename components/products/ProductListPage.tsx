"use client";

import { TableSkeleton } from "@/components/Skeletons";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import {
  Search,
  Plus,
  Archive,
  PackageCheck,
  Check,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  CircleDot,
  TrendingUp,
  Image as ImageIcon,
  ArrowLeftRight,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  Copy,
  Download,
  ExternalLink,
  Globe,
  X,
} from "lucide-react";
import clsx from "clsx";

import { useBrand } from "@/components/BrandContext";
import PageMeta from "@/components/PageMeta";
import ProductsViewTabs from "./ProductsViewTabs";
import { Product } from "@/components/inventory/types";
import { type Trend, TREND_CONFIG, computeTrend } from "@/lib/trends";
import { useBrandSettings, brandBadgeStyle } from "@/lib/brand-settings";
import CreateProductModal from "./CreateProductModal";
import CopyProductsModal from "./CopyProductsModal";
import DuplicateProductModal from "./DuplicateProductModal";
import PublishModal from "./PublishModal";
import { downloadProductSheet } from "./productApi";
import { REQUIRED_PHOTO_TAGS } from "./photoTags";
import ViewOnlyBadge, { useCanEditCatalog } from "@/components/ViewOnlyBadge";
import { Pager } from "@/components/listPage";
import MultiSelectFilter from "@/components/customers/MultiSelectFilter";
import type { CompareRow, SiteListing } from "@/lib/marketplaceCompare";
import type { Brand } from "@/types/brand";

/* ─── Sales lookup type ─── */

type SalesLookup = Record<
  string,
  { recent90: number; prior90: number; hasSalesInLast180: boolean; hasSalesBefore180: boolean }
>;

/* ─── Filter types ─── */

/** Ticked statuses. None, or both, means every product. */
type StatusKey = "current" | "archived";
const STATUS_KEYS: StatusKey[] = ["current", "archived"];
type TrendFilter = "all" | Trend;

/* Trends offered in the multiselect, ordered by TREND_CONFIG.rank. */
const TREND_OPTIONS: Trend[] = ["growing", "new", "stable", "declining"];

/* ─── Sort types ─── */

type SortKey = "part" | "display_name" | "brand" | "fragrance" | "size" | "product_type" | "trend" | "forecast" | "media" | "updated" | "faire" | "markettime";

/* Where a product stands on MarketTime and Faire, from /api/marketplace/compare
   (the same read as the Marketplaces view). null = still reading. */
type SiteKey = "faire" | "markettime";
type SyncLookup = Record<string, { faire: SiteListing | null; markettime: SiteListing | null }>;
type SyncState = { rows: SyncLookup | null; down: Partial<Record<SiteKey, string>>; error: string | null };
/** Sites ticked in the sync filter: a product shows if it differs on any of them. */
const SYNC_SITES: SiteKey[] = ["faire", "markettime"];
const SITE_NAME: Record<SiteKey, string> = { faire: "Faire", markettime: "MarketTime" };

/** Sort rank: differences first, then matches, then not listed. */
function syncRank(l: SiteListing | null | undefined): number {
  if (!l) return 2;
  return l.differences > 0 ? 0 : 1;
}

function dayLabel(iso: string | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}
type SortDir = "asc" | "desc";

/* Media kit completeness: which parts have copy + which photo types */
type MediaStatus = { hasCopy: boolean; assetTypes: Set<string> };
type MediaLookup = Record<string, MediaStatus>;

/* Every piece of media a product should have. "copy" is the text; the rest
   are media_kit_assets.asset_type values. Order = order in the dropdown. */
type MediaKind =
  | "copy"
  | "front"
  | "benefits"
  | "lifestyle"
  | "fragrance"
  | "ingredients"
  | "other";

const MEDIA_KINDS: { kind: MediaKind; label: string }[] = [
  { kind: "copy", label: "Copy" },
  { kind: "front", label: "Front" },
  { kind: "benefits", label: "Benefits" },
  { kind: "lifestyle", label: "Lifestyle" },
  { kind: "fragrance", label: "Fragrance" },
  { kind: "ingredients", label: "Ingredients / Back" },
  { kind: "other", label: "Other" },
];

const ALL_MEDIA_KINDS = MEDIA_KINDS.map((m) => m.kind);

function isMissing(status: MediaStatus | undefined, kind: MediaKind): boolean {
  if (!status) return true;
  return kind === "copy" ? !status.hasCopy : !status.assetTypes.has(kind);
}

/** True if the product is missing ANY of the given media kinds. */
function missingAny(status: MediaStatus | undefined, kinds: Iterable<MediaKind>): boolean {
  for (const k of kinds) if (isMissing(status, k)) return true;
  return false;
}

/* ─── Filter persistence ───────────────────────────────────────────────
   Filters + sort live in the URL query string so opening a product and
   hitting Back lands on the same filtered table; sessionStorage covers
   links that go to a bare /products. */

const FILTERS_STORAGE_KEY = "products:list-filters";

/** Rows per page. */
const PAGE_SIZE = 50;

const SORT_KEYS: SortKey[] = ["part", "display_name", "brand", "fragrance", "size", "product_type", "trend", "forecast", "media", "updated", "faire", "markettime"];

function parseList<T extends string>(raw: string | null, allowed: readonly T[]): Set<T> {
  if (!raw) return new Set();
  return new Set(raw.split(",").filter((v): v is T => (allowed as readonly string[]).includes(v)));
}

/* ─── Page ─── */

export default function ProductListPage() {
  const router = useRouter();
  const { brand } = useBrand();
  const canEdit = useCanEditCatalog(); // customer care looks products up, never changes them

  /* The file people fill in to add several products at once (Sage reads it back). */
  const [gettingTemplate, setGettingTemplate] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  async function downloadTemplate() {
    setGettingTemplate(true);
    setTemplateError(null);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const res = await fetch("/api/products/template", { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "new-products-template.xlsx";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setTemplateError("The template couldn't be downloaded. Please try again.");
    } finally {
      setGettingTemplate(false);
    }
  }
  const { byBrand } = useBrandSettings();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  // Ticked rows, the right-click menu, and the dialogs both of them open.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const lastTick = useRef<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; parts: string[] } | null>(null);
  const [copying, setCopying] = useState<Product[] | null>(null);
  const [duplicating, setDuplicating] = useState<Product | null>(null);
  const [publishing, setPublishing] = useState<Product[] | null>(null);
  const [archiving, setArchiving] = useState<Product[] | null>(null);
  const [working, setWorking] = useState(false);
  const [bulkNote, setBulkNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const [query, setQuery] = useState("");
  const [statusSel, setStatusSel] = useState<StatusKey[]>(["current"]);
  // One status ticked narrows the list; none or both shows everything.
  const status = statusSel.length === 1 ? statusSel[0] : "all";
  // Multiselect: empty set == all trends (keeps "cleared" and "everything" as one state).
  const [trendSel, setTrendSel] = useState<Set<Trend>>(new Set());
  // Media kinds the product must be missing (any of). Empty == filter off.
  const [mediaSel, setMediaSel] = useState<Set<MediaKind>>(new Set());
  // Products whose MarketTime or Faire listing differs from FMG.
  const [syncSel, setSyncSel] = useState<SiteKey[]>([]);

  const [sortKey, setSortKey] = useState<SortKey>("part");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  // Zero-based. Kept in the URL (as ?page=2) with the filters, so Back from a
  // product lands on the same page of the table.
  const [page, setPage] = useState(0);
  const skipPageReset = useRef(false);

  /* Restore filters from the URL once on mount, then mirror every change
     back into it (replaceState — no history entry per keystroke). */
  const [urlReady, setUrlReady] = useState(false);

  useEffect(() => {
    // A bare /products (detail page's Back link, sidebar) falls back to the
    // last filters used this tab.
    let qs = window.location.search;
    if (!qs) {
      try {
        qs = sessionStorage.getItem(FILTERS_STORAGE_KEY) ?? "";
      } catch {}
    }
    const sp = new URLSearchParams(qs);
    setQuery(sp.get("q") ?? "");
    const st = sp.get("status");
    // "all" is how older links say both.
    if (st === "all") setStatusSel([]);
    else if (st === "archived") setStatusSel(["archived"]);
    setTrendSel(parseList(sp.get("trend"), TREND_OPTIONS));
    setMediaSel(parseList(sp.get("media"), ALL_MEDIA_KINDS));
    // "differs" is how older links say either site.
    const sy = sp.get("sync");
    setSyncSel(sy === "differs" ? [...SYNC_SITES] : [...parseList(sy, SYNC_SITES)]);
    const sk = sp.get("sort") as SortKey | null;
    if (sk && SORT_KEYS.includes(sk)) setSortKey(sk);
    if (sp.get("dir") === "desc") setSortDir("desc");
    const pg = Number.parseInt(sp.get("page") ?? "", 10);
    if (pg > 1) setPage(pg - 1);
    skipPageReset.current = true; // restoring the filters must not reset it
    setUrlReady(true);
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    const sp = new URLSearchParams();
    if (query) sp.set("q", query);
    if (status !== "current") sp.set("status", status);
    if (trendSel.size) sp.set("trend", [...trendSel].join(","));
    if (mediaSel.size) sp.set("media", [...mediaSel].join(","));
    if (syncSel.length) sp.set("sync", syncSel.length === SYNC_SITES.length ? "differs" : syncSel.join(","));
    if (sortKey !== "part") sp.set("sort", sortKey);
    if (sortDir !== "asc") sp.set("dir", sortDir);
    if (page > 0) sp.set("page", String(page + 1));
    const qs = sp.toString();
    try {
      sessionStorage.setItem(FILTERS_STORAGE_KEY, qs ? `?${qs}` : "");
    } catch {}
    const next = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
    if (next !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(window.history.state, "", next);
    }
  }, [urlReady, query, status, trendSel, mediaSel, syncSel, sortKey, sortDir, page]);

  /* Any change to what's listed, or its order, starts again at page 1. */
  useEffect(() => {
    if (!urlReady) return;
    if (skipPageReset.current) {
      skipPageReset.current = false;
      return;
    }
    setPage(0);
  }, [urlReady, query, status, trendSel, mediaSel, syncSel, sortKey, sortDir, brand]);

  /* Sales data for trend calculation */
  const [salesLookup, setSalesLookup] = useState<SalesLookup>({});

  /* Media kit completeness */
  const [mediaLookup, setMediaLookup] = useState<MediaLookup>({});

  /* When each product's copy or photos last changed (its own fields carry updated_at). */
  const [mediaUpdated, setMediaUpdated] = useState<Record<string, string>>({});

  /* MarketTime and Faire beside FMG. Read after the table is up: it asks both sites. */
  const [sync, setSync] = useState<SyncState>({ rows: null, down: {}, error: null });
  // Bumped after listings are put up or taken down, so the sites are read again.
  const [listingReads, setListingReads] = useState(0);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/marketplace/compare${listingReads > 0 ? "?fresh=1" : ""}`, { cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} });
        const json = (await res.json().catch(() => null)) as {
          rows?: CompareRow[];
          errors?: { site: "MarketTime" | "Faire"; error: string }[];
          error?: string;
        } | null;
        if (!res.ok || !json?.rows) throw new Error(json?.error ?? "MarketTime and Faire couldn't be read. Reload the page to try again.");
        const rows: SyncLookup = {};
        for (const r of json.rows) rows[r.sku.toUpperCase()] = { faire: r.faire, markettime: r.markettime };
        const down: SyncState["down"] = {};
        for (const e of json.errors ?? []) down[e.site === "Faire" ? "faire" : "markettime"] = e.error;
        if (live) setSync({ rows, down, error: null });
      } catch (e) {
        if (live) setSync({ rows: {}, down: {}, error: e instanceof Error ? e.message : "MarketTime and Faire couldn't be read. Reload the page to try again." });
      }
    })();
    return () => {
      live = false;
    };
  }, [listingReads]);

  const listingOf = (part: string, site: SiteKey): SiteListing | null => sync.rows?.[part.toUpperCase()]?.[site] ?? null;
  const updatedOf = (p: Product): string | undefined => {
    const own = (p as Product & { updated_at?: string | null }).updated_at ?? undefined;
    const media = mediaUpdated[p.part];
    return own && media ? (own > media ? own : media) : own ?? media;
  };

  /* ─── Data fetching ─── */

  async function load() {
    setLoading(true);
    const { data } = await supabase
      .from("inventory_products")
      .select("*")
      .order("display_name");
    setProducts(data ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  /* Load sales data for trend calculation (90-day windows) */
  useEffect(() => {
    async function loadTrends() {
      const now = new Date();

      // We need data going back far enough to determine "new" products
      // Fetch ~12 months to check for sales before the 180-day window
      const twelveMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 12, 1);
      const fromDate = twelveMonthsAgo.toISOString().slice(0, 10);

      // Date boundaries for 90-day windows
      const d90ago = new Date(now);
      d90ago.setDate(d90ago.getDate() - 90);
      const d180ago = new Date(now);
      d180ago.setDate(d180ago.getDate() - 180);

      const cutoff90 = d90ago.toISOString().slice(0, 10);
      const cutoff180 = d180ago.toISOString().slice(0, 10);

      const { data } = await supabase
        .from("sales_by_product_month_enriched")
        .select("productnum, month, units_fulfilled")
        .gte("month", fromDate)
        .order("month", { ascending: true });

      if (!data) return;

      const lookup: SalesLookup = {};
      data.forEach((r) => {
        const key = r.productnum;
        if (!lookup[key])
          lookup[key] = { recent90: 0, prior90: 0, hasSalesInLast180: false, hasSalesBefore180: false };

        const units = r.units_fulfilled ?? 0;
        const month = r.month; // "YYYY-MM-DD"

        if (month >= cutoff90) {
          lookup[key].recent90 += units;
          lookup[key].hasSalesInLast180 = true;
        } else if (month >= cutoff180) {
          lookup[key].prior90 += units;
          lookup[key].hasSalesInLast180 = true;
        } else {
          // Before the 180-day window
          if (units > 0) lookup[key].hasSalesBefore180 = true;
        }
      });

      setSalesLookup(lookup);
    }
    loadTrends();
  }, []);

  /* Load media kit completeness */
  useEffect(() => {
    async function loadMedia() {
      const [copyRes, assetsRes] = await Promise.all([
        supabase
          .from("media_kit_products")
          .select("part, short_description, long_description, benefits, updated_at"),
        // Every photo row, a page at a time: one request stops at 1,000.
        (async () => {
          type AssetRow = { part: string; asset_type: string; updated_at: string | null; uploaded_at: string | null };
          const all: AssetRow[] = [];
          for (let from = 0; from < 40_000; from += 1000) {
            const { data } = await supabase
              .from("media_kit_assets")
              .select("part, asset_type, updated_at, uploaded_at")
              .order("id", { ascending: true })
              .range(from, from + 999);
            all.push(...((data ?? []) as AssetRow[]));
            if ((data ?? []).length < 1000) break;
          }
          return { data: all };
        })(),
      ]);

      const lookup: MediaLookup = {};
      const updated: Record<string, string> = {};
      const stamp = (part: string, at: string | null | undefined) => {
        if (at && (!updated[part] || at > updated[part])) updated[part] = at;
      };

      (copyRes.data ?? []).forEach((r: { part: string; short_description: string | null; long_description: string | null; benefits: string | null; updated_at: string | null }) => {
        const hasCopy = !!(r.short_description || r.long_description || r.benefits);
        if (!lookup[r.part]) lookup[r.part] = { hasCopy: false, assetTypes: new Set() };
        lookup[r.part].hasCopy = hasCopy;
        stamp(r.part, r.updated_at);
      });

      assetsRes.data.forEach((r) => {
        if (!lookup[r.part]) lookup[r.part] = { hasCopy: false, assetTypes: new Set() };
        lookup[r.part].assetTypes.add(r.asset_type);
        stamp(r.part, r.updated_at);
        stamp(r.part, r.uploaded_at);
      });

      setMediaLookup(lookup);
      setMediaUpdated(updated);
    }
    loadMedia();
  }, []);

  /* ─── Toggle forecast ─── */

  async function toggleForecast(part: string, value: boolean) {
    if (!canEdit) return;
    // Archiving also drops the product to Draft so it leaves the storefronts.
    // (A DB trigger enforces the same rule for every other write path.)
    const patch: Partial<Product> = value
      ? { is_forecasted: true }
      : { is_forecasted: false, storefront_channel: "off" };
    setProducts((prev) =>
      prev.map((p) => (p.part === part ? { ...p, ...patch } : p))
    );
    await supabase
      .from("inventory_products")
      .update(patch)
      .eq("part", part);
  }

  /* ─── Trend per product ─── */

  function getTrend(part: string): Trend {
    const s = salesLookup[part];
    if (!s) return "unknown";
    return computeTrend(s.recent90, s.prior90, s.hasSalesInLast180, s.hasSalesBefore180);
  }

  /* ─── Sort handler ─── */

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  /* ─── Brand-scoped product list (basis for pill counts) ─── */

  const brandScoped = useMemo(
    () => products.filter((p) => brand === "all" || p.brand === brand),
    [products, brand],
  );

  /* ─── Cross-filter helper ─────────────────────────────────────────────
     Each pill count needs to reflect the rows that *would* show if you
     clicked it — that means applying every other active filter except the
     one you're computing the count for. `passesFilters(p, except)` returns
     true if a product matches all filters minus the named dimension. */

  const passesFilters = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (
      p: Product,
      except: "status" | "trend" | "needsMedia" | null,
    ): boolean => {
      // Like search, the sync choice applies to every count.
      if (syncSel.length) {
        const off = (site: SiteKey) => (listingOf(p.part, site)?.differences ?? 0) > 0;
        if (!syncSel.some(off)) return false;
      }
      // Search always applies (it's not one of the pill dimensions).
      if (q) {
        const matches =
          p.part.toLowerCase().includes(q) ||
          p.display_name?.toLowerCase().includes(q) ||
          p.fragrance?.toLowerCase().includes(q) ||
          p.part_type?.toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (except !== "status") {
        if (status === "current" && !p.is_forecasted) return false;
        if (status === "archived" && p.is_forecasted) return false;
      }
      if (except !== "trend" && trendSel.size > 0) {
        if (!trendSel.has(getTrend(p.part))) return false;
      }
      if (except !== "needsMedia" && mediaSel.size > 0) {
        if (!missingAny(mediaLookup[p.part], mediaSel)) return false;
      }
      return true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status, trendSel, mediaSel, syncSel, sync, salesLookup, mediaLookup]);

  /* ─── Pill counts (cross-filtered) ───────────────────────────────────
     Each pill's count = how many rows would show if you clicked it,
     respecting every other active filter. */

  const counts = useMemo(() => {
    // Status pills: hold trend/needsMedia/search constant, vary status.
    const statusPool = brandScoped.filter((p) =>
      passesFilters(p, "status"),
    );
    const current = statusPool.filter((p) => p.is_forecasted).length;
    const archived = statusPool.length - current;

    // Trend pills: hold status/needsMedia/search constant, vary trend.
    const trendPool = brandScoped.filter((p) => passesFilters(p, "trend"));
    const trend: Record<TrendFilter, number> = {
      all: trendPool.length,
      growing: 0,
      declining: 0,
      stable: 0,
      new: 0,
      unknown: 0,
    };
    for (const p of trendPool) {
      const t = getTrend(p.part);
      if (t in trend) trend[t as TrendFilter]++;
    }

    // Needs media: hold status/trend/search constant, count per missing kind.
    const mediaPool = brandScoped.filter((p) => passesFilters(p, "needsMedia"));
    const media = { any: 0 } as Record<MediaKind | "any", number>;
    for (const { kind } of MEDIA_KINDS) media[kind] = 0;
    for (const p of mediaPool) {
      const s = mediaLookup[p.part];
      let any = false;
      for (const { kind } of MEDIA_KINDS) {
        if (isMissing(s, kind)) {
          media[kind]++;
          any = true;
        }
      }
      if (any) media.any++;
    }

    return {
      current,
      archived,
      all: statusPool.length,
      trend,
      media,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandScoped, passesFilters, mediaLookup, salesLookup]);

  /* ─── Filtering & Sorting ─── */

  const filtered = useMemo(() => {
    let result = brandScoped.filter((p) => passesFilters(p, null));

    result = [...result].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "part":
          cmp = a.part.localeCompare(b.part);
          break;
        case "display_name":
          cmp = (a.display_name ?? "").localeCompare(b.display_name ?? "");
          break;
        case "brand":
          cmp = a.brand.localeCompare(b.brand);
          break;
        case "fragrance":
          cmp = (a.fragrance ?? "").localeCompare(b.fragrance ?? "");
          break;
        case "size":
          cmp = (a.size ?? "").localeCompare(b.size ?? "");
          break;
        case "product_type":
          cmp = (a.product_type ?? "").localeCompare(b.product_type ?? "");
          break;
        case "trend": {
          const tA = TREND_CONFIG[getTrend(a.part)].rank;
          const tB = TREND_CONFIG[getTrend(b.part)].rank;
          cmp = tA - tB;
          break;
        }
        case "forecast":
          cmp = (a.is_forecasted ? 0 : 1) - (b.is_forecasted ? 0 : 1);
          break;
        case "media": {
          const scoreA = ALL_MEDIA_KINDS.filter((k) => !isMissing(mediaLookup[a.part], k)).length;
          const scoreB = ALL_MEDIA_KINDS.filter((k) => !isMissing(mediaLookup[b.part], k)).length;
          cmp = scoreA - scoreB;
          break;
        }
        case "updated":
          cmp = (updatedOf(a) ?? "").localeCompare(updatedOf(b) ?? "");
          break;
        case "faire":
        case "markettime":
          cmp = syncRank(listingOf(a.part, sortKey)) - syncRank(listingOf(b.part, sortKey)) || a.part.localeCompare(b.part);
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandScoped, query, status, trendSel, mediaSel, syncSel, sync, mediaUpdated, salesLookup, sortKey, sortDir, mediaLookup]);

  /* ─── Pagination ─── */

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  // Clamped for display only: while data is still loading the list is short,
  // and a restored page must survive until the rows arrive.
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = useMemo(
    () => filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE),
    [filtered, currentPage],
  );

  /* ─── Selection ─── */

  // Only rows the filters still show count, so nothing out of sight is changed.
  const chosen = useMemo(() => filtered.filter((p) => selected.has(p.part)), [filtered, selected]);
  const pageTicked = pageRows.length > 0 && pageRows.every((p) => selected.has(p.part));

  function tick(part: string, range: boolean) {
    const parts = pageRows.map((p) => p.part);
    const a = range && lastTick.current ? parts.indexOf(lastTick.current) : -1;
    const b = parts.indexOf(part);
    const span = a >= 0 ? parts.slice(Math.min(a, b), Math.max(a, b) + 1) : [part];
    const on = !selected.has(part);
    setSelected((cur) => {
      const next = new Set(cur);
      span.forEach((x) => (on ? next.add(x) : next.delete(x)));
      return next;
    });
    lastTick.current = part;
  }

  async function setArchived(list: Product[], archived: boolean) {
    setWorking(true);
    setBulkNote(null);
    // The same change the Forecast column makes: archived also means off our stores.
    const patch: Partial<Product> = archived ? { is_forecasted: false, storefront_channel: "off" } : { is_forecasted: true };
    const parts = list.map((p) => p.part);
    const saved: string[] = [];
    let failed: string | null = null;
    for (let i = 0; i < parts.length && !failed; i += 100) {
      const chunk = parts.slice(i, i + 100);
      const { error } = await supabase.from("inventory_products").update(patch).in("part", chunk);
      if (error) failed = error.message;
      else saved.push(...chunk);
    }
    setProducts((prev) => prev.map((p) => (saved.includes(p.part) ? { ...p, ...patch } : p)));
    setWorking(false);
    setArchiving(null);
    setSelected((cur) => new Set([...cur].filter((x) => !saved.includes(x))));
    const n = (x: number) => `${x} ${x === 1 ? "product" : "products"}`;
    setBulkNote(
      failed
        ? { tone: "error", text: `${saved.length ? `${n(saved.length)} saved, but the rest weren't` : "Nothing was saved"}: ${failed}` }
        : { tone: "ok", text: `${n(saved.length)} ${archived ? "archived" : "restored"}.` },
    );
  }

  async function saveChannel(part: string, channel: NonNullable<Product["storefront_channel"]>) {
    const { error } = await supabase.from("inventory_products").update({ storefront_channel: channel }).eq("part", part);
    if (error) throw new Error(error.message);
    setProducts((prev) => prev.map((p) => (p.part === part ? { ...p, storefront_channel: channel } : p)));
  }

  async function download(parts: string[]) {
    setWorking(true);
    setBulkNote(null);
    try {
      await downloadProductSheet(parts);
    } catch (e) {
      setBulkNote({ tone: "error", text: e instanceof Error ? e.message : "The file couldn't be downloaded. Please try again." });
    } finally {
      setWorking(false);
    }
  }

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  /** What can be done with these products: the same list in the bar and the right-click menu. */
  function actionsFor(list: Product[]) {
    const current = list.filter((p) => p.is_forecasted);
    const archived = list.filter((p) => !p.is_forecasted);
    const atMost = (n: number, what: string, run: () => void) => () =>
      list.length > n ? setBulkNote({ tone: "error", text: `${what} up to ${n} products at a time. You have ${list.length} selected.` }) : run();
    return [
      ...(canEdit
        ? [
            { key: "copy", label: "Copy…", icon: Copy, run: atMost(100, "Copy", () => setCopying(list)) },
            { key: "live", label: "Publish / take down…", icon: Globe, run: atMost(50, "Publish", () => setPublishing(list)) },
          ]
        : []),
      { key: "download", label: "Download details", icon: Download, run: () => void download(list.map((p) => p.part)) },
      ...(canEdit && current.length
        ? [{ key: "archive", label: archived.length ? `Archive ${current.length}` : "Archive", icon: Archive, run: () => setArchiving(current) }]
        : []),
      ...(canEdit && archived.length
        ? [{ key: "restore", label: current.length ? `Restore ${archived.length}` : "Restore", icon: PackageCheck, run: () => void setArchived(archived, false) }]
        : []),
    ];
  }

  const nameOf = (p: Product) => [p.display_name, p.size, p.fragrance].filter(Boolean).join(", ");

  /* ─── Column definitions ─── */

  const COLUMNS: { key: SortKey | "amazon" | "sassy" | "ni"; label: string; align?: "center"; title?: string; fixed?: true }[] = [
    { key: "part", label: "SKU" },
    { key: "display_name", label: "Name" },
    { key: "brand", label: "Brand" },
    { key: "fragrance", label: "Fragrance" },
    { key: "size", label: "Size" },
    { key: "product_type", label: "Type" },
    { key: "trend", label: "Trend", align: "center" },
    { key: "media", label: "Media", align: "center" },
    { key: "updated", label: "Updated", title: "When the product, its copy or its photos last changed in FMG" },
    { key: "faire", label: "Faire", align: "center", title: "Does the Faire listing match FMG?" },
    { key: "markettime", label: "MT", align: "center", title: "Does the MarketTime listing match FMG?" },
    { key: "amazon", label: "Amazon", align: "center", title: "Coming soon", fixed: true },
    { key: "sassy", label: "Sassy", align: "center", title: "The Sassy store reads FMG directly, so it always matches", fixed: true },
    { key: "ni", label: "NI", align: "center", title: "The Natural Inspirations store reads FMG directly, so it always matches", fixed: true },
    { key: "forecast", label: "Forecast", align: "center" },
  ];

  /* Default brand for the create modal: respects the active brand filter, falls
     back to NI when "all". */
  const defaultBrandForCreate: Brand = brand === "all" ? "NI" : brand;

  /* ─── Render ─── */

  return (
    <div className="px-4 md:px-8 py-4 md:py-5 space-y-3">
      <PageMeta title="Products" description="Every SKU with status, sales trend, and media coverage." />
      <ProductsViewTabs active="all" />
      {/* Single-row toolbar — filters + new product on one line */}
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Search */}
        <div className="group relative min-w-[240px] max-w-[460px] flex-1">
          <Search
            size={14}
            className="absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle pointer-events-none transition-[transform,color] duration-300 group-focus-within:scale-110 group-focus-within:-rotate-12 group-focus-within:text-brand-600 motion-reduce:transition-none"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search SKU, name, fragrance…"
            className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
          />
        </div>

        {/* Status: tick one to narrow, both (or neither) for every product */}
        <MultiSelectFilter
          selected={statusSel}
          onChange={(v) => setStatusSel(STATUS_KEYS.filter((k) => v.includes(k)))}
          options={[
            { value: "current", label: `Current (${counts.current})` },
            { value: "archived", label: `Archived (${counts.archived})` },
          ]}
          placeholder={`Current and archived (${counts.all})`}
          searchPlaceholder="Type a status…"
          noun="statuses"
          title="Filter by product status"
          icon={<CircleDot size={15} className="icon-dot shrink-0" />}
        />

        {/* Trend */}
        <MultiSelectFilter
          selected={[...trendSel]}
          onChange={(v) => setTrendSel(new Set(TREND_OPTIONS.filter((t) => v.includes(t))))}
          options={TREND_OPTIONS.map((t) => ({ value: t, label: `${TREND_CONFIG[t].label} (${counts.trend[t]})` }))}
          placeholder="All trends"
          searchPlaceholder="Type a trend…"
          noun="trends"
          title="Filter by trend"
          icon={<TrendingUp size={15} className="icon-trend shrink-0" />}
        />

        {/* Needs media: products missing ANY of the ticked kinds */}
        <MultiSelectFilter
          selected={[...mediaSel]}
          onChange={(v) => setMediaSel(new Set(ALL_MEDIA_KINDS.filter((k) => v.includes(k))))}
          options={MEDIA_KINDS.map((m) => ({ value: m.kind, label: `Missing ${m.label.toLowerCase()} (${counts.media[m.kind]})` }))}
          placeholder="Needs media"
          searchPlaceholder="Type what's missing…"
          noun="missing"
          allLabel={`Missing anything (${counts.media.any})`}
          title="Show products missing specific media"
          icon={<ImageIcon size={15} className="icon-image shrink-0" />}
        />

        {/* MarketTime / Faire listings that differ from FMG */}
        <MultiSelectFilter
          selected={syncSel}
          onChange={(v) => setSyncSel(SYNC_SITES.filter((k) => v.includes(k)))}
          options={[
            { value: "faire", label: "Differs on Faire" },
            { value: "markettime", label: "Differs on MarketTime" },
          ]}
          placeholder="All sync states"
          searchPlaceholder="Type a site…"
          noun="sites differ"
          allLabel="Differs on any site"
          title="Show products whose MarketTime or Faire listing differs from FMG"
          icon={<ArrowLeftRight size={15} className="icon-swap shrink-0" />}
        />

        {statusSel.join() !== "current" || trendSel.size || mediaSel.size || syncSel.length || query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setStatusSel(["current"]);
              setTrendSel(new Set());
              setMediaSel(new Set());
              setSyncSel([]);
            }}
            className="group inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
          >
            <RotateCcw size={12} className="transition-transform duration-500 group-hover:-rotate-180 motion-reduce:transition-none" />
            Reset filters
          </button>
        ) : null}

        {/* Add product (pushed right) */}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {canEdit ? null : <ViewOnlyBadge />}
          <button
            hidden={!canEdit}
            onClick={downloadTemplate}
            disabled={gettingTemplate}
            title="An Excel file to fill in, one row per product. Attach it to Sage to add them."
            className="glass-btn"
          >
            {gettingTemplate ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />}
            Excel template
          </button>
          <button
            hidden={!canEdit}
            onClick={() => setCreateOpen(true)}
            className="glass-btn glass-btn-primary"
          >
            <Plus size={16} className="icon-turn" />
            New product
          </button>
        </div>
      </div>

      {templateError ? (
        <div role="alert" className="rounded-xl border border-warning/20 bg-warning-soft px-4 py-2.5 text-sm text-warning">{templateError}</div>
      ) : null}
      {sync.error ? (
        <div className="rounded-xl border border-warning/20 bg-warning-soft px-4 py-2.5 text-sm text-warning">{sync.error}</div>
      ) : null}

      {bulkNote ? (
        <div
          role="status"
          className={clsx(
            "flex items-center justify-between gap-3 rounded-xl border px-4 py-2 text-sm",
            bulkNote.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700",
          )}
        >
          {bulkNote.text}
          <button type="button" onClick={() => setBulkNote(null)} aria-label="Dismiss" className="opacity-60 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      ) : null}

      {chosen.length > 0 ? (
        <div
          role="toolbar"
          aria-label="Actions for the selected products"
          className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-brand-900/10 bg-white px-3 py-2 shadow-md"
        >
          <span className="mr-1 text-sm font-medium text-gray-900">{chosen.length} selected</span>
          {chosen.length < filtered.length ? (
            <button type="button" onClick={() => setSelected(new Set(filtered.map((p) => p.part)))} className="text-xs font-medium text-gray-600 underline hover:text-gray-900">
              Select all {filtered.length}
            </button>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {actionsFor(chosen).map((a) => (
              <button key={a.key} type="button" onClick={a.run} disabled={working} className="glass-btn">
                <a.icon size={15} />
                {a.label}
              </button>
            ))}
            <button type="button" onClick={() => setSelected(new Set())} className="px-2 text-xs font-medium text-gray-600 hover:text-gray-900">
              Clear
            </button>
          </div>
        </div>
      ) : null}

      {/* Table */}
      <div className="glass-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="glass-table-head text-[10px] uppercase tracking-wider text-ink-muted">
              <th className="w-9 py-2.5 pl-3">
                <input
                  type="checkbox"
                  aria-label="Select every product on this page"
                  checked={pageTicked}
                  onChange={() =>
                    setSelected((cur) => {
                      const next = new Set(cur);
                      pageRows.forEach((p) => (pageTicked ? next.delete(p.part) : next.add(p.part)));
                      return next;
                    })
                  }
                  className="block h-4 w-4 cursor-pointer rounded border-gray-300"
                />
              </th>
              {COLUMNS.map((col) => (
                <th
                  key={col.key}
                  title={col.title}
                  onClick={col.fixed ? undefined : () => handleSort(col.key as SortKey)}
                  className={clsx(
                    "px-3 py-2.5 font-semibold select-none whitespace-nowrap",
                    !col.fixed && "cursor-pointer hover:text-ink transition-colors group",
                    col.align === "center" ? "text-center" : "text-left"
                  )}
                >
                  <span className="inline-flex items-center gap-1">
                    {col.label}
                    {col.fixed ? null : (
                      <SortIcon
                        active={sortKey === col.key}
                        dir={sortKey === col.key ? sortDir : undefined}
                      />
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>

          {loading && <TableSkeleton cols={COLUMNS.length + 1} />}
          <tbody className="glass-rows">
            {pageRows.map((p) => {
              const trend = getTrend(p.part);
              const cfg = TREND_CONFIG[trend];
              const TrendIcon = cfg.icon;
              const brandStyle = brandBadgeStyle(
                byBrand[p.brand]?.primary_color,
              );
              const brandLabel =
                byBrand[p.brand]?.display_name?.trim() || p.brand;

              return (
                <tr
                  key={p.part}
                  className={clsx(
                    "transition-colors hover:bg-white/60 cursor-pointer",
                    selected.has(p.part) && "bg-brand-50/70",
                  )}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    // On a ticked row the menu is for everything ticked.
                    setMenu({ x: e.clientX, y: e.clientY, parts: selected.has(p.part) ? chosen.map((c) => c.part) : [p.part] });
                  }}
                  onClick={() =>
                    router.push(
                      `/products/${encodeURIComponent(p.part)}`
                    )
                  }
                >
                  <td className="py-2.5 pl-3" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${p.part}`}
                      checked={selected.has(p.part)}
                      onChange={(e) => tick(p.part, (e.nativeEvent as MouseEvent).shiftKey === true)}
                      className="block h-4 w-4 cursor-pointer rounded border-gray-300"
                    />
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-gray-600 whitespace-nowrap">
                    {p.part}
                  </td>
                  <td className="px-3 py-2.5 font-medium text-gray-900 max-w-[220px] truncate">
                    {p.display_name}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium"
                      style={brandStyle}
                      title={brandLabel}
                    >
                      {p.brand}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-gray-600 whitespace-nowrap">
                    {p.fragrance || "—"}
                  </td>
                  <td className="px-3 py-2.5 text-gray-600 whitespace-nowrap">
                    {p.size || "—"}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex rounded-md bg-brand-900/6 px-2 py-0.5 text-xs font-medium text-ink-secondary">
                      {p.product_type}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {trend !== "unknown" ? (
                      <span
                        className={clsx(
                          "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium",
                          cfg.bg,
                          cfg.color
                        )}
                      >
                        <TrendIcon size={12} />
                        {cfg.label}
                      </span>
                    ) : (
                      <span className="text-gray-300 text-xs">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <MediaBadge status={mediaLookup[p.part]} />
                  </td>
                  <td
                    className="px-3 py-2.5 whitespace-nowrap tabular-nums text-gray-600"
                    title={updatedOf(p) ? new Date(updatedOf(p)!).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : undefined}
                  >
                    {dayLabel(updatedOf(p))}
                  </td>
                  {(["faire", "markettime"] as const).map((site) => (
                    <td key={site} className="px-3 py-2.5 text-center">
                      <SyncBadge site={site} loading={!sync.rows} down={sync.down[site] ?? sync.error} listing={listingOf(p.part, site)} />
                    </td>
                  ))}
                  <td className="px-3 py-2.5 text-center">
                    <span className="text-[11px] text-gray-400" title="Amazon matching is coming soon">
                      Soon
                    </span>
                  </td>
                  {(["Sassy", "NI"] as const).map((store) => (
                    <td key={store} className="px-3 py-2.5 text-center">
                      <StoreBadge store={store} product={p} />
                    </td>
                  ))}
                  <td
                    className="px-3 py-2.5 text-center"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      disabled={!canEdit}
                      onClick={() =>
                        toggleForecast(p.part, !p.is_forecasted)
                      }
                      className={clsx(
                        "inline-flex items-center justify-center rounded-md p-1 transition",
                        p.is_forecasted
                          ? "text-green-600 hover:bg-green-50"
                          : "text-gray-300 hover:bg-gray-100 hover:text-gray-500"
                      )}
                      title={
                        p.is_forecasted
                          ? "Remove from forecast"
                          : "Add to forecast"
                      }
                    >
                      {p.is_forecasted ? (
                        <PackageCheck size={16} />
                      ) : (
                        <Archive size={16} />
                      )}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {!loading && filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="rounded-full bg-white/70 p-3 mb-3">
              <Search size={18} className="text-gray-400" />
            </div>
            <p className="text-sm font-medium text-gray-900">
              No products found
            </p>
            <p className="mt-1 text-sm text-gray-500 max-w-sm">
              {query || trendSel.size > 0 || mediaSel.size > 0
                ? "Try adjusting your search or filters."
                : "Add your first product to get started."}
            </p>
          </div>
        )}
      </div>

      {!loading && filtered.length > 0 && (
        <Pager
          page={currentPage}
          pageCount={pageCount}
          total={filtered.length}
          pageSize={PAGE_SIZE}
          onPage={(p) => {
            setPage(p);
            window.scrollTo({ top: 0 });
          }}
          summary={filtered.length < counts.all ? `${counts.all} products in all` : undefined}
        />
      )}

      <CreateProductModal
        open={createOpen}
        defaultBrand={defaultBrandForCreate}
        onClose={() => setCreateOpen(false)}
        onCreated={load}
      />

      {menu ? (
        <div
          role="menu"
          style={{ left: Math.max(8, Math.min(menu.x, window.innerWidth - 232)), top: Math.max(8, Math.min(menu.y, window.innerHeight - 260)) }}
          className="fixed z-50 w-56 rounded-xl border border-brand-900/10 bg-white py-1 shadow-xl"
        >
          <p className="truncate px-3 py-1.5 text-xs text-gray-500">{menu.parts.length > 1 ? `${menu.parts.length} products` : menu.parts[0]}</p>
          {menu.parts.length === 1 ? (
            <a
              role="menuitem"
              href={`/products/${encodeURIComponent(menu.parts[0])}`}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-gray-800 hover:bg-brand-50"
            >
              <ExternalLink size={15} className="text-gray-500" />
              Open in a new tab
            </a>
          ) : null}
          {actionsFor(products.filter((p) => menu.parts.includes(p.part))).map((a) => (
            <button key={a.key} type="button" role="menuitem" disabled={working} onClick={a.run} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-gray-800 hover:bg-brand-50">
              <a.icon size={15} className="text-gray-500" />
              {a.label}
            </button>
          ))}
        </div>
      ) : null}

      {copying ? (
        <CopyProductsModal
          products={copying.map((p) => ({ part: p.part, name: nameOf(p) }))}
          onClose={() => setCopying(null)}
          onCreated={load}
          onMoreDetails={() => {
            setDuplicating(copying[0]);
            setCopying(null);
          }}
        />
      ) : null}
      {duplicating ? <DuplicateProductModal from={duplicating.part} fromName={nameOf(duplicating)} onClose={() => setDuplicating(null)} /> : null}
      {publishing ? (
        <PublishModal
          products={publishing.map((p) => ({ part: p.part, name: nameOf(p), brand: p.brand, channel: p.storefront_channel ?? "off", archived: !p.is_forecasted }))}
          saveChannel={saveChannel}
          onClose={() => setPublishing(null)}
          onChanged={() => setListingReads((n) => n + 1)}
        />
      ) : null}
      {archiving ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={working ? undefined : () => setArchiving(null)} />
          <div role="alertdialog" aria-modal="true" aria-labelledby="archive-title" className="relative w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-xl">
            <h2 id="archive-title" className="text-base font-semibold text-gray-900">
              Archive {archiving.length === 1 ? archiving[0].part : `${archiving.length} products`}?
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              This takes {archiving.length === 1 ? "it" : "them"} off the Sassy and Natural Inspirations stores and out of the forecast. You can restore later, but you&apos;ll
              need to publish again. MarketTime and Faire listings stay up: take those down with &ldquo;Publish / take down&rdquo;.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setArchiving(null)} disabled={working} className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void setArchived(archiving, true)}
                disabled={working}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-40"
              >
                {working ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />}
                Archive
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ─── Sort icon ─── */

function SortIcon({
  active,
  dir,
}: {
  active: boolean;
  dir?: SortDir;
}) {
  if (!active) {
    return (
      <ChevronsUpDown
        size={12}
        className="text-gray-300 opacity-0 group-hover:opacity-100 transition-opacity"
      />
    );
  }
  return dir === "asc" ? (
    <ChevronUp size={12} className="text-gray-600" />
  ) : (
    <ChevronDown size={12} className="text-gray-600" />
  );
}

/* ─── Sync badges ─── */

/** One product on MarketTime or Faire: matches FMG, differs, or isn't listed. */
function SyncBadge({ site, loading, down, listing }: { site: SiteKey; loading: boolean; down?: string | null; listing: SiteListing | null }) {
  const name = SITE_NAME[site];
  if (loading) return <span className="inline-block h-3 w-10 animate-pulse rounded bg-brand-900/8" title={`Reading ${name}…`} />;
  if (down) {
    return (
      <span className="text-[11px] text-gray-400" title={`${name} couldn't be read: ${down}`}>
        ?
      </span>
    );
  }
  if (!listing) {
    return (
      <span className="text-xs text-gray-300" title={`Not listed on ${name}`}>
        —
      </span>
    );
  }
  if (listing.differences === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-green-50 px-2 py-0.5 text-[11px] font-medium text-green-600" title={`${name} matches FMG`}>
        <Check size={11} /> Match
      </span>
    );
  }
  const fields = listing.checks.filter((c) => c.state === "different" || c.state === "missing").map((c) => c.label.replace(/ \(vs our case pack\)/, ""));
  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-600"
      title={`${name} differs from FMG: ${fields.join(", ")}`}
    >
      {listing.differences} differ
    </span>
  );
}

/** Our own stores read FMG directly, so a product that's on one always matches. */
function StoreBadge({ store, product }: { store: "Sassy" | "NI"; product: Product }) {
  const name = store === "NI" ? "Natural Inspirations" : "Sassy";
  if (product.brand !== store) {
    return (
      <span className="text-xs text-gray-300" title={`Not a ${name} product`}>
        —
      </span>
    );
  }
  const channel = (product as Product & { storefront_channel?: string | null }).storefront_channel ?? "off";
  if (channel === "off") {
    return (
      <span className="inline-flex rounded-md bg-brand-900/6 px-2 py-0.5 text-[11px] font-medium text-ink-muted" title={`Not shown on the ${name} store`}>
        Off
      </span>
    );
  }
  const who = channel === "both" ? "shoppers and wholesale" : channel === "d2c" ? "shoppers only" : "wholesale only";
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md bg-green-50 px-2 py-0.5 text-[11px] font-medium text-green-600"
      title={`On the ${name} store for ${who}. The store reads FMG directly, so it always matches.`}
    >
      <Check size={11} /> Match
    </span>
  );
}

/* ─── Media badge ─── */

function MediaBadge({ status }: { status?: MediaStatus }) {
  if (!status || (!status.hasCopy && status.assetTypes.size === 0)) {
    return (
      <span className="inline-flex items-center rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-600">
        Missing
      </span>
    );
  }

  // Name what's missing — copy, then each required photo ("Other" is
  // optional) — rather than a bare "Photos".
  const missing: string[] = [];
  if (!status.hasCopy) missing.push("Copy");
  const missingPhotos = MEDIA_KINDS.filter(
    (m) => (REQUIRED_PHOTO_TAGS as string[]).includes(m.kind) && isMissing(status, m.kind),
  );
  if (missingPhotos.length === REQUIRED_PHOTO_TAGS.length) missing.push("All photos");
  else missing.push(...missingPhotos.map((m) => (m.kind === "ingredients" ? "Ingredients" : m.label)));

  if (missing.length === 0) {
    return (
      <span className="inline-flex items-center rounded-md bg-green-50 px-2 py-0.5 text-[11px] font-medium text-green-600">
        Complete
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-600"
      title={`Missing: ${missing.join(", ")}`}
    >
      {missing.join(" · ")}
    </span>
  );
}
