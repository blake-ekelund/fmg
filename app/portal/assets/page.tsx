"use client";

import { CardGridSkeleton } from "@/components/Skeletons";
import { useEffect, useMemo, useState } from "react";
import { Boxes, ChevronDown, Download, ImageIcon, Package, Sparkles } from "@/components/portal/icons";
import { portalGet, type PortalAsset } from "@/components/portal/api";

type Filter = "all" | "photo" | "product" | "brand";

/** Cards rendered per batch — there are 1,000+ product photos. */
const BATCH = 60;

export default function PortalAssets() {
  const [assets, setAssets] = useState<PortalAsset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [visible, setVisible] = useState(BATCH);

  useEffect(() => {
    portalGet<{ assets: PortalAsset[] }>("/api/portal/assets")
      .then((d) => setAssets(d.assets))
      .catch((e) => setError(e.message));
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (assets ?? []).filter(
      (a) =>
        (filter === "all" || a.kind === filter) &&
        (!q || `${a.title} ${a.description ?? ""}`.toLowerCase().includes(q)),
    );
  }, [assets, filter, query]);

  if (error) {
    return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Brand assets</h1>
        <p className="mt-1 text-sm text-gray-500">Approved imagery you can use in your selling. Links expire after 1 hour.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(["all", "photo", "product", "brand"] as Filter[]).map((f) => (
            <button
              key={f}
              onClick={() => {
                setFilter(f);
                setVisible(BATCH);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium capitalize transition ${
                filter === f ? "bg-gray-900 text-white" : "bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50"
              }`}
            >
              {f === "photo" ? <ImageIcon size={13} /> : f === "product" ? <Package size={13} /> : f === "brand" ? <Sparkles size={13} /> : <Boxes size={13} />}
              {f === "photo"
                ? "Marketing photos"
                : f === "product"
                  ? "Product imagery"
                  : f === "brand"
                    ? "Brand images"
                    : "All"}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setVisible(BATCH);
          }}
          placeholder="Search — e.g. Sea Salt, Body Butter"
          className="w-full rounded-full border border-gray-200 bg-white px-4 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-gray-300 sm:ml-auto sm:w-72"
        />
      </div>

      {!assets ? (
        <CardGridSkeleton count={8} cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" aspect="aspect-square" />
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 p-12 text-center text-sm text-gray-400">
          {query.trim() ? "Nothing matches that search." : "No assets available yet."}
        </div>
      ) : (
        <>
          <div key={filter} className="portal-filter-in grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {shown.slice(0, visible).map((a) => (
              <div key={a.id} className="group overflow-hidden rounded-2xl border border-gray-200 bg-white">
                <div className="relative aspect-square bg-gray-50">
                  {a.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.url} alt={a.title} className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-gray-300">
                      <ImageIcon className="h-8 w-8" />
                    </div>
                  )}
                  {a.url && (
                    <a
                      href={a.url}
                      download={a.fileName ?? true}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/30 group-hover:opacity-100"
                    >
                      <span className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-900 shadow">
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </span>
                    </a>
                  )}
                </div>
                <div className="p-3">
                  <div className="truncate text-xs font-medium text-gray-900" title={a.title}>
                    {a.title}
                  </div>
                  {a.description && <div className="mt-0.5 line-clamp-2 text-xs text-gray-400">{a.description}</div>}
                </div>
              </div>
            ))}
          </div>
          {shown.length > visible && (
            <div className="flex flex-col items-center gap-1.5 pt-2">
              <button
                onClick={() => setVisible((v) => v + BATCH * 2)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-sm font-medium text-gray-800 ring-1 ring-gray-200 hover:bg-gray-50"
              >
                <ChevronDown size={15} data-icon="more" />
                Show more
              </button>
              <span className="text-xs text-gray-400 tabular-nums">
                Showing {visible} of {shown.length}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
