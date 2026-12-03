"use client";

import Link from "next/link";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { PinOff } from "lucide-react";
import { reportsApi } from "@/lib/reports/client";
import type { PinnedTile } from "@/lib/reports/pins";
import { KpiTile, WidgetBody } from "@/components/reports/WidgetView";

/* Report tiles this person pinned to their own dashboard (from a report's tile
   menu → "Pin to my dashboard"). Live, from the published report, for the
   report's saved period. Shows nothing until something is pinned. */

export default function PinnedTiles() {
  const [tiles, setTiles] = useState<PinnedTile[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    reportsApi<{ ready: boolean; tiles: PinnedTile[] }>("/api/reports/pins")
      .then((out) => live && setTiles(out.tiles))
      .catch(() => live && setTiles([])); // People without Reports access just don't get the section.
    return () => {
      live = false;
    };
  }, []);

  async function unpin(t: PinnedTile) {
    setError(null);
    const before = tiles;
    setTiles((list) => (list ?? []).filter((x) => x.pin_id !== t.pin_id));
    try {
      await reportsApi("/api/reports/pins", { method: "DELETE", body: { report_id: t.report_id, widget_id: t.widget.id } });
    } catch (e) {
      setTiles(before);
      setError(e instanceof Error ? e.message : "Couldn't unpin that tile. Try again.");
    }
  }

  if (!tiles?.length) return null;

  const source = (t: PinnedTile) => (
    <div className="mt-2 flex items-center justify-between gap-2 text-xs text-ink-muted">
      <Link href={`/reports/${t.report_id}`} className="min-w-0 truncate hover:text-brand-700 hover:underline">
        {t.report_title} · {t.period_label}
      </Link>
      <button
        onClick={() => void unpin(t)}
        title="Unpin from my dashboard"
        aria-label={`Unpin ${t.widget.title}`}
        className="shrink-0 rounded p-1 text-ink-muted opacity-0 transition hover:bg-surface-sunken hover:text-ink group-hover:opacity-100 focus:opacity-100"
      >
        <PinOff className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  const kpis = tiles.filter((t) => t.widget.type === "kpi");
  const blocks = tiles.filter((t) => t.widget.type !== "kpi");

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold text-ink">Pinned from reports</h2>
        <Link href="/reports" className="text-xs text-ink-muted hover:text-brand-700 hover:underline">
          All reports
        </Link>
      </div>
      {error && <p className="text-sm text-critical">{error}</p>}
      {kpis.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {kpis.map((t) => (
            <div key={t.pin_id} className="group flex flex-col">
              <div className="flex-1">
                <KpiTile w={t.widget} r={t.result} />
              </div>
              {source(t)}
            </div>
          ))}
        </div>
      )}
      {blocks.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {blocks.map((t) => (
            <section
              key={t.pin_id}
              className={clsx("group min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-card", t.widget.size !== "half" && "lg:col-span-2")}
            >
              <h3 className="mb-3 text-sm font-semibold text-ink">{t.widget.title}</h3>
              <WidgetBody w={t.widget} r={t.result} />
              {source(t)}
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
