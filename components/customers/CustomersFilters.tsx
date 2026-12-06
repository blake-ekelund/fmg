"use client";

import { useState } from "react";
import { Check, Search, X } from "lucide-react";
import SlidersIcon from "@/components/ui/SlidersIcon";
import type { CustomerViewMode } from "./constants";
import CustomersHeader from "./CustomersHeader";
import MultiSelectFilter from "./MultiSelectFilter";
import StatusFilter from "./StatusFilter";
import type { CustomerStats } from "./hooks/queryHelpers";

type Option = { label: string; value: string };
type SpendOption = { label: string; value: string };

/** Re-exported under the old name so existing importers keep working. */
export type CustomersStats = CustomerStats;

export default function CustomersFilters({
  viewMode = "wholesale",
  search,
  setSearch,
  statuses,
  setStatuses,
  channel,
  setChannel,
  channelOptions,
  agency = "",
  setAgency,
  agencyOptions = [],
  states = [],
  setStates,
  stateOptions = [],
  repeatOnly = false,
  setRepeatOnly,
  spendBucket = "",
  setSpendBucket,
  spendBucketOptions,
  emailFlag = "",
  lastOrder = "",
  setLastOrder,
  lastOrderOptions = [],
  openOnly = false,
  setOpenOnly,
  setEmailFlag,
  emailFlagOptions = [],
  stats,
  onDownload,
  downloading,
  exportColumns,
  setExportColumns,
}: {
  viewMode?: CustomerViewMode;
  search: string;
  setSearch: (v: string) => void;
  /** Selected status buckets. Empty means "All". */
  statuses: string[];
  setStatuses: (v: string[]) => void;
  channel: string;
  setChannel: (v: string) => void;
  channelOptions: Option[];
  agency?: string;
  setAgency?: (v: string) => void;
  agencyOptions?: Option[];
  states?: string[];
  setStates?: (v: string[]) => void;
  stateOptions?: Option[];
  repeatOnly?: boolean;
  setRepeatOnly?: (v: boolean) => void;
  spendBucket?: string;
  setSpendBucket?: (v: string) => void;
  spendBucketOptions?: SpendOption[];
  /** Email deliverability filter: bounced / unsubscribed / address changed. */
  emailFlag?: string;
  /** Recency bucket over the last order date. */
  lastOrder?: string;
  setLastOrder?: (v: string) => void;
  lastOrderOptions?: Option[];
  /** Wholesale only — D2C shoppers share one Fishbowl account, so an
      open-order lookup can't distinguish them. Omit setOpenOnly to hide it. */
  openOnly?: boolean;
  setOpenOnly?: (v: boolean) => void;
  setEmailFlag?: (v: string) => void;
  emailFlagOptions?: Option[];
  stats: CustomersStats;
  onDownload: () => void;
  downloading?: boolean;
  exportColumns: Record<string, boolean>;
  setExportColumns: (cols: Record<string, boolean>) => void;
}) {
  // The advanced row stays open between renders so a user who's mid-tuning
  // doesn't have to re-open it after every interaction.
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Number of advanced filters currently active — surfaced on the toggle so
  // users don't forget they have hidden filters applied.
  const advancedActive =
    (channel ? 1 : 0) +
    (agency ? 1 : 0) +
    (states.length > 0 ? 1 : 0) +
    (spendBucket ? 1 : 0) +
    (repeatOnly ? 1 : 0) +
    (emailFlag ? 1 : 0) +
    (lastOrder ? 1 : 0) +
    (openOnly ? 1 : 0);

  const hasAdvanced =
    (viewMode === "wholesale" && channelOptions.length > 0) ||
    (viewMode === "wholesale" && agencyOptions.length > 0 && !!setAgency) ||
    (stateOptions.length > 0 && !!setStates) ||
    (!!setSpendBucket && !!spendBucketOptions && spendBucketOptions.length > 0) ||
    (!!setEmailFlag && emailFlagOptions.length > 0) ||
    (!!setLastOrder && lastOrderOptions.length > 0) ||
    !!setOpenOnly ||
    !!setRepeatOnly;

  function clearAdvanced() {
    setChannel("");
    setAgency?.("");
    setStates?.([]);
    setSpendBucket?.("");
    setRepeatOnly?.(false);
    setEmailFlag?.("");
    setLastOrder?.("");
    setOpenOnly?.(false);
  }

  return (
    <div className="space-y-2">
      {/* Top toolbar: search on the left, the status · filters · export
          controls on the right. On phones the two halves stack instead of
          wrapping into a ragged four-line row at 375px. */}
      <div className="space-y-2 md:flex md:flex-wrap md:items-center md:gap-2 md:space-y-0">
        {/* Search */}
        <div className="relative w-full md:flex-1 md:min-w-[200px] md:max-w-sm">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              viewMode === "d2c" ? "Search name or email…" : "Search customer…"
            }
            // 16px text on mobile — anything smaller makes iOS Safari zoom the
            // viewport on focus and the user has to pinch back out.
            className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle max-md:text-base"
          />
        </div>

        {/* Status · Filters · Export cluster, pinned to the right edge. On
            phones it wraps onto its own row under the search field. */}
        <div className="flex flex-wrap items-center gap-2 md:ml-auto md:flex-nowrap">
          <StatusFilter
            statuses={statuses}
            setStatuses={setStatuses}
            stats={stats}
          />

          {hasAdvanced && (
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              aria-expanded={showAdvanced}
              // Tinted while the extra filters are open or any of them is set.
              data-active={showAdvanced || advancedActive > 0}
              className="glass-btn shrink-0"
            >
              <SlidersIcon size={15} />
              Filters
              {advancedActive > 0 && (
                <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums text-white">
                  {advancedActive}
                </span>
              )}
            </button>
          )}

          <CustomersHeader
            onDownload={onDownload}
            downloading={downloading}
            exportColumns={exportColumns}
            setExportColumns={setExportColumns}
          />
        </div>
      </div>

      {/* Advanced filter row (disclosure). Each control goes full-width on a
          phone so the dropdowns are tappable instead of 90px slivers. */}
      {showAdvanced && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:flex md:flex-wrap md:items-center md:gap-2.5 [&>*]:w-full md:[&>*]:w-auto">
          {viewMode === "wholesale" && channelOptions.length > 0 && (
            <FilterSelect
              value={channel}
              onChange={setChannel}
              placeholder="All channels"
              options={channelOptions}
            />
          )}

          {viewMode === "wholesale" &&
            agencyOptions.length > 0 &&
            setAgency && (
              <FilterSelect
                value={agency}
                onChange={setAgency}
                placeholder="All agencies"
                options={agencyOptions}
              />
            )}

          {stateOptions.length > 0 && setStates && (
            <MultiSelectFilter
              selected={states}
              onChange={setStates}
              options={stateOptions}
              placeholder="All states"
              searchPlaceholder="Search states…"
              noun="states"
            />
          )}

          {setSpendBucket &&
            spendBucketOptions &&
            spendBucketOptions.length > 0 && (
              <FilterSelect
                value={spendBucket}
                onChange={setSpendBucket}
                placeholder="Any spend"
                options={spendBucketOptions}
              />
            )}

          {setLastOrder && lastOrderOptions.length > 0 && (
            <FilterSelect
              value={lastOrder}
              onChange={setLastOrder}
              placeholder="Any last order"
              options={lastOrderOptions}
            />
          )}

          {setEmailFlag && emailFlagOptions.length > 0 && (
            <FilterSelect
              value={emailFlag}
              onChange={setEmailFlag}
              placeholder="Any email status"
              options={emailFlagOptions}
            />
          )}

          {setOpenOnly && (
            <button
              type="button"
              onClick={() => setOpenOnly(!openOnly)}
              title="Customers with a live estimate or an order still in flight in Fishbowl"
              aria-pressed={openOnly}
              className="glass-btn"
            >
              {openOnly ? <Check size={14} /> : null}
              Has open order
            </button>
          )}

          {setRepeatOnly && (
            <button
              type="button"
              onClick={() => setRepeatOnly(!repeatOnly)}
              aria-pressed={repeatOnly}
              className="glass-btn"
            >
              {repeatOnly ? <Check size={14} /> : null}
              Repeat customers only
            </button>
          )}

          {advancedActive > 0 && (
            <button
              onClick={clearAdvanced}
              className="inline-flex items-center gap-1 px-1 text-xs font-medium text-ink-muted transition hover:text-ink md:ml-1"
              title="Reset all advanced filters"
            >
              <X size={12} />
              Clear filters
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function FilterSelect({
  value,
  onChange,
  placeholder,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  options: Option[];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      data-set={value ? "true" : undefined}
      className="glass-input cursor-pointer px-3 text-sm font-medium text-ink-secondary data-[set=true]:text-brand-800 data-[set=true]:ring-1 data-[set=true]:ring-brand-500/40"
    >
      <option value="">{placeholder}</option>
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}
