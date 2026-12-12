/**
 * The brand logo at the top of an email.
 *
 * Rule (Blake, 2026-12-12): an email we build carries the Natural Inspirations
 * or the Sassy logo in its header, never just the brand name as text. The
 * logos are the PNGs in the public email-assets bucket under brand-logos/ (the
 * same files the social editor uses, see lib/social/brandAssets.ts).
 *
 * Client-safe: the renderer uses it in the browser and on the server.
 */

type LogoFile = {
  file: string;
  /** Size it is shown at in an email, in px. The wordmarks are very different
      shapes (NI is about 20:1, Sassy about 2.5:1), so one fixed height can't
      serve both: at 40px tall the NI wordmark would be 828px wide. */
  w: number;
  h: number;
};

const NI_W = 320;
const NI_H = 15;
const SASSY_W = 140;
const SASSY_H = 56;

const FILES = {
  ni: {
    onLight: { file: "ni-logo-green.png", w: NI_W, h: NI_H },
    onDark: { file: "ni-logo-cream.png", w: NI_W, h: NI_H },
  },
  sassy: {
    onLight: { file: "sassy-logo-pink.png", w: SASSY_W, h: SASSY_H },
    onDark: { file: "sassy-logo-white.png", w: SASSY_W, h: SASSY_H },
  },
} satisfies Record<string, { onLight: LogoFile; onDark: LogoFile }>;

/** Every logo file we know the shape of (the black ones too, if someone picks one). */
const KNOWN: LogoFile[] = [
  FILES.ni.onLight,
  FILES.ni.onDark,
  { file: "ni-logo-black.png", w: NI_W, h: NI_H },
  FILES.sassy.onLight,
  FILES.sassy.onDark,
  { file: "sassy-logo-black.png", w: SASSY_W, h: SASSY_H },
];

const logoUrl = (file: string): string =>
  `${process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") ?? ""}/storage/v1/object/public/email-assets/brand-logos/${file}`;

/** True for a colour dark (or strong) enough that the light logo reads better on it. */
function isDark(color: string): boolean {
  const m = color.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return false; // blank or unreadable: the page is white
  const hex = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  // Perceived brightness. Sassy's hot pink (#FF3E86) lands at 0.52 and needs
  // the white logo, so the line sits a little above the middle.
  return 0.299 * r + 0.587 * g + 0.114 * b < 0.6;
}

export type EmailBrand = "ni" | "sassy" | "both";

/** The logo for a brand's email header, picked to read on the header's background.
    An email for both brands is a Natural Inspirations email. */
export function emailLogoFor(brand: EmailBrand, headerBg: string): { url: string; name: string } {
  const key = brand === "sassy" ? "sassy" : "ni";
  const pick = isDark(headerBg) ? FILES[key].onDark : FILES[key].onLight;
  return { url: logoUrl(pick.file), name: key === "sassy" ? "Sassy + Co" : "Natural Inspirations" };
}

/** The size to show a logo at, when it is one of ours; null for any other image. */
export function knownLogoSize(url: string): { w: number; h: number } | null {
  const file = url.split("?")[0].split("/").pop() ?? "";
  if (!/\/email-assets\/brand-logos\//.test(url)) return null;
  const hit = KNOWN.find((k) => k.file === file);
  return hit ? { w: hit.w, h: hit.h } : null;
}

type AnyBlock = { id: string; type: string };
const field = (b: AnyBlock, key: string): string => {
  const v = (b as unknown as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
};

/**
 * Make sure an email opens with the brand's logo. The header is the first
 * top-level header block in the first three blocks; an email with none gets
 * one. A header that already has an image keeps it (someone chose it).
 */
export function ensureBrandLogo<T extends AnyBlock>(blocks: T[], brand: EmailBrand): T[] {
  const at = blocks.slice(0, 3).findIndex((b) => b.type === "header");
  if (at === -1) {
    const bg = brand === "sassy" ? "#FFFFFF" : "#1F3D35";
    const logo = emailLogoFor(brand, bg);
    const header = {
      id: `block-${Date.now()}-logo`,
      type: "header",
      logoUrl: logo.url,
      companyName: logo.name,
      bgColor: bg,
      textColor: brand === "sassy" ? "#FF3E86" : "#FBF9F4",
      padding: 24,
    } as unknown as T;
    return [header, ...blocks];
  }
  const header = blocks[at];
  if (field(header, "logoUrl").trim()) return blocks;
  const logo = emailLogoFor(brand, field(header, "bgColor"));
  const next = { ...header, logoUrl: logo.url, companyName: field(header, "companyName") || logo.name };
  return blocks.map((b, i) => (i === at ? next : b));
}
