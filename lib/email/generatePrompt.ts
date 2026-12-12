/**
 * Build the prompt that asks Claude to compose an email out of OUR block
 * vocabulary — the same blocks and section layouts the editor saves and
 * `renderBlocks` renders. The model's only job is to emit that block JSON;
 * `normalizeBlocks` then guarantees it's valid, so this prompt optimises for
 * good design choices, not for schema safety.
 *
 * Keep the block list here aligned with components/templates/types.ts. Even if
 * it drifts, the normalizer coerces the output — but an accurate list means the
 * model actually uses sections, captions, and promotions instead of guessing.
 */

import { BRAND_PRESETS, type Brand, type Channel, type TemplatePurpose } from "@/components/templates/types";
import { mergeGroupsFor } from "./mergeFields";
import type { ImageCandidate } from "@/lib/generatorImages";
import { productShotsPrompt, type ProductShot } from "./productShots";

const BRAND_VOICE: Record<"ni" | "sassy", string> = {
  ni: "Calm, warm and assured, like a good spa: clean beauty and small daily rituals, for women 35-65. Plain, sensory, specific words (what it smells like, how skin feels after). Elegant through restraint — never gushing, never pretentious, no exclamation marks.",
  sassy: "Bold, playful and confident — a funny best friend with a wink, for women 20-45. Short punchy lines, a joke that lands, product names doing the talking. Cheeky, never try-hard: no 'bestie', 'slay', 'you're welcome' or forced slang.",
};

/**
 * How each brand's email looks: the storefront's own colours (redek.io /
 * sassyandco.com — the values in THEME_TOKENS and BRAND_PRESETS) and what each
 * one is for. The model picks from these and nothing else.
 */
const BRAND_LOOK: Record<"ni" | "sassy", string> = {
  ni: [
    "Site: redek.io. Quiet, airy, botanical. Lots of ivory space, dark green type, one gold detail.",
    "PALETTE — use ONLY these colours:",
    "- #FBF9F4 ivory: the email background and most sections.",
    "- #F2EDE2 linen / #E9EEE7 mist: soft bands and cards, used sparingly to separate sections.",
    "- #1F3D35 spruce: headings, the header bar, the footer, one dark band at most.",
    "- #2A3B35 body text; #5E7068 secondary text and captions.",
    "- #44705F eucalyptus: EVERY button and link (button text #FBF9F4).",
    "- #A8895A gold: small uppercase labels above a heading, thin dividers. Never a button, never body text.",
    'Type: headings in "serif" (the site uses Instrument Serif), body in "sans". Buttons: borderRadius 4.',
  ].join("\n"),
  sassy: [
    "Site: sassyandco.com. Bright white, loud hot-pink type, big confident headlines, playful.",
    "PALETTE — use ONLY these colours:",
    "- #FFFFFF white: the email background and most sections.",
    "- #F1E6E4 blush: soft bands and cards.",
    "- #FF3E86 hot pink: big headlines, the header name, EVERY button (button text #FFFFFF), one bold band at most.",
    "- #B3295C deep rose: links and a highlighted word.",
    "- #1A1A1A headings where pink would be too much; #2E2428 body text; #6E5F66 secondary text.",
    "- #761E0B burgundy: thin borders and small details only.",
    'Type: everything in "sans", headlines big and bold. Buttons: borderRadius 999 (pill).',
  ].join("\n"),
};

export type LibraryImage = { url: string; title: string | null; alt: string | null; description: string | null };

export type GenerateInput = {
  brand: Brand;
  channel: Channel;
  purpose: TemplatePurpose[];
  /** The user's free-text description of the email they want. */
  prompt: string;
  /** Optional working title for context. */
  name?: string;
  /** Images the model may place: Image Library + the brand's Unsplash collection. */
  images?: ImageCandidate[];
  /** Image URLs the user asked for by name. Each is also in `images`; the model must place them all. */
  requestedImages?: string[];
  /** The featured products' own photos (not in `images`): each goes on its product. */
  productShots?: ProductShot[];
};

function brandBlock(brand: Brand): string {
  // An email for both brands is a Natural Inspirations email that also
  // features Sassy: NI's look and voice throughout, one palette, one design.
  const key = brand === "both" ? "ni" : brand;
  const p = BRAND_PRESETS[key];
  return [
    brand === "both"
      ? `Brand: BOTH brands in one email. Design and write it as a ${p.name} email — its palette, type and voice from top to bottom — that also features Sassy products. Do NOT switch to pink or to Sassy's voice for the Sassy part, and do not split the email into two halves with two looks. Header name: "${p.name}".`
      : `Brand: ${p.name}`,
    `Tagline: "${p.tagline}"`,
    `Voice: ${BRAND_VOICE[key]}`,
    BRAND_LOOK[key],
  ].join("\n");
}

