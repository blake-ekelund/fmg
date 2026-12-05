"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, Check, ExternalLink, Loader2, Plus, Trash2, X } from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import { EditorSkeleton } from "@/components/Skeletons";
import RichTextField from "@/components/products/RichTextField";
import {
  BUNDLE_STATUS_LABEL,
  MAX_BENEFITS,
  parseBenefits,
  piecesPrice,
  saleProblem,
  slugify,
  splitStory,
  type BenefitRow,
  type Bundle,
  type BundlePhoto,
  type BundleStatus,
} from "@/lib/bundles";
import { carryMoments, withDraft, type SharedField } from "@/lib/bundleSets";
import { FIELD_CLS, fmtMoney } from "../discounts/shared";
import BundleMoments from "./BundleMoments";
import BundlePhotos from "./BundlePhotos";
import BundlePieces, { photosOfPieces } from "./BundlePieces";
import BundlePreview from "./BundlePreview";
import ViewOnlyBadge, { ReadOnlyFields, useCanEditCatalog } from "@/components/ViewOnlyBadge";
import {
  MigrationNote,
  STATUS_CHIP,
  STATUS_CHOICES,
  STORES_WITH_BUNDLES,
  STORE_SITE,
  StockLine,
  btnLine,
  btnPrimary,
  cardCls,
  bundleApi,
  errorText,
  labelCls,
  type BundleData,
} from "./shared";

/** How long after the last keystroke an edit is kept. */
const IDLE_MS = 900;

type Patch = Partial<Bundle> & { share_all?: string[] };
type Tab = "details" | "words" | "photos" | "moments";
const TABS: { id: Tab; label: string }[] = [
  { id: "details", label: "Details" },
  { id: "words", label: "Words" },
  { id: "photos", label: "Photos" },
  { id: "moments", label: "Moments" },
];
/** Where a click in the preview goes. */
const FIELD_TAB: Record<string, Tab> = {
  name: "words",
  short_description: "words",
  story: "words",
  benefits: "words",
  photos: "photos",
  price: "details",
  piece: "details",
  moment: "moments",
};

/**
 * One bundle: its settings beside its real page. Edits keep themselves as
 * unpublished changes and show in the preview; shoppers see them on Publish.
 * Settings a set shares go to its other scents when they're published.
 */
