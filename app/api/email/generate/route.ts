import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { requireInternalUser } from "@/lib/email/server-auth";
import { normalizeBlocks } from "@/lib/email/normalizeBlocks";
import { checkEmailImages } from "@/lib/email/generateImages";
import { gatherImageCandidates, type ImageCandidate } from "@/lib/generatorImages";
import { libraryImagesByUrl } from "@/lib/email/libraryImages";
import { trackUnsplashDownload } from "@/lib/unsplash";
import { buildGeneratePrompt, buildRevisePrompt, type GenerateInput } from "@/lib/email/generatePrompt";
import { ensureBrandLogo } from "@/lib/email/brandLogo";
import { fillProductPhotos, readProductShots } from "@/lib/email/productShots";
import type { Brand, Channel, TemplatePurpose } from "@/components/templates/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "claude-opus-5-5";
const MAX_PROMPT_CHARS = 4000;

/**
 * POST /api/email/generate
 *
 * Body: { brand, channel, purpose[], prompt, name?, use_images?[], product_images?[] }
 *   product_images — { product, url, fragrance?, size?, price? } for each product
 *   the email features (Sage looks them up in the catalog). Each photo goes on
 *   its own product card; a card the model leaves empty is filled afterwards.
 *   use_images — Image Library URLs the email must use (Sage passes the photos
 *   someone asked for). Only URLs in our own buckets count; the rest are dropped.
 * Returns: { subject, previewText, blocks, images_missing? } — a full email composed from our
 * block/section vocabulary, validated by normalizeBlocks so it always opens
 * cleanly in the builder. Does NOT write the DB — the caller seeds a draft.
 *
 * With `revise: { subject, preview_text, blocks }` it EDITS that email instead:
 * `prompt` is the change to make, and the same shape comes back with only that
 * change applied, plus `summary` (one sentence on what changed). Images already
 * in the email are kept; new ones come only from use_images.
 */

