/**
 * Loading placeholders shaped like what's coming, used instead of a spinner
 * wherever a page or a section waits on its data. Pick the one closest to the
 * real layout so nothing jumps when the data lands:
 *
 *   PageSkeleton    a whole page: title, a strip of figures, a card of rows
 *   ListSkeleton    a list / feed / panel body: rows with an avatar and text
 *   CardGridSkeleton cards in a grid (posts, templates, images, automations)
 *   TableSkeleton   a table body, for inside <table> (rows of cells)
 *   ChartSkeleton   a chart area: bars rising from a baseline
 *   DetailSkeleton  a record page: header, then a main card and a side card
 *   EditorSkeleton  a tool with a side panel and a canvas (editors, builders)
 *   FormSkeleton    label + field pairs (settings, modals)
 *
 * All are aria-hidden pulses inside a role="status" wrapper with a hidden
 * "Loading…" so screen readers still hear it.
 */

import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";

function Shell({ label = "Loading…", className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{label}</span>
      <div aria-hidden className="animate-pulse">
        {children}
      </div>
    </div>
  );
}

/** One grey bar. Width as a Tailwind class or a percentage. */
export function Bone({ className, width, style }: { className?: string; width?: string; style?: CSSProperties }) {
  return <div className={clsx("rounded bg-gray-100", className ?? "h-3")} style={{ width, ...style }} />;
}

const WIDTHS = ["82%", "64%", "74%", "58%", "70%", "66%", "78%", "60%", "72%", "56%"];

function Rows({ rows, avatar }: { rows: number; avatar: boolean }) {
  return (
    <div className="divide-y divide-gray-50">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          {avatar ? <div className="h-8 w-8 shrink-0 rounded-lg bg-gray-100" /> : null}
          <div className="min-w-0 flex-1 space-y-1.5">
            <Bone className="h-3" width={WIDTHS[i % WIDTHS.length]} />
            <Bone className="h-2.5 bg-gray-50" width="40%" />
          </div>
          <Bone className="h-3 w-12 shrink-0" />
        </div>
      ))}
    </div>
  );
}

/** A list or panel body. `card` wraps it in the usual white card. */
export function ListSkeleton({
  rows = 5,
  avatar = true,
  card = false,
  className,
  label,
}: {
  rows?: number;
  avatar?: boolean;
  card?: boolean;
  className?: string;
  label?: string;
}) {
  return (
    <Shell label={label} className={clsx(card && "rounded-xl border border-gray-200 bg-white", className)}>
      <Rows rows={rows} avatar={avatar} />
    </Shell>
  );
}