/** The block + layout vocabulary. Compact JSON shapes, one per line.
    Exported so the grade-fix prompt speaks the same block language. */
export const BLOCK_VOCAB = `
BLOCKS (emit an ordered array; every block needs a unique "id" like "b1"):

• header   {"id","type":"header","logoUrl":"","companyName":"...","bgColor":"#hex","textColor":"#hex","padding":20}
• text     {"id","type":"text","html":"<p>...</p>","fontSize":15,"fontFamily":"sans|serif|mono","textAlign":"left|center|right","textColor":"#hex","bgColor":"#hex","padding":20}
• button   {"id","type":"button","text":"Shop Now","url":"https://...","bgColor":"#hex","textColor":"#hex","align":"left|center|right","borderRadius":8,"fontSize":16,"padding":20}
• image    {"id","type":"image","src":"<URL or empty>","alt":"...","width":"full|half|third","align":"center","linkUrl":"","borderRadius":0,"padding":10}
• caption  {"id","type":"caption","imageUrl":"<URL or empty>","alt":"...","heading":"...","subheading":"...","layout":"overlay|below|above","textAlign":"center","verticalAlign":"middle","textColor":"#hex","bgColor":"#hex","scrim":30,"fontSize":26,"minHeight":220,"padding":0}
• hero     {"id","type":"hero","imageUrl":"<URL or empty>","heading":"...","subheading":"...","buttonText":"...","buttonUrl":"https://...","overlay":true,"textColor":"#hex","padding":0}
• product  {"id","type":"product","imageUrl":"<URL or empty>","name":"...","description":"...","price":"$24.00","buttonText":"Shop Now","buttonUrl":"https://...","bgColor":"#hex","padding":20}
• promotion{"id","type":"promotion","headline":"...","description":"...","promoCode":"CODE","discountLabel":"20% OFF","expiresLabel":"Ends April 30","buttonText":"Shop Now","buttonUrl":"https://...","bgColor":"#hex","accentColor":"#hex","textColor":"#hex","padding":24}
• divider  {"id","type":"divider","color":"#e5e7eb","thickness":1,"style":"solid","padding":10}
• spacer   {"id","type":"spacer","height":24}
• social   {"id","type":"social","align":"center","facebook":"","instagram":"","tiktok":"","website":"","padding":20}
• footer   {"id","type":"footer","text":"You're receiving this because you're a Fragrance Marketing Group customer.","unsubscribeLabel":"Unsubscribe","bgColor":"#hex","textColor":"#hex","linkColor":"#hex","fontSize":12,"textAlign":"center","padding":20} — compliance footer; the unsubscribe link is wired automatically. Optional: a plain fallback is auto-appended when absent.

LAYOUTS — a "section" is a 1–3 column container with its own background; each column holds a stack of the blocks above. THIS is how you build side-by-side layouts (e.g. two products, or image beside text):
• section  {"id","type":"section","bgColor":"","bgImage":"","padding":24,"gap":20,"stackOnMobile":true,"verticalAlign":"middle","columns":[ {"weight":1,"bgColor":"","verticalAlign":"middle","padding":12,"blocks":[ ...blocks... ]}, ... ]}

Common section shapes: image + text (two columns, an image block beside a header+text+button stack); two/three product columns; a full-width coloured band (one column, section bgColor set).

SPACING: any block or section may include "marginTop"/"marginBottom" (px, may be negative to tuck closer). Positive space renders in every inbox; negative overlap is best-effort.
`.trim();

function imagesBlock(images: ImageCandidate[], requested: string[] = []): string {
  if (!images.length) {
    return `No hosted brand images are available. Leave every "src"/"imageUrl" as "" (the user adds images later). Prefer CAPTION blocks with a brand bgColor over empty image/hero blocks, since a caption still reads with no image.`;
  }
  const line = (im: ImageCandidate) =>
    `- ${im.url}  (${[im.title, im.description || im.alt].filter(Boolean).join(" — ") || "no description"})`;
  const asked = requested.flatMap((u) => images.filter((i) => i.url === u));
  const ours = images.filter((i) => i.source === "library" && !requested.includes(i.url));
  const stock = images.filter((i) => i.source === "unsplash" && !requested.includes(i.url));
  const parts = [
    `AVAILABLE BRAND IMAGES — copy URLs exactly, character for character; any other URL is discarded. Use them where they fit; if none fit, leave the field "" or use a caption block on a brand colour.`,
  ];
  if (asked.length) {
    parts.push(
      `IMAGES THE USER CHOSE — you MUST use every one of these, each exactly once, and build the email around them. They are listed most important first: the first is the hero (or the lead caption image) unless the brief says otherwise; give the rest real prominence (image, caption, section or product blocks), never a small afterthought. They are our own brand images, so they are allowed in any block. Add other images only if the layout still needs them:\n${asked.map(line).join("\n")}`,
    );
  }
  if (ours.length) {
    parts.push(`OUR BRAND IMAGES (products, packaging, logos — the only images allowed in product, columns and header blocks):\n${ours.map(line).join("\n")}`);
  }
  if (stock.length) {
    parts.push(
      `BRAND MOOD PHOTOGRAPHY from our Unsplash collection (lifestyle and atmosphere — for image, hero, caption and section backgrounds; NEVER in product, columns or header blocks; the photographer credit is added to the footer automatically):\n${stock.map(line).join("\n")}`,
    );
  }
  return parts.join("\n\n");
}

