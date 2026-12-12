import { describe, expect, it } from "vitest";
import { emailLogoFor, ensureBrandLogo, knownLogoSize } from "../brandLogo";
import { renderBlocksToEmailHtml } from "../renderBlocks";
import { createDefaultBlock, type EmailBlock, type HeaderBlock } from "@/components/templates/types";

const header = (patch: Partial<HeaderBlock> = {}): EmailBlock =>
  ({ ...(createDefaultBlock("header") as HeaderBlock), ...patch }) as EmailBlock;
const logoOf = (b: EmailBlock) => (b as HeaderBlock).logoUrl;

describe("brand logo in the email header", () => {
  it("picks the light logo on a dark header and the coloured one on a light header", () => {
    expect(emailLogoFor("ni", "#1F3D35").url).toMatch(/ni-logo-cream\.png$/);
    expect(emailLogoFor("ni", "#FBF9F4").url).toMatch(/ni-logo-green\.png$/);
    expect(emailLogoFor("sassy", "#FFFFFF").url).toMatch(/sassy-logo-pink\.png$/);
    expect(emailLogoFor("sassy", "#FF3E86").url).toMatch(/sassy-logo-white\.png$/);
    // An email for both brands is a Natural Inspirations email.
    expect(emailLogoFor("both", "").url).toMatch(/ni-logo-green\.png$/);
  });

  it("fills a text-only header with the logo", () => {
    const out = ensureBrandLogo([header({ bgColor: "#FFFFFF" }), createDefaultBlock("text")], "sassy");
    expect(logoOf(out[0])).toMatch(/sassy-logo-pink\.png$/);
    expect(out).toHaveLength(2);
  });

  it("keeps a logo someone already chose", () => {
    const out = ensureBrandLogo([header({ logoUrl: "https://example.com/mine.png" })], "ni");
    expect(logoOf(out[0])).toBe("https://example.com/mine.png");
  });

  it("adds a header when the email has none, and leaves later headings alone", () => {
    const heading = header({ companyName: "Section Heading" });
    const out = ensureBrandLogo([createDefaultBlock("text"), createDefaultBlock("text"), createDefaultBlock("text"), heading], "ni");
    expect(out).toHaveLength(5);
    expect(out[0].type).toBe("header");
    expect(logoOf(out[0])).toMatch(/ni-logo-cream\.png$/);
    expect(logoOf(out[4])).toBe("");
  });

  it("shows our logos at a set size that fits a 600px email", () => {
    const ni = emailLogoFor("ni", "#1F3D35").url;
    expect(knownLogoSize(ni)!.w).toBeLessThanOrEqual(360);
    expect(knownLogoSize("https://example.com/brand-logos/ni-logo-green.png")).toBeNull();
    const html = renderBlocksToEmailHtml([header({ logoUrl: ni, companyName: "Natural Inspirations" })]);
    expect(html).toContain(`width="${knownLogoSize(ni)!.w}"`);
    expect(html).toContain('alt="Natural Inspirations"');
  });
});