/** Every image URL a saved email already uses, so an edit may keep them. */
function imageUrlsIn(blocks: unknown): string[] {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    if (!v || typeof v !== "object") return;
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (typeof val === "string") {
        if (["src", "imageUrl", "logoUrl", "bgImage"].includes(k) && val.trim()) out.add(val.trim());
      } else walk(val);
    }
  };
  walk(blocks);
  return [...out];
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    return NextResponse.json(
      { error: "AI generation isn't configured (ANTHROPIC_API_KEY is missing on the server)." },
      { status: 400 },
    );
  }

  let body: {
    brand?: string;
    channel?: string;
    purpose?: unknown;
    prompt?: string;
    name?: string;
    use_images?: unknown;
    product_images?: unknown;
    revise?: { subject?: unknown; preview_text?: unknown; blocks?: unknown };
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const prompt = (body.prompt ?? "").trim().slice(0, MAX_PROMPT_CHARS);
  if (!prompt) {
    return NextResponse.json({ error: "Describe the email you want to generate." }, { status: 400 });
  }

  const revise = body.revise && typeof body.revise === "object" ? body.revise : null;
  const current = revise ? normalizeBlocks(revise.blocks) : [];
  if (revise && current.length === 0) {
    return NextResponse.json({ error: "This email has no blocks to change. Open it in the editor instead." }, { status: 400 });
  }

  const brand = (["ni", "sassy", "both"].includes(body.brand ?? "") ? body.brand : "both") as Brand;

  // Photos the user asked for go in front of the usual candidates, as our own
  // (library) images, so they pass the same "only URLs we offered" check.
  const [candidates, chosen] = await Promise.all([
    // An edit keeps the email's own images and adds only what was asked for.
    revise ? Promise.resolve([] as ImageCandidate[]) : gatherImageCandidates([brand]),
    libraryImagesByUrl(
      Array.isArray(body.use_images) ? body.use_images.filter((u): u is string => typeof u === "string").slice(0, 8) : [],
    ),
  ]);
  const requested: ImageCandidate[] = chosen.map((c) => ({ ...c, source: "library" }));
  const requestedUrls = requested.map((r) => r.url);
  // Product photos: only ones in our own buckets (the same check as use_images).
  const askedShots = readProductShots(body.product_images);
  const ourShotUrls = new Set((await libraryImagesByUrl(askedShots.map((s) => s.url))).map((x) => x.url));
  const productShots = askedShots.filter((s) => ourShotUrls.has(s.url));
  const shotCandidates: ImageCandidate[] = productShots
    .filter((s) => !requestedUrls.includes(s.url))
    .map((s) => ({ url: s.url, title: `Product photo: ${s.product}`, alt: null, description: null, source: "library" }));
  const shotUrls = shotCandidates.map((s) => s.url);
  const input: GenerateInput = {
    brand,
    channel: (["wholesale", "d2c", "both"].includes(body.channel ?? "") ? body.channel : "both") as Channel,
    purpose: (Array.isArray(body.purpose) ? body.purpose.filter((p) => typeof p === "string") : []) as TemplatePurpose[],
    prompt,
    name: typeof body.name === "string" ? body.name.slice(0, 120) : undefined,
    // Tagged Image Library photos + the brand's Unsplash collection ("both" = both).
    images: [...requested, ...candidates.filter((c) => !requestedUrls.includes(c.url) && !shotUrls.includes(c.url))],
    requestedImages: requestedUrls,
    productShots,
  };
  // What the result may contain. For an edit: the photos asked for, plus every
  // image the email already had (treated as ours, wherever it sits).
  const allowed: ImageCandidate[] = revise
    ? [
        ...requested,
        ...shotCandidates,
        ...imageUrlsIn(current)
          .filter((u) => !requestedUrls.includes(u) && !shotUrls.includes(u))
          .map((url): ImageCandidate => ({ url, title: null, alt: null, description: null, source: "library" })),
      ]
    : [...(input.images ?? []), ...shotCandidates];
  const text0 = (v: unknown) => (typeof v === "string" ? v : "");
  const message = revise
    ? buildRevisePrompt({
        brand,
        channel: input.channel,
        current: { subject: text0(revise.subject), preview_text: text0(revise.preview_text), blocks: current },
        changes: prompt,
        requested,
        productShots,
      })
    : buildGeneratePrompt(input);

  let text: string;
  try {
    const client = new Anthropic();
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: revise ? 12000 : 8000,
      messages: [{ role: "user", content: message }],
    });
    text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "AI generation failed." },
      { status: 502 },
    );
  }

  // Claude may wrap JSON in prose or a code fence — extract the object.
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) {
    return NextResponse.json({ error: "Couldn't read the generated email. Try again." }, { status: 502 });
  }
  let parsed: { subject?: unknown; preview_text?: unknown; blocks?: unknown; summary?: unknown };
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    return NextResponse.json({ error: "The generated email wasn't valid. Try again." }, { status: 502 });
  }

  const normalized = normalizeBlocks(parsed.blocks);
  if (normalized.length === 0) {
    return NextResponse.json(
      { error: "The AI didn't produce any usable blocks. Try rephrasing your description." },
      { status: 422 },
    );
  }

  // Every image URL must be one we offered; Unsplash photos get a credit line
  // and are reported as used.
  const checked = checkEmailImages(normalized, allowed);
  const usedUnsplash = checked.usedUnsplash;
  // Every email we build opens with the brand's logo, not its name as text.
  // A featured product's card the model left without a photo gets its own photo.
  const withPhotos = fillProductPhotos(checked.blocks, productShots);
  const blocks = ensureBrandLogo(withPhotos.blocks, brand);
  await Promise.allSettled(
    usedUnsplash.flatMap((p) => (p.downloadLocation ? [trackUnsplashDownload(p.downloadLocation)] : [])),
  );

  // Requested photos the model left out, by title, so the caller can say so.
  const built = JSON.stringify(blocks);
  const imagesMissing = requested.filter((r) => !built.includes(JSON.stringify(r.url).slice(1, -1))).map((r) => r.title || r.url.split("/").pop() || r.url);

  return NextResponse.json({
    subject: typeof parsed.subject === "string" ? parsed.subject : "",
    preview_text: typeof parsed.preview_text === "string" ? parsed.preview_text : "",
    blocks,
    ...(revise && typeof parsed.summary === "string" ? { summary: parsed.summary.slice(0, 300) } : {}),
    ...(imagesMissing.length ? { images_missing: imagesMissing } : {}),
    ...(withPhotos.missing.length ? { product_photos_missing: withPhotos.missing } : {}),
  });
}
