/**
 * UTM tags for links in our emails that point at the storefronts.
 *
 * The storefronts' own tracker reads utm_source / utm_medium / utm_campaign off
 * the landing URL (see /storefronts/analytics → Campaigns). An email click
 * arrives with no referrer — mail apps don't send one, and our click redirect
 * doesn't add one — so without tags, every visit from an email looks "direct".
 *
 * Only storefront links are tagged: the tags mean nothing to anyone else's
 * site, and appending parameters to a carrier-tracking or third-party URL can
 * break it. Tags already on a link are left alone, so a hand-tagged link wins.
 */

const STOREFRONT_HOSTS = new Set(["sassyandco.com", "redek.io", "naturalinspirations.com"]);

export const EMAIL_UTM_SOURCE = "email";
export const EMAIL_UTM_MEDIUM = "email";

/**
 * A campaign name fit for a URL, from a template / automation name or an
 * unmerged subject line: merge tags dropped, lowercased, words joined by "-".
 * "Holiday gifts are here, {{firstName}}!" → "holiday-gifts-are-here".
 */
export function utmCampaign(name: string | null | undefined): string | null {
  const slug = (name ?? "")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return slug || null;
}

function isStorefrontUrl(url: string): boolean {
  const m = /^https?:\/\/([^/?#:]+)/i.exec(url);
  if (!m) return false;
  return STOREFRONT_HOSTS.has(m[1].toLowerCase().replace(/^www\./, ""));
}

/**
 * Add the email UTM tags to a storefront URL; any other URL comes back as-is.
 *
 * Works on the string rather than through `new URL()` on purpose: hrefs lifted
 * out of rendered HTML carry `&amp;` separators, and round-tripping those
 * through a URL parser would mangle the existing query. Pass `htmlEscaped` for
 * such an href so the added separators match.
 */
export function tagStorefrontUrl(
  url: string,
  opts: { campaign?: string | null; htmlEscaped?: boolean } = {},
): string {
  if (!isStorefrontUrl(url)) return url;

  const hashAt = url.indexOf("#");
  const base = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  const has = (key: string) => new RegExp(`[?&](?:amp;)?${key}=`, "i").test(base);

  const add: string[] = [];
  if (!has("utm_source")) add.push(`utm_source=${EMAIL_UTM_SOURCE}`);
  if (!has("utm_medium")) add.push(`utm_medium=${EMAIL_UTM_MEDIUM}`);
  const campaign = utmCampaign(opts.campaign);
  if (campaign && !has("utm_campaign")) add.push(`utm_campaign=${campaign}`);
  if (add.length === 0) return url;

  const amp = opts.htmlEscaped ? "&amp;" : "&";
  const lead = base.includes("?") ? (/[?&]$|&amp;$/.test(base) ? "" : amp) : "?";
  return base + lead + add.join(amp) + hash;
}
