/**
 * Bundle sets: one set in several scents (migration 20261201010000). Pure rules,
 * shared by the API and the pages.
 *
 * A shared setting lives on the set AND on each scent's row, so the storefront
 * reads plain rows. These work out who gets what when one changes.
 */
import {
  isPhotoUrl,
  parseMoments,
  slotKey,
  slugify,
  typeKey,
  typeLabel,
  type Bundle,
  type BundleBrand,
  type BundleMoment,
  type BundleProductOption,
  type BundleSlot,
  type MomentsLayout,
} from "@/lib/bundles";

export type BundleSet = {
  id: string;
  brand: BundleBrand;
  slug: string;
  name: string;
  /** What each scent's name ends in. */
  short_name: string;
  shared: Partial<Record<SharedField, unknown>>;
  sort_order: number;
};

/** Settings the scents of a set share unless one overrides them. `moments` is
 *  shared in part: titles, order and pieces, never the photos. */
export const SHARED_FIELDS = [
  "percent_off",
  "benefits_rows",
  "same_scent",
  "sell_short",
  "is_gift",
  "coming_label",
  "remind",
  "moments",
  "moments_layout",
] as const;
export type SharedField = (typeof SHARED_FIELDS)[number];
export const isSharedField = (f: string): f is SharedField => (SHARED_FIELDS as readonly string[]).includes(f);

/** Saved straight to the row, never held as an unpublished draft. */
export const IMMEDIATE_FIELDS = ["status", "slug", "brand", "sort_order"] as const;

/** Moments with their photos moved onto another scent: titles, order and pieces
 *  from `from`; photo and framing kept from whatever `to` had by that id. Pieces
 *  match by their place in the bundle, which is how a set's scents line up. */
export function carryMoments(
  from: { moments: BundleMoment[]; slots: BundleSlot[] },
  to: { moments: BundleMoment[]; slots: BundleSlot[] },
): BundleMoment[] {
  const place = new Map(from.slots.map((s, i) => [slotKey(s), i]));
  return from.moments.map((m, n) => {
    const mine =
      to.moments.find((x) => x.id === m.id) ??
      // Before ids were shared: the same title, or the same spot if it's untitled.
      to.moments.find((x) => !!x.title && x.title === m.title) ??
      (to.moments[n] && !to.moments[n].title ? to.moments[n] : undefined);
    return {
      id: m.id,
      title: m.title,
      image: mine?.image ?? "",
      ...(mine?.focus ? { focus: mine.focus } : {}),
      ...(mine?.focusPhone ? { focusPhone: mine.focusPhone } : {}),
      pieces: m.pieces.flatMap((k) => {
        const i = place.get(k);
        const s = i == null ? undefined : to.slots[i];
        return s ? [slotKey(s)] : [];
      }),
    };
  });
}

/** Two scents whose moments are the same but for their photos. */
export const sameMoments = (a: Pick<Bundle, "moments" | "slots">, b: Pick<Bundle, "moments" | "slots">) =>
  JSON.stringify(carryMoments(a, b)) === JSON.stringify(b.moments);

/**
 * What saving `fields` on one scent changes on the rest of its set. Only shared
 * settings the saved scent doesn't override travel, and only to scents that
 * don't override them either.
 */
export function spreadShared(
  saved: Bundle,
  fields: Record<string, unknown>,
  siblings: Bundle[],
): { shared: Record<string, unknown>; rows: { id: string; fields: Record<string, unknown> }[] } {
  const travels = Object.keys(fields).filter((f) => isSharedField(f) && !saved.overrides.includes(f)) as SharedField[];
  const shared: Record<string, unknown> = {};
  for (const f of travels) if (f !== "moments") shared[f] = fields[f];
  const rows = siblings
    .filter((b) => b.id !== saved.id)
    .map((b) => {
      const out: Record<string, unknown> = {};
      for (const f of travels) {
        if (b.overrides.includes(f)) continue;
        out[f] =
          f === "moments"
            ? carryMoments({ moments: parseMoments(fields.moments), slots: saved.slots }, b)
            : fields[f];
        if (f === "benefits_rows") out.benefits = fields.benefits ?? saved.benefits;
      }
      return { id: b.id, fields: out };
    })
    .filter((r) => Object.keys(r.fields).length > 0);
  return { shared, rows };
}

/**
 * A table edit of some rows. When it covers every scent of a set (or every one
 * that follows the shared value), the shared value itself changes; otherwise
 * those rows get their own.
 */
export function planBulk(
  ids: string[],
  patch: { percent_off?: number | null; status?: Bundle["status"] },
  bundles: Bundle[],
): { rows: { id: string; fields: Record<string, unknown> }[]; sets: { id: string; shared: Record<string, unknown> }[] } {
  const chosen = bundles.filter((b) => ids.includes(b.id));
  const rows = chosen.map((b) => ({ id: b.id, fields: { ...patch } as Record<string, unknown> }));
  const sets: { id: string; shared: Record<string, unknown> }[] = [];
  if ("percent_off" in patch) {
    for (const setId of new Set(chosen.flatMap((b) => (b.set_id ? [b.set_id] : [])))) {
      const members = bundles.filter((b) => b.set_id === setId);
      const whole = members.length > 1 && members.every((b) => ids.includes(b.id));
      if (whole) sets.push({ id: setId, shared: { percent_off: patch.percent_off } });
      for (const r of rows) {
        const b = members.find((x) => x.id === r.id);
        if (!b) continue;
        const rest = b.overrides.filter((f) => f !== "percent_off");
        r.fields.overrides = whole || members.length < 2 ? rest : [...rest, "percent_off"];
      }
    }
  }
  return { rows, sets };
}

