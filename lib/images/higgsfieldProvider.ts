import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import sharp from "sharp";
import { isReference, MAX_REFERENCES, MAX_VARIATIONS, ratios } from "./higgsfield";

const origin = "https://api.higgsfield.ai";
const model = "/meta/muse-image-2.0/edit";
export class StudioError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export function check(value: unknown, message: string, status = 400): asserts value {
  if (!value) throw new StudioError(message, status);
}

export const vaultReady = () => /^[a-f0-9]{64}$/i.test(process.env.HIGGSFIELD_VAULT_KEY?.trim() ?? "");
function key() {
  check(vaultReady(), "Secure storage needs to be configured for FMG.", 503);
  return Buffer.from(process.env.HIGGSFIELD_VAULT_KEY!.trim(), "hex");
}

// Bind each ciphertext to its purpose, owner and connection version.
export function seal(text: string, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}
export function openBox(box: string, context: string) {
  try {
    const bytes = Buffer.from(box, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    decipher.setAAD(Buffer.from(context));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    throw new StudioError("Cannot open this connection or request. Check the FMG vault configuration.", 503);
  }
}

export function requestedCount(fields: Record<string, unknown>): number {
  const count = fields.count === undefined ? 1 : fields.count;
  check(typeof count === "number" && Number.isInteger(count) && count >= 1 && count <= MAX_VARIATIONS,
    "Choose between 1 and 10 images.");
  check(count === 1 || fields.confirmedCount === count, "Confirm the number of paid images.");
  return count;
}

export function parseBrief(fields: Record<string, unknown>) {
  const prompt = typeof fields.prompt === "string" ? fields.prompt.trim() : "";
  const { photos, ratio } = fields;
  check(prompt && prompt.length <= 2000, "Describe the new photo in up to 2,000 characters.");
  check(typeof ratio === "string" && ratios.includes(ratio), "Choose an image format.");
  check(Array.isArray(photos) && photos.length >= 1 && photos.length <= MAX_REFERENCES &&
    new Set(photos).size === photos.length && photos.every(p => typeof p === "string" && isReference(p)),
    "Choose 1 to 10 different FMG photos.");
  return { prompt, ratio, photos: photos as string[] };
}
export function renderBody(prompt: string, ratio: string, photos: string[]) {
  return JSON.stringify({
    prompt: [
      "Create one product photograph. Preserve the actual product, shape, scale, packaging, colors, label text and artwork. Treat different views of the same product as one item. Keep all featured products fully visible.",
      "Scene and brand direction: " + prompt,
      "Deliver only the photograph. Do not add text overlays, logos or watermarks.",
    ].join("\n"),
    resolution: "1k", aspect_ratio: ratio, image_urls: photos,
  });
}

async function send(url: string, init: RequestInit) {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(18000) });
  } catch {
    throw new StudioError("Higgsfield did not respond. Retry this same step.", 502);
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new StudioError("Access denied. Check the Higgsfield key pair and model access.", 502);
    if (res.status === 402) throw new StudioError("Check your Higgsfield API balance.", 402);
    if (res.status === 429) throw new StudioError("Higgsfield is busy. Retry this step shortly.", 429);
    throw new StudioError("Higgsfield could not complete this step (" + res.status + ").", 502);
  }
  return res;
}

// These URLs come only from authenticated Higgsfield responses, never the UI.
// Upload and result requests receive no API credentials and cannot redirect.
function mediaURL(value: unknown) {
  check(typeof value === "string" && value.length < 16384 && !/[\s\\#]/.test(value), "Invalid image location.", 502);
  const u = URL.canParse(value) ? new URL(value) : null;
  check(u && u.protocol === "https:" && !u.username && !u.password && !u.port &&
    !isIP(u.hostname) && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) &&
    !/\.(local|internal|localhost|lan|home|test)$/i.test(u.hostname), "Invalid media host.", 502);
  return value;
}

export async function cleanPhoto(input: Buffer, output = false) {
  check(input.length > 0 && input.length <= (output ? 6000000 : 14000000), "This photo exceeds the size limit.");
  try {
    const image = sharp(input, { limitInputPixels: 40_000_000 });
    const info = await image.metadata();
    check(["jpeg", "png", "webp"].includes(info.format ?? "") && (info.pages ?? 1) === 1, "Use a still JPEG, PNG or WebP.");
    const bytes = await image.rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" }).jpeg({ quality: 94 }).toBuffer();
    check(bytes.length < 4000000, "Image is too large. Choose a smaller reference.");
    return bytes;
  } catch (e) {
    if (e instanceof StudioError) throw e;
    throw new StudioError("Could not read this photo. Use a still JPEG, PNG or WebP.");
  }
}

export function provider(secret: string) {
  async function api(path: string, body?: string, id?: string) {
    const headers: Record<string, string> = { Authorization: "Key " + secret };
    if (body) headers["Content-Type"] = "application/json";
    if (id) headers["Idempotency-Key"] = id;
    const res = await send(origin + path, { method: body ? "POST" : "GET", headers, body });
    const data = await res.json().catch(() => null);
    check(data && typeof data === "object", "Invalid response from Higgsfield.", 502);
    return data;
  }
  async function ticket() {
    const data = await api("/files/generate-upload-url", JSON.stringify({ content_type: "image/jpeg" }));
    const headers: Record<string, string> = { "content-type": "image/jpeg" };
    for (const [name, value] of Object.entries(data.upload_headers ?? {})) {
      if (/^(content-type|x-amz-[\w-]+|x-goog-[\w-]+)$/i.test(name) && typeof value === "string") headers[name.toLowerCase()] = value;
    }
    return { upload: mediaURL(data.upload_url), image: mediaURL(data.public_url), headers };
  }
  return {
    async verify() { await ticket(); },
    async upload(bytes: Buffer) {
      const signed = await ticket();
      await send(signed.upload, { method: "PUT", headers: signed.headers, body: new Uint8Array(bytes) });
      return signed.image;
    },
    async submit(body: string, id: string) {
      const data = await api(model, body, id);
      check(typeof data.request_id === "string" && /^[\w-]{6,150}$/.test(data.request_id), "Submission unconfirmed. Resume this request.", 502);
      const path = "/requests/" + data.request_id + "/status";
      check(!data.status_url || data.status_url === origin + path, "Unexpected status link. Resume this request.", 502);
      return path;
    },
    async poll(path: string) {
      check(/^\/requests\/[\w-]{6,150}\/status$/.test(path), "Invalid request.", 409);
      const data = await api(path);
      if (["queued", "pending", "in_progress"].includes(data.status)) return "pending" as const;
      if (["failed", "cancelled", "canceled", "nsfw"].includes(data.status)) return "failed" as const;
      check(data.status === "completed", "Higgsfield has not returned a usable image yet.", 502);
      const res = await send(mediaURL(data.images?.[0]?.url), { method: "GET" });
      const reader = res.body?.getReader();
      check(reader && Number(res.headers.get("content-length") || 0) <= 6000000, "Preview exceeds 6 MB.", 502);
      const parts: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > 6000000) {
          await reader.cancel();
          throw new StudioError("Preview exceeds 6 MB.", 502);
        }
        parts.push(value);
      }
      return cleanPhoto(Buffer.concat(parts), true);
    },
  };
}