export type ReviseInput = {
  brand: Brand;
  channel: Channel;
  /** The email as it is saved now. */
  current: { subject: string; preview_text: string; blocks: unknown[] };
  /** What to change, in plain words. */
  changes: string;
  /** Images the change asks for (already checked against the Image Library). */
  requested?: ImageCandidate[];
  /** Product photos to put on the products the change names. */
  productShots?: ProductShot[];
};

/**
 * Ask for an EDIT of a saved email: the same blocks back with only the asked-for
 * changes made. Everything not mentioned must come back untouched, so a small
 * request ("put the logo in the header") doesn't rewrite the email.
 */
export function buildRevisePrompt(input: ReviseInput): string {
  const mergeTokens = mergeGroupsFor(input.channel)
    .flatMap((g) => g.fields.map((f) => `{{${f.key}}}`))
    .join(", ");
  const requested = input.requested ?? [];
  const images = requested.length
    ? `IMAGES TO USE FOR THIS CHANGE — our own brand images, allowed in any block including the header logo. Copy URLs exactly:\n${requested
        .map((im) => `- ${im.url}  (${[im.title, im.description || im.alt].filter(Boolean).join(" — ") || "no description"})`)
        .join("\n")}`
    : `No new images were supplied${input.productShots?.length ? " apart from the product photos below" : ""}. Keep the image URLs already in the email exactly as they are; you may move or remove them if the change asks, but never write a URL that is not already in the email${input.productShots?.length ? " or listed below" : ""}.`;
  const shots = productShotsPrompt(input.productShots ?? []);

  return `You are an expert email designer editing an existing marketing email in our email builder. Make the requested changes and nothing else.

${brandBlock(input.brand)}

THE EMAIL NOW (JSON):
${JSON.stringify(input.current)}

THE CHANGES TO MAKE:
"""
${input.changes}
"""

${BLOCK_VOCAB}

${images}${shots ? `\n\n${shots}` : ""}

RULES
- Change ONLY what the request asks for. Every block, word, colour, link, image and setting the request does not mention comes back exactly as it is, in the same order.
- Keep each existing block's "id". Give new blocks new unique ids.
- Return the COMPLETE email: every block, not just the ones you touched.
- A logo in the header goes in the header block's "logoUrl" (keep "companyName" as the fallback text). Keep the email's first header block and whatever logo it has unless the request is about the logo; if you change the header's bgColor, set "logoUrl" to "" so the right version of the logo is placed again.
- A product block has one "name" and one "description". When the request wants a second, smaller line under a product's name (a scent, a size), replace that product block with: an image block (the same photo), a text block for the name, a smaller text block (fontSize 12–13, the palette's secondary text colour) for the second line, then text for the description and price — keeping the button if there was one. Do the same for every product so they match.
- Stay inside the brand palette and voice above for anything you add. Never use emojis. Do not invent facts (prices, dates, codes, product names) that are not in the email or the request.
- Change the subject or preview text only if the request asks, or if they would now be wrong.
- Merge fields allowed, verbatim: ${mergeTokens || "none"}.

Return ONLY valid JSON, no prose or code fences, in exactly this shape:
{"subject":"...","preview_text":"...","blocks":[ ... ],"summary":"one short sentence saying what you changed"}`;
}

