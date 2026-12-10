"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Download, MapPin, PackageSearch, Search, X } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { useBrand } from "@/components/BrandContext";
import { useUser } from "@/components/UserContext";
import { ErrorBar, Pager, SkeletonRows, TableMessage, listPageCls } from "@/components/listPage";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { FinderStore, StoreFinderData } from "@/lib/storeFinder";
import { STATE_CODE, STATE_NAME } from "@/lib/usStates";

const PAGE_SIZE = 50;
/**
 * How far back an order counts. The list opens on 180 days: a store that ordered in the last 90 is likely to
 * have the product on the shelf, one that last ordered 91 to 180 days ago may have sold through.
 */
type Months = "3" | "6" | "12" | "24";
const PERIOD_DAYS: Record<Months, number> = { "3": 90, "6": 180, "12": 365, "24": 731 };
/** How likely the store still has it, from the days since it last ordered. */
type Chance = "likely" | "possible" | "unlikely";
const CHANCE: Record<Chance, { label: string; cls: string; why: string }> = {
  likely: { label: "Likely", cls: "bg-emerald-50 text-emerald-700", why: "Ordered in the last 90 days" },
  possible: { label: "Possible", cls: "bg-amber-50 text-amber-800", why: "Last ordered 91 to 180 days ago, so it may have sold through" },
  unlikely: { label: "Unlikely", cls: "bg-gray-100 text-gray-600", why: "Last ordered more than 180 days ago" },
};
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
};
type Sort = "recent" | "units" | "name";
const SORT_LABEL: Record<Sort, string> = { recent: "Most recent order first", units: "Most units first", name: "Store name A to Z" };
/** Roles that can open a customer's page (components/navConfig.ts). */
const CUSTOMER_ROLES = ["owner", "admin", "user", "sales"];

type Row = { store: FinderStore; units: number; last: number; chance: Chance; products: number[]; exactZip: boolean };

/** How the Place box is read: a zip (or the start of one), a whole state, or part of a city. */
type Place = { kind: "none" } | { kind: "zip"; zip: string } | { kind: "state"; state: string } | { kind: "text"; q: string };

function readPlace(raw: string): Place {
  const q = raw.trim().toLowerCase().replace(/[,.]/g, " ").replace(/\s+/g, " ");
  if (!q) return { kind: "none" };
  if (/^\d/.test(q)) return { kind: "zip", zip: q.replace(/[^\d]/g, "").slice(0, 5) };
  if (STATE_NAME[q.toUpperCase()]) return { kind: "state", state: STATE_NAME[q.toUpperCase()].toLowerCase() };
  if (STATE_CODE[q]) return { kind: "state", state: q };
  return { kind: "text", q };
}

function inPlace(s: FinderStore, place: Place): boolean {
  if (place.kind === "none") return true;
  // A full zip also brings in its neighbours: the same first three digits are one postal area.
  if (place.kind === "zip") return s.zip.startsWith(place.zip.length === 5 ? place.zip.slice(0, 3) : place.zip);
  const state = s.state.toLowerCase();
  if (place.kind === "state") return state === place.state;
  const city = s.city.toLowerCase();
  const q = place.q;
  if (city.includes(q) || state.startsWith(q)) return true;
  // "Austin TX" or "Austin Texas"
  return `${city} ${STATE_CODE[state]?.toLowerCase() ?? ""}`.startsWith(q) || `${city} ${state}`.startsWith(q);
}

const dayLabel = (d: number) =>
  new Date(Math.floor(d / 10000), (Math.floor(d / 100) % 100) - 1, d % 100).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/**
 * Store Finder: type a product (SKU, name or fragrance) and a place (zip, city
 * or state) and get the stores there that bought it. Either box alone works
 * too: every store in a place, or every store that carries a product.
 *
 * Stores are wholesale ship-to locations with a completed order in the last
 * two years. The whole list is loaded once and narrowed in the browser.
 */
