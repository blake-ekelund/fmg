"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, X } from "lucide-react";
import clsx from "clsx";
import MediaLibraryModal from "@/components/templates/MediaLibraryModal";
import { isPhotoUrl, piecesPrice, typeKey, typeLabel, type BundleBrand, type BundleProductOption, type BundleSlot } from "@/lib/bundles";
import { FIELD_CLS, fmtMoney } from "../discounts/shared";
import { BUNDLE_INBOX } from "./BundlePhotos";
import ProductMultiSelect from "./ProductMultiSelect";
import { btnLine, labelCls } from "./shared";

/** Each piece's own photos, offered wherever a photo is chosen. */
export function photosOfPieces(slots: BundleSlot[], products: BundleProductOption[]) {
  return slots.map((x, i) => ({
    key: String(i),
    name: x.name,
    images:
      x.kind === "product"
        ? (products.find((p) => p.part === x.part)?.images ?? [])
        : x.kind === "type"
          ? products.filter((p) => typeKey(p.form) === typeKey(x.type)).flatMap((p) => p.images.slice(0, 1))
          : [],
  }));
}

/** What's in the bundle: its products, any scent of a type, or a named extra. */
export default function BundlePieces({
  id,
  brand,
  slots,
  sameScent,
  products: all,
  onChange,
  onSameScent,
}: {
  id: string;
  brand: BundleBrand;
  slots: BundleSlot[];
  sameScent: boolean;
  products: BundleProductOption[];
  onChange: (slots: BundleSlot[]) => void;
  onSameScent: (on: boolean) => void;
}) {
  const products = useMemo(() => all.filter((p) => p.brand === brand), [all, brand]);
  const [typeChoice, setTypeChoice] = useState("");
  const [typed, setTyped] = useState("");
  const [photoSlot, setPhotoSlot] = useState<number | null>(null);
  const [more, setMore] = useState(false);

  const types = useMemo(() => {
    const seen = new Map<string, { label: string; count: number }>();
    for (const p of products) {
      const t = seen.get(typeKey(p.form)) ?? { label: typeLabel(p.form), count: 0 };
      t.count += 1;
      seen.set(typeKey(p.form), t);
    }
    return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [products]);
  const photos = photosOfPieces(slots, products);
  const price = piecesPrice(slots, products);
  const count = slots.reduce((n, x) => n + x.quantity, 0);

  const add = (slot: BundleSlot) => {
    const same = slots.findIndex((x) => x.kind === "type" && slot.kind === "type" && typeKey(x.type) === typeKey(slot.type));
    onChange(same >= 0 ? slots.map((x, i) => (i === same ? { ...x, quantity: Math.min(24, x.quantity + 1) } : x)) : [...slots, slot]);
  };
  const set = (i: number, patch: { name?: string; quantity?: number; image?: string }) =>
    onChange(slots.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const move = (i: number, j: number) => {
    if (j < 0 || j >= slots.length) return;
    const next = [...slots];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const addTyped = () => {
    if (!typed.trim()) return;
    add({ kind: "note", name: typed.trim(), quantity: 1 });
    setTyped("");
  };

  return (
    <div className="space-y-4">
      <ProductMultiSelect
        key={id}
        labelText="Products in this bundle"
        products={products}
        selected={slots.flatMap((x) => (x.kind === "product" ? [x.part] : []))}
        full={count >= 24}
        onToggle={(p) =>
          onChange(
            slots.some((x) => x.kind === "product" && x.part === p.part)
              ? slots.filter((x) => !(x.kind === "product" && x.part === p.part))
              : [...slots, { kind: "product", part: p.part, name: p.label, quantity: 1 }],
          )
        }
      />
      {slots.length ? (
        <ul className="divide-y divide-brand-900/8 rounded-lg border border-brand-900/8">
          {slots.map((x, i) => {
            const prod = x.kind === "product" ? products.find((p) => p.part === x.part) : null;
            const photo = x.image ?? photos[i]?.images[0];
            return (
              <li key={`${x.kind}-${x.kind === "product" ? x.part : x.kind === "type" ? x.type : "note"}-${i}`} className="flex items-center gap-2.5 px-2.5 py-2">
                <div className="flex flex-col">
                  <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)} className="text-ink-subtle hover:text-ink disabled:opacity-30">
                    <ArrowUp size={13} />
                  </button>
                  <button type="button" aria-label="Move down" disabled={i === slots.length - 1} onClick={() => move(i, i + 1)} className="text-ink-subtle hover:text-ink disabled:opacity-30">
                    <ArrowDown size={13} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setPhotoSlot(i)}
                  aria-label={`Choose the photo for ${x.name}`}
                  title="Photo shown for this piece on the page"
                  className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-brand-900/8 bg-brand-900/5 text-ink-subtle transition hover:border-brand-400"
                >
                  {photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photo} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <ImagePlus size={16} />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <input
                    id={`f-piece-${i}`}
                    value={x.name}
                    onChange={(e) => set(i, { name: e.target.value })}
                    aria-label="Name shown on the bundle page"
                    className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-medium text-ink hover:border-brand-900/8 focus:border-brand-400 focus:outline-none"
                  />
                  <p className="truncate px-1 text-xs text-ink-muted">
                    {x.kind === "product"
                      ? prod
                        ? `${prod.label}, ${x.part}${prod.msrp != null ? `, ${fmtMoney(prod.msrp)}` : ""}`
                        : `${x.part} isn't in the retail shop, so the bundle can't be bought`
                      : x.kind === "type"
                        ? `Any scent of ${x.type}`
                        : "Not a product yet, so the bundle can't go on sale"}
                  </p>
                  {x.image ? (
                    <button type="button" onClick={() => set(i, { image: undefined })} className="px-1 text-xs text-ink-muted underline underline-offset-2 hover:text-ink">
                      {x.kind === "note" ? "Remove its photo" : "Use the product's photo"}
                    </button>
                  ) : null}
                </div>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={x.quantity}
                  aria-label={`Quantity of ${x.name}`}
                  onChange={(e) => set(i, { quantity: Math.max(1, Math.min(24, Math.floor(Number(e.target.value) || 1))) })}
                  className="w-12 rounded-lg border border-brand-900/8 bg-white/75 px-1.5 py-1 text-sm text-ink focus:border-brand-400 focus:outline-none"
                />
                <button type="button" aria-label={`Remove ${x.name}`} onClick={() => onChange(slots.filter((_, k) => k !== i))} className="rounded p-1 text-ink-subtle hover:bg-red-50 hover:text-red-700">
                  <X size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-brand-900/8 px-4 py-4 text-sm text-ink-muted">Nothing in the bundle yet. Choose its products above.</p>
      )}
      {price.high > 0 ? (
        <p className="text-xs text-ink-muted">
          {count} pieces, {fmtMoney(price.low)}
          {price.high - price.low > 0.004 ? ` – ${fmtMoney(price.high)}` : ""} bought separately.
        </p>
      ) : null}
      {slots.some((x) => x.kind === "type") ? (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={sameScent} onChange={(e) => onSameScent(e.target.checked)} />
          Every piece has to be the same scent
        </label>
      ) : null}

      <details open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
        <summary className="cursor-pointer text-sm text-ink-muted hover:text-ink">Add something that isn&apos;t one exact product</summary>
        <div className="mt-3 space-y-3">
          <div>
            <label className={labelCls} htmlFor="bundle-type">Any scent of a product</label>
            <div className="flex gap-2">
              <select id="bundle-type" value={typeChoice} onChange={(e) => setTypeChoice(e.target.value)} className={FIELD_CLS}>
                <option value="">Choose a type…</option>
                {types.map((t) => (
                  <option key={t.label} value={t.label}>
                    {t.label} ({t.count})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={btnLine}
                disabled={!typeChoice}
                onClick={() => {
                  add({ kind: "type", type: typeChoice, name: typeChoice, quantity: 1 });
                  setTypeChoice("");
                }}
              >
                Add
              </button>
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="bundle-typed">A piece that isn&apos;t a product yet (coming soon only)</label>
            <div className="flex gap-2">
              <input
                id="bundle-typed"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTyped();
                  }
                }}
                placeholder="Cyprès Candle"
                className={FIELD_CLS}
              />
              <button type="button" className={clsx(btnLine)} disabled={!typed.trim()} onClick={addTyped}>
                Add
              </button>
            </div>
          </div>
        </div>
      </details>

      <MediaLibraryModal
        open={photoSlot != null}
        libraryOnly
        inbox={BUNDLE_INBOX}
        onClose={() => setPhotoSlot(null)}
        onSelect={(url) => {
          if (photoSlot != null && isPhotoUrl(url)) set(photoSlot, { image: url });
          setPhotoSlot(null);
        }}
      />
    </div>
  );
}
