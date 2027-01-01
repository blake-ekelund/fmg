"use client";

import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { ChevronDown, RefreshCw, Search, ShoppingBag } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { ErrorBar, Pager, SkeletonRows, TableMessage, listPageCls } from "@/components/listPage";

type Cart = {
  id: string;
  store: "ni" | "sassy";
  created_at: string;
  contact_name: string | null;
  email: string | null;
  total: number;
  recovery_emailed_at: string | null;
  items: { name: string; form?: string; part?: string; quantity: number; type?: string }[];
};

const brands = { ni: "Natural Inspirations", sassy: "Sassy" };
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const date = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago",
});
const PAGE_SIZE = 25;

export default function AbandonedCarts({ lead, authHeader }: {
  lead: ReactNode;
  authHeader: () => Promise<Record<string, string>>;
}) {
  const [carts, setCarts] = useState<Cart[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [store, setStore] = useState("");
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/storefront-orders?view=abandoned", { headers: await authHeader() });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? "Unable to load carts.");
      setCarts(result.carts);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [authHeader]);
  useEffect(() => { void reload(); }, [reload]);

  const search = query.trim().toLowerCase();
  const results = carts.filter((c) =>
    (!store || c.store === store) &&
    [c.id, c.contact_name, c.email, brands[c.store], c.store].join(" ").toLowerCase().includes(search)
  );
  const pageCount = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const visible = results.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const value = results.reduce((sum, c) => sum + Number(c.total), 0);
  const reachable = results.filter((c) => c.email);
  const metrics = [
    ["Abandoned carts", results.length],
    ["Cart value", currency.format(value)],
    ["Carts with email", reachable.length],
    ["Value with email", currency.format(reachable.reduce((sum, c) => sum + Number(c.total), 0))],
  ];

  return (
    <div className={listPageCls}>
      <PageMeta
        title="Abandoned carts"
        description="Retail checkouts left unpaid for at least an hour. Carts with a payment in progress are excluded."
      />
      <div className="flex flex-wrap items-center gap-2">
        {lead}
        <div className="relative min-w-[210px] max-w-[360px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
          <input className="glass-input w-full pl-9 pr-3" placeholder="Search cart ID, name or email…"
            aria-label="Search cart ID, name or email" value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
        </div>
        <select className="glass-input px-3" aria-label="Filter by brand" value={store}
          onChange={(e) => { setStore(e.target.value); setPage(0); }}>
          <option value="">Both brands</option>
          <option value="ni">Natural Inspirations</option>
          <option value="sassy">Sassy</option>
        </select>
        <button className="glass-btn ml-auto" type="button" disabled={loading} onClick={reload}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>
      {error && <ErrorBar message={error} onDismiss={() => setError(null)} />}
      <div className="glass-card grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
        {metrics.map(([label, metric]) => (
          <div key={label}>
            <div className="text-xs text-ink-muted">{label}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{loading ? "—" : metric}</div>
          </div>
        ))}
      </div>
      {carts.length === 1000 && <p className="text-xs text-ink-muted">Showing the latest 1,000 carts.</p>}
      <div className="glass-card overflow-x-auto">
        <table className="w-full whitespace-nowrap text-left text-xs">
          <thead>
            <tr className="glass-table-head text-[10px] uppercase tracking-wider text-ink-muted">
              {["Cart ID", "Brand", "Started (CT)", "Customer", "Items", "Reminder", "Value"].map((label) => (
                <th className="px-3 py-2.5 font-medium last:text-right" key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          {loading ? <SkeletonRows cols={7} /> : !visible.length ? (
            <TableMessage cols={7} icon={<ShoppingBag size={18} />}
              title={error ? "Unable to load carts" : carts.length ? "No matching carts" : "No abandoned carts"}>
              {error ? "Try refreshing the list." : carts.length ? "Change the brand or search term." : "Unpaid carts appear here after one hour."}
            </TableMessage>
          ) : (
            <tbody className="divide-y divide-black/5">
              {visible.map((cart) => {
                const open = cart.id === detail;
                const lines = (cart.items ?? []).filter((line) => !line.type || line.type === "sale");
                return (
                  <Fragment key={cart.id}>
                    <tr>
                      <td className="px-3 py-3">
                        <button type="button" className="flex items-center gap-2 font-mono font-medium hover:underline"
                          aria-expanded={open} onClick={() => setDetail(open ? null : cart.id)}>
                          <ChevronDown size={14} className={open ? "rotate-180" : ""} />
                          {cart.id.slice(0, 8).toUpperCase()}
                        </button>
                      </td>
                      <td className="px-3 py-3">{brands[cart.store]}</td>
                      <td className="px-3 py-3 text-ink-muted">{date.format(new Date(cart.created_at))}</td>
                      <td className="px-3 py-3">
                        {cart.contact_name || cart.email || "Guest"}
                        {cart.contact_name && cart.email && <div className="text-ink-muted">{cart.email}</div>}
                      </td>
                      <td className="px-3 py-3 tabular-nums">{lines.reduce((sum, l) => sum + l.quantity, 0)}</td>
                      <td className="px-3 py-3 text-ink-muted">
                        {cart.recovery_emailed_at ? "Claimed " + date.format(new Date(cart.recovery_emailed_at)) : cart.email ? "Unsent" : "No email"}
                      </td>
                      <td className="px-3 py-3 text-right font-medium tabular-nums">{currency.format(cart.total)}</td>
                    </tr>
                    {open && (
                      <tr className="bg-black/[0.025]">
                        <td colSpan={7} className="px-8 py-3">
                          <p className="mb-2 text-ink-muted">Cart ID {cart.id}</p>
                          <ul className="space-y-1">
                            {lines.map((line, i) => (
                              <li key={i}>{line.quantity} × {[line.name, line.form, line.part].filter(Boolean).join(" · ")}</li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          )}
        </table>
      </div>
      {!loading && <Pager page={current} pageCount={pageCount} total={results.length} pageSize={PAGE_SIZE} onPage={setPage} />}
    </div>
  );
}
