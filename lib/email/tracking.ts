import { randomUUID } from "crypto";
import { tagStorefrontUrl } from "./utm";

/**
 * Convert a user's plain-text email body into tracked HTML.
 *
 * Steps:
 *   1. Detect http(s) URLs and allocate a tracking link id for each.
 *   2. HTML-escape all surrounding text and the link display text.
 *   3. Convert newlines to <br>.
 *   4. Append an invisible 1x1 pixel that hits our pixel endpoint.
 *
 * Returns the HTML body and the list of links we registered, so the caller
 * can persist them in email_message_links for click attribution.
 */

export type TrackedLink = {
  id: string;
  link_index: number;
  original_url: string;
};

export type TrackedBody = {
  html: string;
  links: TrackedLink[];
};

const URL_RE = /https?:\/\/[^\s<>"']+/g;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Rewrite the href of every anchor in already-rendered HTML through the click
 * tracker, and append the open pixel.
 *
 * Used for block templates, which arrive as finished HTML from
 * lib/email/renderBlocks — the plain-text path below can't be reused because
 * it escapes its input, which would turn the markup into visible tags.
 * Anchors are the only thing rewritten; the rest of the document is passed
 * through untouched, so sanitising is the renderer's job, not this one's.
 */
export function buildTrackedHtmlFromHtml(opts: {
  html: string;
  origin: string;
  messageId: string;
  /**
   * Appended just above the pixel, centred to the same column as the content
   * so it reads as part of the design rather than loose markup after the
   * table. Pass the unsubscribe footer here.
   */
  footerHtml?: string;
  footerWidth?: number;
  /**
   * Tag storefront links with utm_source=email, utm_medium=email and this
   * campaign (a template / automation name or the unmerged subject), so the
   * visit shows under Campaigns on /storefronts/analytics. Omit to leave links
   * exactly as written.
   */
  utmCampaign?: string | null;
}): TrackedBody {
  const { html, origin, messageId, footerHtml, footerWidth = 600 } = opts;
  const tagging = opts.utmCampaign !== undefined;
  const links: TrackedLink[] = [];
  let linkIndex = 0;

  const tracked = html.replace(
    /(<a\b[^>]*\bhref\s*=\s*)("([^"]*)"|'([^']*)')/gi,
    (match, prefix: string, _q: string, dq: string | undefined, sq: string | undefined) => {
      const url = dq ?? sq ?? "";
      // Leave anchors we deliberately neutralised, plus in-message jumps.
      if (!/^https?:\/\//i.test(url)) return match;
      // Never route an unsubscribe link through the click tracker: an opt-out
      // is not engagement, and the one link that must always work shouldn't
      // gain a redirect hop. Reached when a template places its own footer
      // ({{unsubscribeUrl}} is substituted before tracking runs).
      if (url.includes("/api/email/unsubscribe")) return match;
      const id = randomUUID();
      const dest = tagging ? tagStorefrontUrl(url, { campaign: opts.utmCampaign, htmlEscaped: true }) : url;
      links.push({ id, link_index: linkIndex++, original_url: dest });
      return `${prefix}"${origin}/api/email/link/${id}"`;
    },
  );

  // The block document is a full-width canvas table wrapping a centred column,
  // so a bare footer div would sit flush-left against the page edge. Wrap it
  // in a matching centred table.
  const footer = footerHtml
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">` +
      `<tr><td align="center" style="padding:0 12px 24px;">` +
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" ` +
      `style="width:100%;max-width:${Math.round(footerWidth)}px;margin:0 auto;">` +
      `<tr><td>${footerHtml}</td></tr></table>` +
      `</td></tr></table>`
    : "";

  const pixel = openPixel(origin, messageId);
  // Slot the footer + pixel just inside </body> so they stay part of the doc.
  const tail = footer + pixel;
  const withTail = /<\/body\s*>/i.test(tracked)
    ? tracked.replace(/<\/body\s*>/i, `${tail}</body>`)
    : tracked + tail;

  return { html: withTail, links };
}

function openPixel(origin: string, messageId: string): string {
  // 1x1 transparent pixel. Hidden via display:none would defeat tracking (some
  // clients skip non-rendered images), so we keep it visible but minimal-size
  // with no styling that hints "tracker".
  const pixelUrl = `${origin}/api/email/pixel/${messageId}.gif`;
  return `<img src="${escapeHtml(pixelUrl)}" width="1" height="1" alt="" style="border:0;outline:none;text-decoration:none;display:block;">`;
}

export function buildTrackedHtmlBody(opts: {
  plainText: string;
  origin: string;
  messageId: string;
  /**
   * Trusted HTML appended after the body — the unsubscribe footer. It is NOT
   * escaped, unlike plainText, so only pass markup this codebase generated.
   */
  footerHtml?: string;
  /** See buildTrackedHtmlFromHtml — tags storefront links for Campaigns. */
  utmCampaign?: string | null;
}): TrackedBody {
  const { plainText, origin, messageId, footerHtml } = opts;
  const tagging = opts.utmCampaign !== undefined;
  const links: TrackedLink[] = [];
  const parts: string[] = [];
  let lastEnd = 0;
  let linkIndex = 0;

  // Reset regex state in case URL_RE was used elsewhere.
  URL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(plainText)) !== null) {
    // Trim trailing punctuation that's almost never part of a URL.
    let url = m[0];
    let trailing = "";
    while (url.length > 1 && /[.,;:!?)\]]/.test(url[url.length - 1])) {
      trailing = url[url.length - 1] + trailing;
      url = url.slice(0, -1);
    }

    // Non-URL text before this match.
    parts.push(escapeHtml(plainText.slice(lastEnd, m.index)));

    const id = randomUUID();
    // The shopper still sees the link as typed; only where it lands is tagged.
    const dest = tagging ? tagStorefrontUrl(url, { campaign: opts.utmCampaign }) : url;
    links.push({ id, link_index: linkIndex++, original_url: dest });
    const trackedHref = `${origin}/api/email/link/${id}`;
    parts.push(
      `<a href="${escapeHtml(trackedHref)}" target="_blank" rel="noopener">${escapeHtml(url)}</a>${escapeHtml(trailing)}`,
    );

    lastEnd = m.index + m[0].length;
  }
  // Tail after the last URL.
  parts.push(escapeHtml(plainText.slice(lastEnd)));

  // Newlines → <br>; preserve runs of whitespace inside lines.
  const body = parts.join("").replace(/\r\n/g, "\n").replace(/\n/g, "<br>\n");

  const pixel = openPixel(origin, messageId);

  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:1.45;color:#111;">` +
    body +
    (footerHtml ?? "") +
    pixel +
    `</body></html>`;

  return { html, links };
}
