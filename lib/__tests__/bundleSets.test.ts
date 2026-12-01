import { describe, expect, it } from "vitest";
import { benefitsToText, parseBenefits, parseFocus, parseMoments, splitStory, type Bundle, type BundleProductOption } from "@/lib/bundles";
import { bundleNeeds, carryMoments, isComplete, planBulk, scentChoices, scentDraft, scentLabels, spreadShared } from "@/lib/bundleSets";
import { linksToPlain, safeHref, sanitizeWithLinks, toEditorHtml } from "@/lib/richTextLinks";

const bundle = (id: string, part: string, over: Partial<Bundle> = {}): Bundle => ({
  id,
  created_at: "",
  updated_at: "",
  brand: "NI",
  slug: id,
  name: id,
  short_description: "s",
  long_description: "l",
  benefits: "",
  images: [],
  moments: [],
  slots: [
    { kind: "product", part: `W-${part}`, name: "Wash", quantity: 1 },
    { kind: "product", part: `L-${part}`, name: "Lotion", quantity: 1 },
  ],
  same_scent: false,
  sell_short: false,
  percent_off: 10,
  status: "live",
  is_gift: true,
  coming_label: null,
  remind: false,
  sort_order: 0,
  set_id: "set",
  scent_label: id,
  overrides: [],
  draft: null,
  story_heading: null,
  benefits_rows: null,
  moments_layout: null,
  ...over,
});
const PHOTO = "https://vxisjubwezhxfxocoawk.supabase.co/storage/v1/object/public/media-kit/a.jpg";

describe("sharing across a set", () => {
  const a = bundle("a", "01");
  const b = bundle("b", "02");
  const c = bundle("c", "03", { overrides: ["percent_off"], percent_off: 20 });

  it("a shared setting reaches the scents that follow it, and the set", () => {
    const plan = spreadShared(a, { percent_off: 15, short_description: "mine" }, [a, b, c]);
    expect(plan.shared).toEqual({ percent_off: 15 });
    expect(plan.rows).toEqual([{ id: "b", fields: { percent_off: 15 } }]);
  });

  it("a scent with its own value changes nobody else", () => {
    expect(spreadShared(c, { percent_off: 25 }, [a, b])).toEqual({ shared: {}, rows: [] });
  });

  it("benefits carry their older lines with them", () => {
    const rows = [{ title: "Soft", text: "Very" }];
    expect(spreadShared(a, { benefits_rows: rows, benefits: "Soft – Very" }, [b]).rows[0].fields).toEqual({
      benefits_rows: rows,
      benefits: "Soft – Very",
    });
  });

  it("moments share titles, order and pieces, and keep each scent's photo", () => {
    const from = { ...a, moments: [{ id: "x", title: "At the sink", image: PHOTO, pieces: ["L-01"] }] };
    const to = { ...b, moments: [{ id: "x", title: "Old", image: `${PHOTO}2`, focus: { x: 10, y: 20, zoom: 2 }, pieces: [] }] };
    expect(carryMoments(from, to)).toEqual([
      { id: "x", title: "At the sink", image: `${PHOTO}2`, focus: { x: 10, y: 20, zoom: 2 }, pieces: ["L-02"] },
    ]);
    expect(carryMoments(from, b)[0].image).toBe("");
  });
});

describe("table edits", () => {
  const all = [bundle("a", "01"), bundle("b", "02", { overrides: ["percent_off"] }), bundle("solo", "09", { set_id: null })];

  it("the whole set changes the shared percentage", () => {
    const plan = planBulk(["a", "b"], { percent_off: 15 }, all);
    expect(plan.sets).toEqual([{ id: "set", shared: { percent_off: 15 } }]);
    expect(plan.rows.map((r) => r.fields.overrides)).toEqual([[], []]);
  });

  it("part of a set gets its own", () => {
    const plan = planBulk(["a", "solo"], { percent_off: 15 }, all);
    expect(plan.sets).toEqual([]);
    expect(plan.rows).toEqual([
      { id: "a", fields: { percent_off: 15, overrides: ["percent_off"] } },
      { id: "solo", fields: { percent_off: 15 } },
    ]);
  });

  it("status is each scent's own", () => {
    expect(planBulk(["a", "b"], { status: "draft" }, all)).toEqual({
      rows: [{ id: "a", fields: { status: "draft" } }, { id: "b", fields: { status: "draft" } }],
      sets: [],
    });
  });
});

