import { describe, expect, it } from "vitest";
import { tagStorefrontUrl, utmCampaign } from "../utm";
import { buildTrackedHtmlBody, buildTrackedHtmlFromHtml } from "../tracking";

describe("utmCampaign", () => {
  it("slugs a subject and drops merge tags", () => {
    expect(utmCampaign("Holiday gifts are here, {{firstName}}!")).toBe("holiday-gifts-are-here");
  });
  it("is null when nothing usable is left", () => {
    expect(utmCampaign("{{firstName}}")).toBeNull();
    expect(utmCampaign(null)).toBeNull();
  });
});

describe("tagStorefrontUrl", () => {
  it("tags a storefront link", () => {
    expect(tagStorefrontUrl("https://sassyandco.com/shop", { campaign: "Spring Sale" })).toBe(
      "https://sassyandco.com/shop?utm_source=email&utm_medium=email&utm_campaign=spring-sale",
    );
  });
  it("tags www and the NI domain, with no campaign", () => {
    expect(tagStorefrontUrl("https://www.redek.io")).toBe("https://www.redek.io?utm_source=email&utm_medium=email");
  });
  it("leaves other sites alone", () => {
    const url = "https://tools.usps.com/go/TrackConfirmAction?tLabels=123";
    expect(tagStorefrontUrl(url, { campaign: "x" })).toBe(url);
    expect(tagStorefrontUrl("https://sassyandco.com.evil.example/shop")).toBe("https://sassyandco.com.evil.example/shop");
  });
  it("keeps an existing query and fragment", () => {
    expect(tagStorefrontUrl("https://sassyandco.com/cart?bag=abc#top", { campaign: "c" })).toBe(
      "https://sassyandco.com/cart?bag=abc&utm_source=email&utm_medium=email&utm_campaign=c#top",
    );
  });
  it("never overrides tags already on the link", () => {
    const url = "https://sassyandco.com/?utm_source=instagram&utm_medium=social&utm_campaign=bio";
    expect(tagStorefrontUrl(url, { campaign: "other" })).toBe(url);
    expect(tagStorefrontUrl("https://sassyandco.com/?utm_campaign=mine", { campaign: "other" })).toBe(
      "https://sassyandco.com/?utm_campaign=mine&utm_source=email&utm_medium=email",
    );
  });
  it("matches HTML-escaped separators when asked", () => {
    expect(tagStorefrontUrl("https://sassyandco.com/?a=1&amp;b=2", { htmlEscaped: true })).toBe(
      "https://sassyandco.com/?a=1&amp;b=2&amp;utm_source=email&amp;utm_medium=email",
    );
  });
});

describe("tracked links", () => {
  const base = { origin: "https://portal.example.com", messageId: "m1" };
  it("stores the tagged destination for HTML emails, only when a campaign is given", () => {
    const html = '<a href="https://sassyandco.com/shop">Shop</a><a href="https://example.com/x">Other</a>';
    const tagged = buildTrackedHtmlFromHtml({ ...base, html, utmCampaign: "Holiday {{firstName}}" });
    expect(tagged.links[0].original_url).toBe(
      "https://sassyandco.com/shop?utm_source=email&amp;utm_medium=email&amp;utm_campaign=holiday",
    );
    expect(tagged.links[1].original_url).toBe("https://example.com/x");
    expect(buildTrackedHtmlFromHtml({ ...base, html }).links[0].original_url).toBe("https://sassyandco.com/shop");
  });
  it("tags plain-text emails but still shows the link as typed", () => {
    const out = buildTrackedHtmlBody({ ...base, plainText: "See https://www.redek.io/shop.", utmCampaign: null });
    expect(out.links[0].original_url).toBe("https://www.redek.io/shop?utm_source=email&utm_medium=email");
    expect(out.html).toContain(">https://www.redek.io/shop</a>.");
  });
});
