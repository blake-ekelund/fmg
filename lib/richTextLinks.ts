/**
 * The product-copy rich text (lib/richText.ts), plus links. For bundle words.
 *
 * A link is the one thing with an attribute, so it is handled apart: each is
 * lifted out, its address checked, the rest put through the ordinary sanitizer,
 * and the good ones put back as <a href="…">. Anything else stays text.
 *
 * KEEP IN SYNC with store/ni src/lib/fmg/richTextLinks.ts.
 */
import { isRichText, plainTextToRichText, richTextToPlain, sanitizeRichText } from "@/lib/richText";

/** A page on the store ("/shop"), or a full https or mailto address. */
export function safeHref(raw: string): string | null {
  const href = raw.trim().replace(/&amp;/g, "&");
  if (!href || href.length > 500 || /["'<>\s\\]/.test(href)) return null;
  if (/^\/(?!\/)/.test(href) || /^https:\/\/[^/]+/i.test(href) || /^mailto:[^@]+@[^@]+$/i.test(href)) return href;
  return null;
}

const OPEN = "";
const CLOSE = "";

export function sanitizeWithLinks(input: string): string {
  const hrefs: string[] = [];
  // Private-use characters can't come in with the text and pose as links.
  const lifted = input
    .replace(/[]/g, "")
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attrs: string, inner: string) => {
      const m = attrs.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const href = m ? safeHref(m[1] ?? m[2] ?? "") : null;
      if (!href || !inner.trim()) return inner;
      hrefs.push(href);
      return `${OPEN}${hrefs.length - 1}${OPEN}${inner}${CLOSE}`;
    })
    .replace(/<\/?a\b[^>]*>/gi, "");
  return sanitizeRichText(lifted)
    .replace(/(\d+)/g, (_, n: string) => `<a href="${hrefs[Number(n)].replace(/&/g, "&amp;")}">`)
    .replace(//g, "</a>");
}

/** A saved value (rich, or older plain text) → what the editor shows. */
export const toEditorHtml = (s: string | null | undefined): string =>
  !s ? "" : isRichText(s) || /<a\s/i.test(s) ? sanitizeWithLinks(s) : plainTextToRichText(s);

/** Plain text for places that can't show formatting. */
export const linksToPlain = (s: string | null | undefined): string =>
  richTextToPlain((s ?? "").replace(/<\/?a\b[^>]*>/gi, ""));