/* ─── Making sets and scents ─── */

export type ScentChoice = {
  /** As products carry it: "Lavender". */
  fragrance: string;
  /** As shoppers read it: "Lavender Ylang". */
  label: string;
  slug: string;
  /** One product per type, in order; null where the scent doesn't come in it. */
  products: (BundleProductOption | null)[];
};

/** The scent of a bundle, off its products, when they're all one. */
export function scentOf(b: Pick<Bundle, "slots">, products: BundleProductOption[]): string | null {
  const found = new Set(b.slots.flatMap((s) => (s.kind === "product" ? [products.find((p) => p.part === s.part)?.fragrance ?? ""] : [])));
  return found.size === 1 ? [...found][0] || null : null;
}

/** Products name a scent their own way ("Lavender"); shoppers know it by the name
 *  the bundles already use ("Lavender Ylang"). The commonest one wins. */
export function scentLabels(bundles: Pick<Bundle, "slots" | "scent_label">[], products: BundleProductOption[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const b of bundles) {
    const f = b.scent_label ? scentOf(b, products) : null;
    if (!f) continue;
    const c = counts.get(f) ?? new Map<string, number>();
    c.set(b.scent_label!, (c.get(b.scent_label!) ?? 0) + 1);
    counts.set(f, c);
  }
  return new Map([...counts].map(([f, c]) => [f, [...c].sort((a, b) => b[1] - a[1])[0][0]]));
}

/** Every scent a set of product types could come in, the complete ones first. */
export function scentChoices(types: string[], products: BundleProductOption[], labels: Map<string, string> = new Map()): ScentChoice[] {
  const keys = types.map(typeKey);
  const scents = [...new Set(products.filter((p) => p.fragrance && keys.includes(typeKey(p.form))).map((p) => p.fragrance))];
  return scents
    .map((fragrance) => ({
      fragrance,
      label: labels.get(fragrance) ?? fragrance,
      slug: slugify(labels.get(fragrance) ?? fragrance),
      products: keys.map((k) => products.find((p) => p.fragrance === fragrance && typeKey(p.form) === k) ?? null),
    }))
    .sort(
      (a, b) =>
        Number(b.products.every(Boolean)) - Number(a.products.every(Boolean)) || a.label.localeCompare(b.label),
    );
}

export const isComplete = (c: ScentChoice) => c.products.length > 0 && c.products.every(Boolean);

/** One scent of a set, ready to save as a draft. */
export function scentDraft(
  set: Pick<BundleSet, "brand" | "slug" | "short_name" | "shared">,
  scent: ScentChoice,
  quantities: number[],
  names?: string[],
) {
  return {
    brand: set.brand,
    slug: slugify(`${set.slug}-${scent.slug}`),
    name: `${scent.label} ${set.short_name}`,
    scent_label: scent.label,
    status: "draft" as const,
    slots: scent.products.flatMap((p, i): BundleSlot[] =>
      p ? [{ kind: "product", part: p.part, name: names?.[i] ?? typeLabel(p.form), quantity: quantities[i] ?? 1 }] : [],
    ),
    ...set.shared,
  };
}

/** The product types a set's scents are made of, read off one of its scents. */
export function setTypes(b: Pick<Bundle, "slots">, products: BundleProductOption[]): { types: string[]; quantities: number[]; names: string[] } {
  const out = { types: [] as string[], quantities: [] as number[], names: [] as string[] };
  for (const s of b.slots) {
    const form = s.kind === "product" ? products.find((p) => p.part === s.part)?.form : s.kind === "type" ? s.type : undefined;
    if (!form) continue;
    out.types.push(form);
    out.quantities.push(s.quantity);
    out.names.push(s.name);
  }
  return out;
}

/* ─── What a bundle still needs ─── */

/** The bundle as it will be once its unpublished edits go out. */
export function withDraft(b: Bundle): Bundle {
  return b.draft ? ({ ...b, ...b.draft } as Bundle) : b;
}

export function bundleNeeds(raw: Bundle): string[] {
  const b = withDraft(raw);
  const out: string[] = [];
  if (!b.images.length) out.push("photos");
  if (!b.short_description.trim()) out.push("short description");
  if (!b.long_description.trim()) out.push("description");
  if (b.slots.some((s) => s.kind === "note")) out.push("a real product");
  if (b.moments.some((m) => !m.title.trim() || !isPhotoUrl(m.image) || !m.pieces.length)) out.push("moments finished");
  return out;
}

export const HEIGHT_LABEL: Record<MomentsLayout["height"], string> = { short: "Short", standard: "Standard", tall: "Tall" };
