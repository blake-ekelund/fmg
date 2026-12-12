import { describe, expect, it } from "vitest";
import { fillProductPhotos, productShotsPrompt, readProductShots, type ProductShot } from "../productShots";
import { createDefaultBlock, createSectionPreset, type EmailBlock, type ProductBlock, type SectionBlock } from "@/components/templates/types";

const card = (name: string, imageUrl = ""): EmailBlock => ({ ...(createDefaultBlock("product") as ProductBlock), name, imageUrl }) as EmailBlock;
const shot = (product: string, file: string): ProductShot => ({ product, url: `https://x.supabase.co/storage/v1/object/public/media-kit/${file}` });
const img = (b: EmailBlock) => (b as ProductBlock).imageUrl;

describe("product photos in a built email", () => {
  it("reads only well-formed entries, once each", () => {
    const got = readProductShots([
      { product: "Body Butter", url: "https://a/b.png", price: "$28", fragrance: "Lavender" },
      { product: "Body Butter again", url: "https://a/b.png" },
      { product: "", url: "https://a/c.png" },
      { product: "No link", url: "javascript:alert(1)" },
      "nonsense",
    ]);
    expect(got).toEqual([{ product: "Body Butter", url: "https://a/b.png", price: "$28", fragrance: "Lavender", size: null, retailPrice: null, priceFor: "d2c" }]);
    expect(readProductShots("nope")).toEqual([]);
  });

  it("tells the writer which photo belongs to which product", () => {
    const text = productShotsPrompt([{ ...shot("Ho Ho Glow", "hoho.png"), fragrance: "Mistletoe Mint", size: "2oz", price: "$15" }]);
    expect(text).toContain("Ho Ho Glow (fragrance: Mistletoe Mint, size: 2oz, price: $15) → https://x.supabase.co/storage/v1/object/public/media-kit/hoho.png");
    expect(productShotsPrompt([])).toBe("");
  });

  it("gives wholesale buyers the wholesale price and both audiences no price", () => {
    const base = { ...shot("Body Butter", "butter.png"), size: "12oz" };
    const ws = productShotsPrompt([{ ...base, price: "$12", retailPrice: "$28", priceFor: "wholesale" }]);
    expect(ws).toContain("wholesale price: $12, suggested retail: $28");
    expect(ws).toContain("never the retail price");
    const noWs = productShotsPrompt([{ ...base, price: null, retailPrice: "$24", priceFor: "wholesale" }]);
    expect(noWs).toContain("size: 12oz, no price, suggested retail: $24");
    const both = productShotsPrompt([{ ...base, price: null, priceFor: "both" }]);
    expect(both).toContain("state no prices");
    expect(both).not.toContain("$");
  });

  it("fills an empty card with its own product's photo, also inside columns", () => {
    const section = createSectionPreset("twoCol") as SectionBlock;
    section.columns[0].blocks = [card("Ho Ho Glow Mini Hand Crème")];
    section.columns[1].blocks = [card("Holly Dazed")];
    const shots = [shot("Holly Dazed", "holly.png"), shot("Ho Ho Glow", "hoho.png")];
    const out = fillProductPhotos([section], shots);
    const cols = (out.blocks[0] as SectionBlock).columns;
    expect(img(cols[0].blocks[0])).toMatch(/hoho\.png$/);
    expect(img(cols[1].blocks[0])).toMatch(/holly\.png$/);
    expect(out.missing).toEqual([]);
  });

  it("keeps a photo that is already there and never uses one photo twice", () => {
    const shots = [shot("Body Butter", "butter.png")];
    const out = fillProductPhotos([card("Body Butter", shots[0].url), card("Body Butter")], shots);
    expect(img(out.blocks[1])).toBe("");
    const kept = fillProductPhotos([card("Body Butter", "https://other/pic.png")], shots);
    expect(img(kept.blocks[0])).toBe("https://other/pic.png");
    expect(kept.missing).toEqual(["Body Butter"]);
  });

  it("prefers the closest name and reports products with no card", () => {
    const shots = [shot("Body Butter", "butter.png"), shot("Mini Body Butter", "mini.png"), shot("Bath + Shower Gel", "gel.png")];
    const out = fillProductPhotos([card("Mini Body Butter"), card("Body Butter")], shots);
    expect(img(out.blocks[0])).toMatch(/mini\.png$/);
    expect(img(out.blocks[1])).toMatch(/butter\.png$/);
    expect(out.missing).toEqual(["Bath + Shower Gel"]);
  });
});
