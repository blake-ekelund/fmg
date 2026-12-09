/**
 * The rep-portal invitation email (sent by POST /api/portal/invite).
 *
 * Dressed like Natural Inspirations: ivory page, spruce type, gold small caps,
 * serif headings — the same values as BRAND_PRESETS.ni in
 * components/templates/types.ts — with a thin band of the six fragrance colours
 * across the top of the card, as on the gift-set boxes.
 *
 * Table layout + inline styles only, and no images, so it reads the same in
 * Gmail, Outlook and Apple Mail and nothing is lost when images are blocked.
 */

const SPRUCE = "#1F3D35";
const GOLD = "#A8895A";
const IVORY = "#FBF9F4";
const TEXT = "#2A3B35";
const MUTED = "#5E7068";
const HAIRLINE = "#E9E3D6";

/** Eucalyptus, Lavender, Grapefruit, Sea Salt, Coconut, Orange (DashboardHero's mid tones). */
const FRAGRANCE_BAND = ["#a9c99a", "#bcaadb", "#ee8a7e", "#5cc8e6", "#c9ab90", "#f4ac4c"];

const SERIF = "Georgia,'Times New Roman',Times,serif";
const SANS = "Helvetica,Arial,sans-serif";

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

const INSIDE: { label: string; text: string }[] = [
  { label: "Your customers", text: "Every account in your territory, with contacts and sales by year." },
  { label: "Orders & tracking", text: "Open and shipped orders, with tracking the moment a box leaves." },
  { label: "Brand assets", text: "Photography, catalogs and selling points, ready to download." },
];

export function portalInviteEmail(opts: {
  firstName: string;
  /** The single-use link that lets the rep choose a password. */
  url: string;
}): { subject: string; html: string; text: string } {
  const name = escapeHtml(opts.firstName);
  const href = escapeHtml(opts.url);

  const band = FRAGRANCE_BAND.map(
    (c) => `<td height="5" bgcolor="${c}" style="height:5px;line-height:5px;font-size:0;background:${c}">&nbsp;</td>`,
  ).join("");

  const inside = INSIDE.map(
    (row, i) => `<tr><td style="padding:${i === 0 ? 0 : 16}px 0 0">
<div style="font-family:${SANS};font-size:10px;letter-spacing:2.5px;text-transform:uppercase;color:${GOLD}">${row.label}</div>
<div style="font-family:${SANS};font-size:14px;line-height:1.6;color:${TEXT};padding-top:4px">${row.text}</div>
</td></tr>`,
  ).join("");

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>Your rep portal invitation</title></head>
<body style="margin:0;padding:0;background:${IVORY};color:${TEXT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${IVORY}" style="background:${IVORY}"><tr><td align="center" style="padding:44px 16px 36px">

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td align="center" style="padding:0 0 26px">
<div style="font-family:${SERIF};font-size:25px;letter-spacing:1px;color:${SPRUCE}">Natural Inspirations</div>
<div style="font-family:${SANS};font-size:10px;letter-spacing:3.5px;text-transform:uppercase;color:${GOLD};padding-top:8px">Sales Rep Portal</div>
</td></tr>
</table>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#FFFFFF" style="max-width:560px;background:#FFFFFF;border:1px solid ${HAIRLINE}">
<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${band}</tr></table></td></tr>

<tr><td align="center" style="padding:44px 44px 0">
<div style="font-family:${SANS};font-size:10px;letter-spacing:3px;text-transform:uppercase;color:${GOLD}">You&rsquo;re invited</div>
<h1 style="margin:14px 0 0;font-family:${SERIF};font-weight:normal;font-size:34px;line-height:1.2;color:${SPRUCE}">Welcome, ${name}.</h1>
<div style="font-family:${SERIF};font-style:italic;font-size:19px;line-height:1.4;color:${MUTED};padding-top:6px">Your portal is ready.</div>
</td></tr>

<tr><td align="center" style="padding:22px 0 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="44" height="1" bgcolor="${GOLD}" style="width:44px;height:1px;line-height:1px;font-size:0;background:${GOLD}">&nbsp;</td></tr></table></td></tr>

<tr><td align="center" style="padding:22px 44px 0;font-family:${SANS};font-size:15px;line-height:1.7;color:${TEXT}">
We&rsquo;ve set aside a place for you: everything you need to care for your accounts, gathered in one calm, simple view. Choose a password and step inside.
</td></tr>

<tr><td align="center" style="padding:30px 44px 0">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="${SPRUCE}" style="background:${SPRUCE};border-radius:999px">
<a href="${href}" style="display:inline-block;padding:16px 36px;font-family:${SANS};font-size:12px;letter-spacing:2.5px;text-transform:uppercase;color:${IVORY};text-decoration:none;border-radius:999px">Create your account</a>
</td></tr></table>
</td></tr>

<tr><td style="padding:38px 44px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${IVORY}" style="background:${IVORY}"><tr><td style="padding:24px 26px">
<div style="font-family:${SERIF};font-size:18px;color:${SPRUCE};padding-bottom:16px">What&rsquo;s waiting inside</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${inside}</table>
</td></tr></table></td></tr>

<tr><td style="padding:28px 44px 40px;font-family:${SANS};font-size:12px;line-height:1.7;color:${MUTED}">
For your security, this invitation can be used once and expires soon. If the button doesn&rsquo;t open, copy this link into your browser:<br>
<a href="${href}" style="color:${SPRUCE};text-decoration:underline;word-break:break-all">${href}</a>
</td></tr>
</table>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td align="center" style="padding:28px 24px 0;font-family:${SERIF};font-style:italic;font-size:17px;line-height:1.5;color:${SPRUCE}">Beautifully indulgent. Authentically natural.</td></tr>
<tr><td align="center" style="padding:12px 24px 0;font-family:${SANS};font-size:11px;line-height:1.7;color:${MUTED}">
Natural Inspirations is a Fragrance Marketing Group brand.<br>
Questions? Simply reply to this email and we&rsquo;ll be glad to help.
</td></tr>
</table>

</td></tr></table>
</body></html>`;

  // Plain-text twin of the above. Mail with only an HTML part, or with hidden
  // text in it, is more likely to be filed as spam.
  const text = [
    `Welcome, ${opts.firstName}. Your Natural Inspirations sales rep portal is ready.`,
    "",
    "We've set aside a place for you: everything you need to care for your accounts, gathered in one calm, simple view. Choose a password and step inside.",
    "",
    "Create your account:",
    opts.url,
    "",
    "What's waiting inside",
    ...INSIDE.map((r) => `- ${r.label}: ${r.text}`),
    "",
    "For your security, this invitation can be used once and expires soon.",
    "",
    "Natural Inspirations is a Fragrance Marketing Group brand.",
    "Questions? Simply reply to this email and we'll be glad to help.",
  ].join("\n");

  return { subject: "Your Natural Inspirations rep portal invitation", html, text };
}
