import Link from "next/link";
import clsx from "clsx";

/**
 * The two views of Products: every product, and the same catalog set beside
 * its MarketTime and Faire listings. Sits at the top of both.
 */
const VIEWS = [
  { key: "all", label: "All products", href: "/products" },
  { key: "marketplaces", label: "Marketplaces", href: "/products/marketplaces" },
] as const;

export default function ProductsViewTabs({ active }: { active: (typeof VIEWS)[number]["key"] }) {
  return (
    <nav aria-label="Products views" className="flex gap-6 border-b border-brand-900/10">
      {VIEWS.map((v) => (
        <Link
          key={v.key}
          href={v.href}
          aria-current={v.key === active ? "page" : undefined}
          className={clsx(
            "-mb-px border-b-2 pb-2 text-sm font-medium transition",
            v.key === active ? "border-brand-700 text-brand-800" : "border-transparent text-ink-muted hover:border-brand-900/20 hover:text-ink",
          )}
        >
          {v.label}
        </Link>
      ))}
    </nav>
  );
}