describe("making scents", () => {
  const p = (part: string, fragrance: string, form: string): BundleProductOption => ({
    part, brand: "NI", label: part, fragrance, form, msrp: 20, images: [], sellable: null,
  });
  const products = [p("1", "Cyprès", "Wash"), p("2", "Cyprès", "Lotion"), p("3", "Agave Pear", "Wash")];

  it("lists complete scents first and builds a draft", () => {
    const choices = scentChoices(["Wash", "Lotion"], products);
    expect(choices.map((c) => [c.fragrance, isComplete(c)])).toEqual([["Cyprès", true], ["Agave Pear", false]]);
    const d = scentDraft({ brand: "NI", slug: "sink-set", short_name: "Sink Set", shared: { percent_off: 10 } }, choices[0], [1, 2]);
    expect(d).toMatchObject({ slug: "sink-set-cypres", name: "Cyprès Sink Set", status: "draft", percent_off: 10 });
    expect(d.slots).toEqual([
      { kind: "product", part: "1", name: "Wash", quantity: 1 },
      { kind: "product", part: "2", name: "Lotion", quantity: 2 },
    ]);
  });

  it("uses the scent names shoppers know", () => {
    const named = bundle("x", "0", { scent_label: "Agave Pear Bliss", slots: [{ kind: "product", part: "3", name: "Wash", quantity: 1 }] });
    const c = scentChoices(["Wash"], products, scentLabels([named], products));
    expect(c.map((x) => [x.fragrance, x.label, x.slug])).toEqual([["Agave Pear", "Agave Pear Bliss", "agave-pear-bliss"], ["Cyprès", "Cyprès", "cypres"]]);
  });

  it("says what's missing, counting unpublished edits", () => {
    expect(bundleNeeds(bundle("a", "1"))).toEqual(["photos"]);
    expect(bundleNeeds(bundle("a", "1", { draft: { images: [{ url: PHOTO, when: "always" }] } }))).toEqual([]);
  });
});

describe("words and framing", () => {
  it("links: good ones kept, the rest made plain", () => {
    expect(sanitizeWithLinks('<p>See <a href="/shop" onclick="x()">the <b>shop</b></a></p>')).toBe(
      '<p>See <a href="/shop">the <strong>shop</strong></a></p>',
    );
    for (const href of ["javascript:alert(1)", "//evil.com", "http://a.com", '/a"b', "data:text/html,x"]) {
      expect(safeHref(href)).toBeNull();
    }
    expect(sanitizeWithLinks('<a href="javascript:alert(1)">hi</a><script>x</script>')).not.toMatch(/<(a|script)/);
    const once = sanitizeWithLinks('<p>A &amp; B <a href="https://x.com/?a=1&amp;b=2">go</a></p>');
    expect(sanitizeWithLinks(once)).toBe(once);
    expect(toEditorHtml("One\n\nTwo")).toBe("<p>One</p><p>Two</p>");
    expect(linksToPlain('<p>See <a href="/shop">shop</a></p>')).toBe("See shop");
  });

  it("reads the older heading and benefit lines", () => {
    expect(splitStory(null, "The Spa Classic\n\nTake it with you.")).toEqual({ heading: "The Spa Classic", text: "Take it with you." });
    expect(splitStory(null, "Just a sentence.\n\nMore.").heading).toBe("");
    expect(splitStory("", "The Spa Classic\n\nMore.").heading).toBe("");
    const rows = parseBenefits(null, "Cleanse + Refresh – Wash, gel\nPlain line");
    expect(rows).toEqual([{ title: "Cleanse + Refresh", text: "Wash, gel" }, { title: "", text: "Plain line" }]);
    expect(benefitsToText(rows)).toBe("Cleanse + Refresh – Wash, gel\nPlain line");
  });

  it("keeps framing in range and gives older moments an id", () => {
    expect(parseFocus({ x: -5, y: 400, zoom: 9 })).toEqual({ x: 0, y: 100, zoom: 3 });
    expect(parseFocus({ x: 50, y: 50, zoom: 1 })).toBeUndefined();
    expect(parseMoments([{ title: "A", pieces: ["p"] }])[0]).toEqual({ id: "m1", title: "A", image: "", pieces: ["p"] });
  });
});