export default function StoreFinderPage() {
  const params = useSearchParams();
  const { brand } = useBrand();
  const role = useUser()?.profile?.access ?? null;
  const canOpenCustomer = !!role && CUSTOMER_ROLES.includes(role);

  const [data, setData] = useState<StoreFinderData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState(params.get("sku") ?? "");
  const [place, setPlace] = useState(params.get("near") ?? "");
  const [months, setMonths] = useState<Months>(() => {
    const m = params.get("months");
    return m === "3" || m === "12" || m === "24" ? m : "6";
  });
  const [sort, setSort] = useState<Sort>("recent");
  const [page, setPage] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: auth } = await supabaseBrowser().auth.getSession();
      const token = auth.session?.access_token;
      const res = await fetch("/api/sales/stores", { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const body = await res.json().catch(() => ({}));
      if (cancelled) return;
      if (res.ok) setData(body as StoreFinderData);
      else setError(body?.error || "Stores couldn't be loaded. Try again in a minute.");
    })().catch(() => !cancelled && setError("Stores couldn't be loaded. Check your connection and reload the page."));
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the search in the address bar, so a result can be bookmarked or sent to someone.
  useEffect(() => {
    const p = new URLSearchParams();
    if (product.trim()) p.set("sku", product.trim());
    if (place.trim()) p.set("near", place.trim());
    if (months !== "6") p.set("months", months);
    const qs = p.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, [product, place, months]);

  const where = useMemo(() => readPlace(place), [place]);

  /** The products the Product box (and the brand switch) allow; null when neither narrows anything. */
  const wanted = useMemo(() => {
    if (!data) return null;
    const q = product.trim().toLowerCase();
    if (!q && brand === "all") return null;
    const set = new Set<number>();
    data.products.forEach((p, i) => {
      if (brand !== "all" && p.brand !== brand) return;
      if (!q || p.num.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || (p.fragrance ?? "").toLowerCase().includes(q)) set.add(i);
    });
    return set;
  }, [data, product, brand]);

  const rows = useMemo(() => {
    if (!data) return [] as Row[];
    const since = daysAgo(PERIOD_DAYS[months]);
    const likelyFrom = daysAgo(90);
    const possibleFrom = daysAgo(180);
    const out: Row[] = [];
    for (const store of data.stores) {
      if (!inPlace(store, where)) continue;
      let units = 0;
      let last = 0;
      const products: [index: number, units: number][] = [];
      const b = store.bought;
      for (let i = 0; i < b.length; i += 3) {
        if (b[i + 2] < since || (wanted && !wanted.has(b[i]))) continue;
        units += b[i + 1];
        if (b[i + 2] > last) last = b[i + 2];
        products.push([b[i], b[i + 1]]);
      }
      if (!products.length) continue;
      products.sort((a, z) => z[1] - a[1]);
      out.push({ store, units, last, chance: last >= likelyFrom ? "likely" : last >= possibleFrom ? "possible" : "unlikely", products: products.map((p) => p[0]), exactZip: where.kind === "zip" && where.zip.length === 5 && store.zip === where.zip });
    }
    out.sort((a, z) => {
      if (a.exactZip !== z.exactZip) return a.exactZip ? -1 : 1;
      if (sort === "name") return a.store.name.localeCompare(z.store.name);
      if (sort === "units") return z.units - a.units || z.last - a.last;
      return z.last - a.last || a.store.name.localeCompare(z.store.name);
    });
    return out;
  }, [data, where, wanted, months, sort]);

  const shownKey = `${product}|${place}|${months}|${sort}|${brand}`;
  const [lastKey, setLastKey] = useState(shownKey);
  if (lastKey !== shownKey) {
    setLastKey(shownKey);
    setPage(0);
  }

  const searching = !!product.trim();
  const exact = rows.filter((r) => r.exactZip).length;
  const likely = rows.filter((r) => r.chance === "likely").length;
  const chances = rows.length ? `${likely.toLocaleString()} likely to have it, ${(rows.length - likely).toLocaleString()} less sure` : "";
  const placeSummary =
    where.kind === "zip" && where.zip.length === 5
      ? `${exact.toLocaleString()} in ${where.zip}, ${(rows.length - exact).toLocaleString()} more in the ${where.zip.slice(0, 3)} area`
      : searching && wanted
        ? `${wanted.size.toLocaleString()} matching ${wanted.size === 1 ? "product" : "products"}`
        : undefined;
  const summary = [chances, placeSummary].filter(Boolean).join(" · ") || undefined;
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const shown = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const productsLabel = (r: Row) => r.products.map((i) => data!.products[i].num);

  const download = () => {
    if (!data) return;
    const cell = (v: string | number) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ["Store", "Account", "Address", "City", "State", "Zip", "Phone", "Rep", "Rep agency", searching ? "Matching SKUs bought" : "SKUs bought", "Units", "Last order", "Likely to have it"];
    const lines = rows.map((r) =>
      [r.store.name, r.store.account ?? r.store.name, r.store.address, r.store.city, r.store.state, r.store.zip, r.store.phone, r.store.rep, r.store.agency, productsLabel(r).join(" "), r.units, dayLabel(r.last), CHANCE[r.chance].label].map(cell).join(","),
    );
    const blob = new Blob([[head.join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `stores ${[product.trim(), place.trim()].filter(Boolean).join(" ").replace(/[^\w ]+/g, " ").trim().slice(0, 60) || "all"}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const COLS = [
    { label: "Store" },
    { label: "Address" },
    { label: "Phone" },
    { label: "Rep" },
    { label: searching ? "Matching products bought" : "Products bought" },
    { label: "Units", className: "text-right" },
    { label: "Last order", className: "text-right" },
    { label: "Has it now?" },
  ];

  const box = (value: string, set: (v: string) => void, placeholder: string, Icon: typeof Search, width: string) => (
    <div className={`relative flex-1 ${width}`}>
      <Icon size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
      <input value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="glass-input w-full pl-9 pr-8 placeholder:text-ink-subtle" />
      {value ? (
        <button type="button" onClick={() => set("")} aria-label={`Clear ${placeholder}`} className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded p-1 text-ink-subtle hover:text-ink">
          <X size={12} />
        </button>
      ) : null}
    </div>
  );

  return (
    <div className={listPageCls}>
      <PageMeta title="Store Finder" description="Type a product and a zip code, city or state to list the stores there that bought it." />

      {error ? <ErrorBar message={error} onDismiss={() => setError(null)} /> : null}

      <div className="flex flex-wrap items-center gap-2.5">
        {box(product, setProduct, "SKU, product or fragrance", PackageSearch, "min-w-[200px] max-w-[340px]")}
        {box(place, setPlace, "Zip code, city or state", MapPin, "min-w-[200px] max-w-[300px]")}
        <select value={months} aria-label="Ordered in" onChange={(e) => setMonths(e.target.value as Months)} className="glass-input px-3">
          <option value="3">Ordered in the last 90 days</option>
          <option value="6">Ordered in the last 180 days</option>
          <option value="12">Ordered in the last 12 months</option>
          <option value="24">Ordered in the last 2 years</option>
        </select>
        <select value={sort} aria-label="Sort stores" onChange={(e) => setSort(e.target.value as Sort)} className="glass-input px-3">
          {(Object.keys(SORT_LABEL) as Sort[]).map((k) => (
            <option key={k} value={k}>
              {SORT_LABEL[k]}
            </option>
          ))}
        </select>
        <button type="button" onClick={download} disabled={!rows.length} className="glass-input ml-auto inline-flex items-center gap-1.5 px-3 text-xs font-medium text-ink-secondary disabled:opacity-50" title="Download every store in this list as a spreadsheet">
          <Download size={13} /> Download
        </button>
      </div>

      <div className="glass-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="glass-table-head text-left text-[10px] uppercase tracking-wider text-ink-muted">
              {COLS.map((c) => (
                <th key={c.label} className={`whitespace-nowrap px-3 py-2.5 font-medium ${c.className ?? ""}`}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          {!data ? (
            error ? null : <SkeletonRows cols={COLS.length} rows={8} />
          ) : rows.length === 0 ? (
            <TableMessage cols={COLS.length} icon={<Search size={18} />} title="No stores match">
              {searching && wanted && wanted.size === 0
                ? "No product matches that SKU, name or fragrance. Check the spelling, or set the brand switch at the top of the page to All."
                : where.kind === "zip"
                  ? "No store there bought it in this period. Type just the first three digits of the zip to widen the area, or pick a longer period."
                  : "Check the spelling of the city or state, or pick a longer period."}
            </TableMessage>
          ) : (
            <tbody className="glass-rows">
              {shown.map((r, i) => {
                const s = r.store;
                const skus = productsLabel(r);
                return (
                  <tr key={`${s.id}|${s.zip}|${s.name}|${i}`} className="align-top">
                    <td className="px-3 py-2.5">
                      {canOpenCustomer && s.id ? (
                        <Link href={`/customers/${encodeURIComponent(s.id)}`} className="font-medium text-ink hover:underline">
                          {s.name}
                        </Link>
                      ) : (
                        <span className="font-medium text-ink">{s.name}</span>
                      )}
                      {s.account ? <span className="block text-[11px] text-ink-muted">Account: {s.account}</span> : null}
                    </td>
                    <td className="px-3 py-2.5 text-ink-secondary">
                      {s.address ? <span className="block">{s.address}</span> : null}
                      <span className="block">
                        {[s.city, s.state].filter(Boolean).join(", ")} <span className={r.exactZip ? "font-semibold text-ink" : undefined}>{s.zip}</span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-secondary">{s.phone}</td>
                    <td className="px-3 py-2.5 text-ink-secondary">
                      <span className="block">{s.rep}</span>
                      {s.agency && s.agency !== s.rep ? <span className="block text-[11px] text-ink-muted">{s.agency}</span> : null}
                    </td>
                    <td className="max-w-[280px] px-3 py-2.5 text-ink-secondary" title={skus.map((n, j) => `${n}  ${data.products[r.products[j]].name}`).join("\n")}>
                      {skus.length === 1 ? (
                        <>
                          <span className="tabular-nums">{skus[0]}</span> <span className="text-ink-muted">{data.products[r.products[0]].name}</span>
                        </>
                      ) : (
                        <span className="tabular-nums">
                          {skus.slice(0, 4).join(", ")}
                          {skus.length > 4 ? <span className="text-ink-muted"> and {skus.length - 4} more</span> : null}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-ink-secondary">{Math.round(r.units).toLocaleString()}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-ink-secondary">{dayLabel(r.last)}</td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${CHANCE[r.chance].cls}`} title={CHANCE[r.chance].why}>
                        {CHANCE[r.chance].label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          )}
        </table>
      </div>

      <Pager page={page} pageCount={pageCount} total={rows.length} pageSize={PAGE_SIZE} onPage={setPage} summary={summary} />
    </div>
  );
}