/** Rows for a table body. Render it in place of <tbody>. */
export function TableSkeleton({ cols, rows = 6 }: { cols: number; rows?: number }) {
  return (
    <tbody aria-hidden className="animate-pulse">
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r} className="border-b border-gray-50 last:border-0">
          {Array.from({ length: cols }).map((__, c) => (
            <td key={c} className="px-3 py-3">
              <Bone className={clsx("h-3", c === cols - 1 && cols > 1 && "ml-auto")} width={c === 0 ? WIDTHS[r % WIDTHS.length] : c === cols - 1 ? "3.5rem" : "5rem"} />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

/** Cards in a grid. `aspect` sets the picture area's shape; omit for text cards. */
export function CardGridSkeleton({
  count = 6,
  cols = "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  aspect,
  className,
  label,
}: {
  count?: number;
  cols?: string;
  aspect?: string;
  className?: string;
  label?: string;
}) {
  return (
    <Shell label={label} className={className}>
      <div className={clsx("grid gap-4", cols)}>
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            {aspect ? <div className={clsx("bg-gray-100", aspect)} /> : null}
            <div className="space-y-2 p-4">
              <Bone className="h-3.5" width={WIDTHS[i % WIDTHS.length]} />
              <Bone className="h-2.5 bg-gray-50" width="90%" />
              <Bone className="h-2.5 bg-gray-50" width="55%" />
            </div>
          </div>
        ))}
      </div>
    </Shell>
  );
}

const BARS = [45, 62, 38, 70, 55, 80, 66, 50, 74, 58, 85, 68];

/** A chart area. `height` is a Tailwind height class. */
export function ChartSkeleton({ height = "h-56", className, label }: { height?: string; className?: string; label?: string }) {
  return (
    <Shell label={label} className={className}>
      <div className={clsx("flex items-end gap-2 border-b border-gray-100 px-2", height)}>
        {BARS.map((h, i) => (
          <div key={i} className="flex-1 rounded-t bg-gray-100" style={{ height: `${h}%` }} />
        ))}
      </div>
    </Shell>
  );
}

/** Label + field pairs. */
export function FormSkeleton({ fields = 4, className, label }: { fields?: number; className?: string; label?: string }) {
  return (
    <Shell label={label} className={clsx("space-y-4", className)}>
      {Array.from({ length: fields }).map((_, i) => (
        <div key={i} className="space-y-1.5">
          <Bone className="h-2.5 w-24" />
          <div className="h-9 rounded-lg border border-gray-100 bg-gray-50" />
        </div>
      ))}
    </Shell>
  );
}

function Header() {
  return (
    <div className="flex items-center gap-3">
      <div className="space-y-2">
        <Bone className="h-5 w-48" />
        <Bone className="h-3 w-72 max-w-full bg-gray-50" />
      </div>
      <div className="ml-auto flex gap-2">
        <div className="h-9 w-24 rounded-lg bg-gray-100" />
        <div className="h-9 w-28 rounded-lg bg-gray-100" />
      </div>
    </div>
  );
}

/** A whole page. `padded` adds the usual page padding (when it replaces the page itself). */
export function PageSkeleton({ padded = false, stats = true, label }: { padded?: boolean; stats?: boolean; label?: string }) {
  return (
    <Shell label={label} className={clsx(padded && "px-4 py-6 md:px-8 md:py-8")}>
      <div className="space-y-5">
        <Header />
        {stats ? (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
                <Bone className="h-2.5 w-20" />
                <Bone className="h-6 w-28" />
              </div>
            ))}
          </div>
        ) : null}
        <div className="rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 px-4 py-3">
            <Bone className="h-3 w-36" />
          </div>
          <Rows rows={6} avatar />
        </div>
      </div>
    </Shell>
  );
}

/** A single record: header, a main card and a side card. */
export function DetailSkeleton({ padded = false, label }: { padded?: boolean; label?: string }) {
  return (
    <Shell label={label} className={clsx(padded && "px-4 py-6 md:px-8 md:py-8")}>
      <div className="space-y-5">
        <Header />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 lg:col-span-2">
            <div className="h-48 rounded-lg bg-gray-100" />
            <Bone className="h-3" width="85%" />
            <Bone className="h-3" width="70%" />
            <Bone className="h-3" width="78%" />
          </div>
          <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex justify-between gap-4">
                <Bone className="h-3 w-20" />
                <Bone className="h-3 w-24" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Shell>
  );
}

/** A tool: a side panel of controls beside a canvas. `fill` takes the full height of its parent. */
export function EditorSkeleton({ fill = false, className, label }: { fill?: boolean; className?: string; label?: string }) {
  return (
    <Shell label={label} className={clsx(fill && "h-full", className)}>
      <div className={clsx("flex gap-4", fill ? "h-full" : "min-h-[28rem]")}>
        <div className="hidden w-72 shrink-0 space-y-4 rounded-xl border border-gray-200 bg-white p-4 md:block">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-1.5">
              <Bone className="h-2.5 w-20" />
              <div className="h-9 rounded-lg bg-gray-50" />
            </div>
          ))}
        </div>
        <div className="flex-1 space-y-4 rounded-xl border border-gray-200 bg-white p-6">
          <Bone className="h-6 w-1/2" />
          <div className="h-56 rounded-lg bg-gray-100" />
          <Bone className="h-3" width="90%" />
          <Bone className="h-3" width="76%" />
          <Bone className="h-3" width="84%" />
        </div>
      </div>
    </Shell>
  );
}
