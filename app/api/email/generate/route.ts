import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { requireInternalUser } from "@/lib/email/server-auth";
import { normalizeBlocks } from "@/lib/email/normalizeBlocks";
import { checkEmailImages } from "@/lib/email/generateImages";
import { gatherImageCandidates, type ImageCandidate } from "@/lib/generatorImages";
import { libraryImagesByUrl } from "@/lib/email/libraryImages";
import { trackUnsplashDownload } from "@/lib/unsplash";
import { buildGeneratePrompt, type GenerateInput } from "@/lib/email/generatePrompt";
import type { Brand, Channel, TemplatePurpose } from "@/components/templates/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "claude-opus-4-8";
const MAX_PROMPT_CHARS = 4000;

/**
 * POST /api/email/generate
 *
 * Body: { brand, channel, purpose[], prompt, name?, use_images?[] }
 *   use_images — Image Library URLs the email must use (Sage passes the photos
 *   someone asked for). Only URLs in our own buckets count; the rest are dropped.
 * Returns: { subject, previewText, blocks, images_missing? } — a full email composed from our
 * block/section vocabulary, validated by normalizeBlocks so it always opens
 * cleanly in the builder. Does NOT write the DB — the caller seeds a draft.
 */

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

  const brand = (["ni", "sassy", "both"].includes(body.brand ?? "") ? body.brand : "both") as Brand;

  // Photos the user asked for go in front of the usual candidates, as our own
  // (library) images, so they pass the same "only URLs we offered" check.
  const [candidates, chosen] = await Promise.all([
    gatherImageCandidates([brand]),
    libraryImagesByUrl(
      Array.isArray(body.use_images) ? body.use_images.filter((u): u is string => typeof u === "string").slice(0, 8) : [],
    ),
  ]);
  const requested: ImageCandidate[] = chosen.map((c) => ({ ...c, source: "library" }));
  const requestedUrls = requested.map((r) => r.url);
  const input: GenerateInput = {
    brand,
    channel: (["wholesale", "d2c", "both"].includes(body.channel ?? "") ? body.channel : "both") as Channel,
    purpose: (Array.isArray(body.purpose) ? body.purpose.filter((p) => typeof p === "string") : []) as TemplatePurpose[],
    prompt,
    name: typeof body.name === "string" ? body.name.slice(0, 120) : undefined,
    // Tagged Image Library photos + the brand's Unsplash collection ("both" = both).
    images: [...requested, ...candidates.filter((c) => !requestedUrls.includes(c.url))],
    requestedImages: requestedUrls,
  };

  let text: string;
  try {
    const client = new Anthropic();
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 8000,
      messages: [{ role: "user", content: buildGeneratePrompt(input) }],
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
  let parsed: { subject?: unknown; preview_text?: unknown; blocks?: unknown };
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
  const { blocks, usedUnsplash } = checkEmailImages(normalized, input.images ?? []);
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
    ...(imagesMissing.length ? { images_missing: imagesMissing } : {}),
  });
}