export default function BundleEditor({ id }: { id: string }) {
  const router = useRouter();
  const canEdit = useCanEditCatalog(); // customer care sees bundles but never changes them
  const [data, setData] = useState<BundleData | null>(null);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("details");
  const [openMoment, setOpenMoment] = useState(0);
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [justPublished, setJustPublished] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Everything edited here since it last matched the saved bundle, shown as
   *  typed: the server tidies what it keeps, and that mustn't move a cursor. */
  const [local, setLocal] = useState<Patch>({});
  const localRef = useRef<Patch>({});
  /** The part of it not sent yet. */
  const pendingRef = useRef<Patch>({});
  const [unsent, setUnsent] = useState(false);
  const inFlight = useRef<Promise<unknown> | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    let here = true;
    bundleApi<BundleData>("")
      .then((d) => {
        if (!here) return;
        setData(d);
        const b = d.bundles.find((x) => x.id === id) ?? null;
        setBundle(b);
        if (!b) setError("That bundle no longer exists.");
      })
      .catch((e) => here && setError(errorText(e)));
    return () => {
      here = false;
    };
  }, [id]);

  const value = useMemo(() => (bundle ? ({ ...withDraft(bundle), ...local } as Bundle) : null), [bundle, local]);

  /** Back to exactly what's saved. */
  const settle = () => {
    pendingRef.current = {};
    localRef.current = {};
    setLocal({});
    setUnsent(false);
  };

  /** Send what's waiting. Nothing typed meanwhile is lost: it stays on top. */
  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    await inFlight.current?.catch(() => {});
    const sending = pendingRef.current;
    if (!Object.keys(sending).length) return true;
    setSaving(true);
    const call = bundleApi<{ bundle: Bundle }>("", "PATCH", { id, mode: "draft", ...sending });
    inFlight.current = call;
    try {
      const r = await call;
      // Drop only what hasn't been changed again since.
      const left = Object.fromEntries(
        Object.entries(pendingRef.current).filter(([k, v]) => (sending as Record<string, unknown>)[k] !== v),
      ) as Patch;
      pendingRef.current = left;
      setBundle(r.bundle);
      setUnsent(Object.keys(left).length > 0);
      setError(null);
      setVersion((n) => n + 1);
      return true;
    } catch (e) {
      setError(`Your last change isn't saved. ${errorText(e)}`);
      return false;
    } finally {
      inFlight.current = null;
      setSaving(false);
    }
  }, [id]);

  const edit = useCallback(
    (patch: Patch) => {
      if (!canEdit) return;
      pendingRef.current = { ...pendingRef.current, ...patch };
      localRef.current = { ...localRef.current, ...patch };
      setLocal(localRef.current);
      setUnsent(true);
      setJustPublished(false);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), IDLE_MS);
    },
    [flush, canEdit],
  );

  // Leaving with something not kept yet: keep it, or warn.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (Object.keys(pendingRef.current).length) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      void flush();
    };
  }, [flush]);

  const show = useMemo(
    () => (tab === "moments" ? { field: "moment", index: openMoment } : tab === "photos" ? { field: "photos", index: 0 } : null),
    [tab, openMoment],
  );
  const set = data?.sets.find((s) => s.id === value?.set_id) ?? null;
  const siblings = useMemo(
    () => (data && value?.set_id ? data.bundles.filter((b) => b.set_id === value.set_id && b.id !== id) : []),
    [data, value?.set_id, id],
  );

  async function send(body: Record<string, unknown>, after?: () => void) {
    if (!canEdit) return;
    setPublishing(true);
    setError(null);
    try {
      if (!(await flush())) return;
      const r = await bundleApi<{ bundle: Bundle }>("", "PATCH", { id, ...body });
      setBundle(r.bundle);
      settle();
      setVersion((n) => n + 1);
      after?.();
      // Its set's other scents may have changed with it.
      setData(await bundleApi<BundleData>(""));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPublishing(false);
    }
  }

  const onField = useCallback((field: string, index: number | null) => {
    const to = FIELD_TAB[field];
    if (!to) return;
    setTab(to);
    if (field === "moment" && index != null) setOpenMoment(index);
    const target = field === "moment" ? `f-moment-${index ?? 0}` : field === "piece" ? `f-piece-${index ?? 0}` : `f-${field}`;
    // After the tab has drawn.
    window.setTimeout(() => {
      const el = document.getElementById(target);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      el?.focus({ preventScroll: true });
    }, 60);
  }, []);

  if (!value || !bundle || !data) {
    if (!error) {
      return (
        <div className="app-full-height flex flex-col p-4 md:px-6 lg:h-[calc(100vh-4rem)]">
          <PageMeta title="Bundle" />
          <EditorSkeleton fill className="min-h-0 flex-1" label="Loading bundle…" />
        </div>
      );
    }
    return (
      <div className="p-6 md:px-8">
        <PageMeta title="Bundle" />
        <div className="space-y-3">
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
          <Link href="/storefronts/bundles" className={btnLine}>
            <ArrowLeft size={14} /> All bundles
          </Link>
        </div>
      </div>
    );
  }

  const dirty = unsent;
  const waiting = dirty || !!bundle.draft;
  const here = data.products.filter((p) => p.brand === value.brand);
  const notForSale = saleProblem(value);
  const price = piecesPrice(value.slots, here);
  const off = 1 - (Number(value.percent_off) || 0) / 100;
  const story = splitStory(value.story_heading, value.long_description);
  const benefits = parseBenefits(value.benefits_rows, value.benefits);
  const usesSet = siblings.length > 0;
  const own = (f: SharedField) => value.overrides.includes(f);
  const followers = (f: SharedField) => siblings.filter((b) => !b.overrides.includes(f)).length;

  const setOwn = (f: SharedField) => edit({ overrides: [...value.overrides, f] });
  const everyScent = (f: SharedField, fields: Patch) =>
    edit({
      ...fields,
      overrides: value.overrides.filter((x) => x !== f),
      share_all: [...new Set([...((bundle.draft?.share_all as string[] | undefined) ?? []), ...(local.share_all ?? []), f])],
    });
  /** Back to what the rest of the set has. */
  const followSet = (f: SharedField) => {
    const from = siblings.find((b) => !b.overrides.includes(f));
    const overrides = value.overrides.filter((x) => x !== f);
    if (f === "moments") return edit({ overrides, ...(from ? { moments: carryMoments(from, value) } : {}) });
    if (f === "benefits_rows") return edit({ overrides, ...(from ? { benefits_rows: parseBenefits(from.benefits_rows, from.benefits) } : {}) });
    const shared = set?.shared[f] ?? (from ? from[f as keyof Bundle] : undefined);
    edit({ overrides, ...(shared === undefined ? {} : { [f]: shared }) } as Patch);
  };

  const share = (f: SharedField, current: () => Patch) =>
    usesSet ? (
      <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
        {own(f) ? (
          <>
            This scent only.
            {followers(f) > 0 ? (
              <button type="button" onClick={() => followSet(f)} className="underline underline-offset-2 hover:text-ink">
                Use the set&apos;s
              </button>
            ) : null}
            <button type="button" onClick={() => everyScent(f, current())} className="underline underline-offset-2 hover:text-ink">
              Use this on all {siblings.length + 1} scents
            </button>
          </>
        ) : (
          <>
            Shared by {followers(f) + 1} scents.
            <button type="button" onClick={() => setOwn(f)} className="underline underline-offset-2 hover:text-ink">
              This scent only
            </button>
          </>
        )}
      </span>
    ) : null;

  const setPhotos = (update: (photos: BundlePhoto[]) => BundlePhoto[]) => {
    const now = { ...withDraft(bundle), ...localRef.current } as Bundle;
    edit({ images: update(now.images) });
  };
  const setBenefits = (rows: BenefitRow[]) => edit({ benefits_rows: rows });
  /** The older heading-in-the-text becomes its own field on the first edit. */
  const setStory = (patch: { heading?: string; text?: string }) =>
    edit({ story_heading: patch.heading ?? story.heading, long_description: patch.text ?? story.text });

  const card = `space-y-3 p-5 ${cardCls}`;
  const heading = "text-sm font-semibold text-ink";
  const address = `${STORE_SITE[value.brand].host}/bundles/${bundle.slug}`;
  const spreading = usesSet
    ? (Object.keys({ ...(bundle.draft ?? {}), ...pendingRef.current }) as string[]).some(
        (f) => ["percent_off", "benefits_rows", "same_scent", "sell_short", "is_gift", "coming_label", "remind", "moments", "moments_layout"].includes(f) && !value.overrides.includes(f),
      )
    : false;

  return (
    <div className="app-full-height flex flex-col gap-4 p-4 md:px-6 lg:h-[calc(100vh-4rem)]">
      <PageMeta title={value.name || "Bundle"} description={set ? `One scent of ${set.name}.` : "A bundle of its own."} />

      {/* Top bar */}
      <div className={`flex flex-wrap items-center gap-3 px-4 py-2.5 ${cardCls}`}>
        <Link href="/storefronts/bundles" aria-label="All bundles" className="rounded-lg p-1.5 text-ink-muted hover:bg-brand-50/80 hover:text-ink">
          <ArrowLeft size={16} />
        </Link>
        {set && usesSet ? (
          <label className="flex min-w-0 items-center gap-2 text-sm text-ink">
            <span className="truncate font-medium">{set.short_name}</span>
            <select
              value={id}
              aria-label="Scent"
              onChange={async (e) => {
                const to = e.target.value;
                if (await flush()) router.push(`/storefronts/bundles/${to}`);
              }}
              className="max-w-60 rounded-lg border border-brand-900/8 bg-white/75 px-2 py-1.5 text-sm text-ink"
            >
              {[...siblings, bundle]
                .sort((a, b) => a.sort_order - b.sort_order)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.scent_label ?? b.name}
                  </option>
                ))}
            </select>
          </label>
        ) : (
          <span className="truncate text-sm font-medium text-ink">{value.name}</span>
        )}
        <select
          value={bundle.status}
          disabled={publishing || !canEdit}
          aria-label="Status"
          onChange={(e) => {
            const status = e.target.value as BundleStatus;
            const note =
              bundle.status === "draft" && status !== "draft"
                ? `Put ${value.name} on the store as "${BUNDLE_STATUS_LABEL[status]}"?${waiting ? " Its unpublished changes go out with it." : ""}`
                : status === "draft"
                  ? `Take ${value.name} off the store?`
                  : waiting
                    ? "Change the status and publish the waiting changes?"
                    : null;
            if (note && !window.confirm(note)) return;
            void send({ mode: "publish", status }, () => setJustPublished(true));
          }}
          className={clsx("rounded-full border-0 py-1 pl-2.5 pr-7 text-xs font-medium", STATUS_CHIP[bundle.status])}
        >
          {STATUS_CHOICES.map((s) => (
            <option key={s} value={s} disabled={s === "live" && !!notForSale && bundle.status !== "live"}>
              {BUNDLE_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        {bundle.status !== "draft" && STORES_WITH_BUNDLES.includes(value.brand) ? (
          <a href={`https://${address}`} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 text-xs text-ink-muted hover:text-ink">
            <span className="truncate">{address}</span> <ExternalLink size={12} className="shrink-0" />
          </a>
        ) : null}
        <span className="ml-auto flex flex-wrap items-center justify-end gap-3">
          {canEdit ? (
          <>
          <span className="text-xs text-ink-muted" aria-live="polite">
            {saving || dirty ? (
              "Saving…"
            ) : justPublished ? (
              <span className="inline-flex items-center gap-1">
                <Check size={13} /> Published
              </span>
            ) : waiting ? (
              "Saved, not published"
            ) : (
              "Up to date"
            )}
          </span>
          {waiting ? (
            <button
              type="button"
              disabled={publishing}
              onClick={() => {
                if (!window.confirm("Throw away the changes that haven't been published?")) return;
                if (timer.current) window.clearTimeout(timer.current);
                settle();
                void send({ mode: "discard" });
              }}
              className="text-xs text-ink-muted underline underline-offset-2 hover:text-ink"
            >
              Discard
            </button>
          ) : null}
          <button type="button" disabled={!waiting || publishing || uploading} onClick={() => void send({ mode: "publish" }, () => setJustPublished(true))} className={btnPrimary}>
            {publishing || uploading ? <Loader2 size={14} className="animate-spin" /> : null}
            {uploading ? "Uploading…" : bundle.status === "draft" ? "Save to draft" : "Publish"}
          </button>
          </>
          ) : (
            <ViewOnlyBadge />
          )}
        </span>
      </div>
      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</div> : null}
      {!data.setsReady ? <MigrationNote text="Until then nothing here can be saved." /> : null}
      {spreading ? (
        <p className="rounded-xl border border-white/90 bg-white/70 px-4 py-2 text-xs text-ink-secondary shadow-sm">
          Publishing also updates the settings shared with this set&apos;s other scents.
        </p>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(24rem,30rem)_minmax(0,1fr)]">
        {/* Controls */}
        <div className="flex min-h-0 min-w-0 flex-col">
          <div role="tablist" className="mb-3 flex gap-1 rounded-[0.9rem] border border-white/95 bg-white/60 p-1 shadow-sm">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={clsx("flex-1 rounded-lg px-2 py-1.5 text-sm transition", tab === t.id ? "bg-brand-700 font-medium text-white shadow-sm" : "text-ink-muted hover:bg-white/70 hover:text-ink")}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 space-y-4 lg:overflow-y-auto lg:pr-1">
            <ReadOnlyFields on={!canEdit}>
            {tab === "details" ? (
              <>
                {value.slots.length ? <StockLine bundle={value} products={data.products} detailed /> : null}
                <section className={card}>
                  <h2 className={heading}>What&apos;s included</h2>
                  <BundlePieces
                    id={id}
                    brand={value.brand}
                    slots={value.slots}
                    sameScent={value.same_scent}
                    products={data.products}
                    onChange={(slots) => edit({ slots })}
                    onSameScent={(same_scent) => edit({ same_scent })}
                  />
                </section>
                <section className={card}>
                  <h2 className={heading}>Saving</h2>
                  <div className="flex items-center gap-2">
                    <input
                      id="f-price"
                      inputMode="decimal"
                      defaultValue={value.percent_off ?? ""}
                      key={`${id}-${bundle.updated_at}-${own("percent_off")}`}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (e.target.value !== "" && Number.isFinite(n) && n > 0 && n <= 90) edit({ percent_off: n });
                      }}
                      aria-label="Percent off"
                      className={clsx(FIELD_CLS, "!w-20")}
                    />
                    <span className="text-sm text-ink-muted">
                      % off
                      {price.high > 0 ? `: ${fmtMoney(price.low)} separately, ${fmtMoney(price.low * off)} together` : ""}
                    </span>
                  </div>
                  {share("percent_off", () => ({ percent_off: value.percent_off }))}
                  <label className="flex items-start gap-2 text-sm text-ink">
                    <input type="checkbox" className="mt-1" checked={value.sell_short} onChange={(e) => edit({ sell_short: e.target.checked })} />
                    <span>
                      Keep selling when a piece sells out
                      <span className="block text-xs text-ink-muted">The page says what&apos;s sold out, and the rest (two at least) still saves the same percentage.</span>
                    </span>
                  </label>
                  {share("sell_short", () => ({ sell_short: value.sell_short }))}
                  {notForSale ? <p className="text-xs text-warning">Can&apos;t go on sale yet: {notForSale}</p> : null}
                </section>
                <section className={card}>
                  <h2 className={heading}>Where it shows</h2>
                  <div>
                    <label className={labelCls} htmlFor="bundle-set">Set</label>
                    <select id="bundle-set" value={value.set_id ?? ""} onChange={(e) => edit({ set_id: e.target.value || null })} className={FIELD_CLS}>
                      <option value="">None, a single bundle</option>
                      {data.sets
                        .filter((s) => s.brand === value.brand)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  {value.set_id ? (
                    <div>
                      <label className={labelCls} htmlFor="bundle-scent">Scent, as shoppers choose it</label>
                      <input id="bundle-scent" value={value.scent_label ?? ""} onChange={(e) => edit({ scent_label: e.target.value })} className={FIELD_CLS} />
                    </div>
                  ) : null}
                  <div>
                    <label className={labelCls} htmlFor="bundle-slug">Page address</label>
                    <div className="flex items-center gap-1.5">
                      <span className="shrink-0 text-sm text-ink-muted">/bundles/</span>
                      <input
                        id="bundle-slug"
                        key={`${id}-${value.slug}`}
                        defaultValue={value.slug}
                        onBlur={(e) => {
                          const slug = slugify(e.target.value);
                          if (slug && slug !== value.slug) edit({ slug });
                        }}
                        className={FIELD_CLS}
                      />
                    </div>
                    {value.slug !== bundle.slug && bundle.status !== "draft" ? (
                      <p className="mt-1.5 text-xs text-warning">Links to the old address will stop working once this is published.</p>
                    ) : null}
                  </div>
                  <label className="flex items-center gap-2 text-sm text-ink">
                    <input type="checkbox" checked={value.is_gift} onChange={(e) => edit({ is_gift: e.target.checked })} />
                    Feature it in the Gifts + Bundles menu
                  </label>
                  {share("is_gift", () => ({ is_gift: value.is_gift }))}
                  <div>
                    <label className={labelCls} htmlFor="bundle-coming">Launch note, while coming soon</label>
                    <input id="bundle-coming" value={value.coming_label ?? ""} onChange={(e) => edit({ coming_label: e.target.value })} placeholder="Coming 12/2026" className={FIELD_CLS} />
                  </div>
                  {share("coming_label", () => ({ coming_label: value.coming_label }))}
                  <label className="flex items-center gap-2 text-sm text-ink">
                    <input type="checkbox" checked={value.remind} onChange={(e) => edit({ remind: e.target.checked })} />
                    Offer a &ldquo;Remind me&rdquo; email signup while coming soon
                  </label>
                  {share("remind", () => ({ remind: value.remind }))}
                </section>
                <p className="px-1 text-xs text-ink-muted">
                  The saving comes off by itself whenever a bag holds these pieces. A code never comes off an item already in
                  a bundle, only off the rest of the bag. Store credit and free shipping always stack. Wholesale never sees
                  bundles.
                </p>
                <div className="flex items-center justify-end gap-2 pb-2">
                  {confirmDelete ? (
                    <>
                      <span className="text-sm text-ink-muted">Delete this bundle and its page?</span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            pendingRef.current = {};
                            await bundleApi(`?id=${id}`, "DELETE");
                            router.push("/storefronts/bundles");
                          } catch (e) {
                            setError(errorText(e));
                          }
                        }}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white"
                      >
                        Delete
                      </button>
                      <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg px-3 py-1.5 text-sm text-ink-muted hover:text-ink">
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-ink-muted transition hover:bg-red-50 hover:text-red-700">
                      <Trash2 size={14} /> Delete bundle
                    </button>
                  )}
                </div>
              </>
            ) : tab === "words" ? (
              <>
                <section className={card}>
                  <div>
                    <label className={labelCls} htmlFor="f-name">Name</label>
                    <input id="f-name" value={value.name} onChange={(e) => edit({ name: e.target.value })} className={FIELD_CLS} />
                  </div>
                  <RichTextField key={`short-${id}`} id="f-short_description" links label="Short description, beside the photos" value={value.short_description} onChange={(short_description) => edit({ short_description })} rows={4} />
                </section>
                <section className={card}>
                  <h2 className={heading}>The story</h2>
                  <div>
                    <label className={labelCls} htmlFor="f-story">Heading</label>
                    <input id="f-story" value={story.heading} onChange={(e) => setStory({ heading: e.target.value })} placeholder="About this bundle" className={FIELD_CLS} />
                  </div>
                  <RichTextField key={`long-${id}`} links label="Words" value={story.text} onChange={(text) => setStory({ text })} rows={9} />
                </section>
                <section className={card}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className={heading}>Benefits</h2>
                    {share("benefits_rows", () => ({ benefits_rows: benefits }))}
                  </div>
                  <BenefitRows rows={benefits} onChange={setBenefits} />
                </section>
              </>
            ) : tab === "photos" ? (
              <div id="f-photos" tabIndex={-1}>
                <BundlePhotos
                  key={`photos-${id}`}
                  photos={value.images}
                  status={bundle.status}
                  pieces={photosOfPieces(value.slots, here)}
                  onChange={setPhotos}
                  onBusy={setUploading}
                />
              </div>
            ) : (
              <section className={card}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className={heading}>Moments</h2>
                  {share("moments", () => ({ moments: value.moments }))}
                </div>
                {usesSet ? <p className="text-xs text-ink-muted">Titles, order and pieces can be shared. Each scent always has its own photos.</p> : null}
                <BundleMoments
                  moments={value.moments}
                  slots={value.slots}
                  layout={value.moments_layout}
                  open={openMoment}
                  onOpen={setOpenMoment}
                  onChange={(moments) => edit({ moments })}
                  onLayout={(moments_layout) => edit({ moments_layout })}
                />
                {share("moments_layout", () => ({ moments_layout: value.moments_layout })) ? (
                  <div className="border-t border-brand-900/8 pt-3">
                    <p className="text-xs text-ink-muted">Height and opening moment:</p>
                    {share("moments_layout", () => ({ moments_layout: value.moments_layout }))}
                  </div>
                ) : null}
              </section>
            )}
            </ReadOnlyFields>
          </div>
        </div>

        {/* Preview */}
        <div className="h-[80vh] min-h-0 lg:h-auto">
          {STORES_WITH_BUNDLES.includes(value.brand) ? (
            <BundlePreview key={id} id={id} version={version} show={show} onField={onField} />
          ) : (
            <p className="rounded-xl border border-dashed border-brand-900/8 p-6 text-sm text-ink-muted">{STORE_SITE[value.brand].name} doesn&apos;t show bundles yet, so there&apos;s no page to preview.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function BenefitRows({ rows, onChange }: { rows: BenefitRow[]; onChange: (rows: BenefitRow[]) => void }) {
  const set = (i: number, patch: Partial<BenefitRow>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const move = (i: number, j: number) => {
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div id="f-benefits" tabIndex={-1} className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2 rounded-lg border border-brand-900/8 p-2">
          <div className="flex flex-col justify-center">
            <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)} className="text-ink-subtle hover:text-ink disabled:opacity-30">
              <ArrowUp size={13} />
            </button>
            <button type="button" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, i + 1)} className="text-ink-subtle hover:text-ink disabled:opacity-30">
              <ArrowDown size={13} />
            </button>
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <input value={r.title} onChange={(e) => set(i, { title: e.target.value })} placeholder="Title" aria-label="Benefit title" className="w-full rounded border border-transparent px-1.5 py-0.5 text-sm font-medium text-ink hover:border-brand-900/8 focus:border-brand-400 focus:outline-none" />
            <textarea value={r.text} onChange={(e) => set(i, { text: e.target.value })} placeholder="What it does for them" aria-label="Benefit" rows={2} className="w-full resize-y rounded border border-transparent px-1.5 py-0.5 text-sm text-ink hover:border-brand-900/8 focus:border-brand-400 focus:outline-none" />
          </div>
          <button type="button" aria-label={`Remove ${r.title || "this benefit"}`} onClick={() => onChange(rows.filter((_, k) => k !== i))} className="self-start rounded p-1 text-ink-subtle hover:bg-red-50 hover:text-red-700">
            <X size={14} />
          </button>
        </div>
      ))}
      {rows.length < MAX_BENEFITS ? (
        <button type="button" onClick={() => onChange([...rows, { title: "", text: "" }])} className={btnLine}>
          <Plus size={14} /> Add a benefit
        </button>
      ) : null}
    </div>
  );
}