export function buildGeneratePrompt(input: GenerateInput): string {
  const mergeTokens = mergeGroupsFor(input.channel)
    .flatMap((g) => g.fields.map((f) => `{{${f.key}}} (${f.label})`))
    .join(", ");

  const audience =
    input.channel === "wholesale" ? "wholesale retail buyers/accounts"
    : input.channel === "d2c" ? "direct-to-consumer shoppers"
    : "a general audience (wholesale + D2C)";

  return `You are an expert email marketing designer and copywriter. Compose a complete marketing email as a structured array of blocks for our email builder.

${brandBlock(input.brand)}

Audience: ${audience}.
Purpose: ${input.purpose.join(", ") || "general"}.
${input.name ? `Working title: ${input.name}\n` : ""}
What the user wants:
"""
${input.prompt}
"""

${BLOCK_VOCAB}

${imagesBlock(input.images ?? [], input.requestedImages ?? [])}${input.productShots?.length ? `\n\n${productShotsPrompt(input.productShots)}` : ""}

MERGE FIELDS — you may personalise with these exact tokens; they're substituted at send. Only use tokens from this list, verbatim: ${mergeTokens || "none"}.

Design it the way a senior email designer at a premium beauty brand would: one idea, generous space, few elements, every one earning its place. A short, calm email beats a long busy one.

STRUCTURE
- The email opens with a header block. Leave its "logoUrl" as "": the brand's logo is placed there automatically, in the version that reads on the header's bgColor. Set "companyName" to the brand name (it is the fallback when images are blocked) and pick the header's bgColor from the palette. Never write the brand name as a text headline in place of the header.
- ONE goal and ONE primary call to action for the whole email. The same button (same words, same link) may appear twice: once near the top, once at the end. No other competing buttons.
- 6 to 10 top-level blocks, about what fits in two phone screens. In order: header → one lead image with the headline → a short intro → ONE main content section (the offer, or 2–4 products, or a story) → the button → footer. Leave things out before you add a second content section.
- Never build an email in two halves (two brands, two themes). One design, top to bottom.
- Space comes from padding (24–32 on text, 28–36 on sections), not from spacer blocks. Use a spacer or a divider at most once.

COLOUR AND TYPE
- Colours come ONLY from the PALETTE above, used for the jobs it gives them. Never invent a colour: no browns, purples, navies or greys that are not in the list. Set bgColor on every block so no stray white bands appear (the default is white).
- Mostly light backgrounds with dark text. At most ONE dark or bold-coloured band in the whole email.
- Every button is the palette's button colour, with the border radius given above.
- Headline: one, in a text or caption block. Text sizes: headline 28–34, section heading 20–22, body 15–16, small print 12–13. Body copy left-aligned or centred consistently — don't mix.

IMAGES
- Do NOT use the "hero" block: it draws a fixed dark panel that is not a brand colour. For a headline on a photo use a CAPTION block (layout "overlay", minHeight 280–340, scrim 25–40); for a photo with the headline under it use an image block followed by a text block.
- Read each image's description and file name before placing it. Wide website banners and lifestyle photos go ONLY in full-width slots (caption, full-width image, section background). They must never be squeezed into a product card or a narrow column.
- A product block gets a photo ONLY if the list has a photo of that exact product. Otherwise leave its imageUrl "" — a clean card with no photo is better than the wrong photo.
- Never use the same image twice. Never use one brand's photo for the other brand's product.
- Product grids: 2 columns (never 3), 2 or 4 products, each column the same shape. Fewer than 2 good product photos → present the products as a short text list instead (photos listed under PRODUCT PHOTOS count as good product photos).
- Give every image real alt text describing what it shows.

COPY
- Write like a person at the brand writing to one customer. Lead with the single most useful thing: the offer, the product, or the reason to care. Say it in the headline.
- Be specific: real product names from the brief, real scents, sizes, prices, dates and the exact code. If the brief does not give a fact (a price, a product, a deadline), do NOT make one up — write around it.
- Short: headline up to 8 words, intro 1–2 sentences, product descriptions one line (up to 12 words). No paragraph longer than 3 lines on a phone.
- No filler and no stock marketing phrases: "soften into the season", "don't miss out", "tap below before the clock runs out", "treat yourself", "we're excited to", "look no further", "elevate". No exclamation marks unless the brand voice above allows them.
- Button text says what happens: "Shop best sellers", "Get 15% off" — 2 to 4 words, not "Click here" and not the discount code.
- If there is a discount code, show it ONCE in a promotion block, and say the same deadline everywhere it is mentioned.
- NEVER use emojis. Use typographic symbols (•, —, →, ★) sparingly.
- Write real, finished copy — no placeholders like "lorem" or "[insert]".
- Only use image URLs from the AVAILABLE BRAND IMAGES list; otherwise leave image fields "".

Subject: 30–45 characters, specific, sentence case, no ALL CAPS, no "!" — say what is inside. Preview text: 40–90 characters that add something the subject did not say.

Before you answer, check your draft against STRUCTURE, COLOUR AND TYPE, IMAGES and COPY, and fix anything that breaks a rule.

Return ONLY valid JSON, no prose or code fences, in exactly this shape:
{"subject":"...","preview_text":"...","blocks":[ ... ]}`;
}
