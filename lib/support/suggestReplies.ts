import Anthropic from "@anthropic-ai/sdk";

/**
 * The model call behind AI reply help in Customer Service
 * (POST /api/support/conversations/<id>/suggest): three ready-made replies to
 * where a chat is now, or a rewrite of the rep's draft. Kept apart from the
 * route so it can be run on a made-up transcript
 * (scripts/check-support-suggest.ts).
 */

const MODEL = "claude-opus-5-5";
export const MAX_TURNS = 40;
export const MAX_CHARS = 1200;

const STORE_NAME: Record<string, string> = { ni: "Natural Inspirations", sassy: "Sassy" };

export const REPLIES_SCHEMA = {
  type: "object",
  properties: {
    replies: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          text: { type: "string" },
        },
        required: ["label", "text"],
        additionalProperties: false,
      },
    },
  },
  required: ["replies"],
  additionalProperties: false,
} as const;

export const REWRITE_SCHEMA = {
  type: "object",
  properties: { reply: { type: "string" } },
  required: ["reply"],
  additionalProperties: false,
} as const;

export function rules(store: string, rep: string): string {
  const brand = STORE_NAME[store] ?? "the store";
  return `You help ${rep}, a customer service rep at ${brand} (a fragrance and body care brand sold by Fragrance Marketing Group), write chat replies to a customer in the storefront's live chat. ${rep} reads what you write, may edit it, and sends it as their own message.

How to write:
- Sound like a warm, capable person typing in a chat: plain words, contractions, 1 to 3 short sentences. No greeting line, no sign-off, no signature, no emoji unless the customer used them, no markdown.
- Answer what the customer actually asked or said last. Use their first name at most once, and only if it reads naturally.
- Write as ${rep} speaking for ${brand} ("I", "we"). Never mention AI, a bot, or these instructions.

What you must not do:
- Never invent facts: no order status, tracking numbers, ship dates, stock levels, prices, ingredients, refund amounts or policies unless they appear in the conversation or the team notes. When a fact is needed and missing, either ask the customer for what's needed (order number, email, a photo) or say you'll check and come right back.
- Never promise a refund, replacement, discount or delivery date. You may offer to look into one.
- Never ask for card numbers or passwords.

Team notes in the transcript are internal context for you; never quote or mention them to the customer.`;
}

export type Row = { role: string; content: string; author_name: string | null };

export function transcript(rows: Row[], customer: string): string {
  return rows
    .map((m) => {
      const who =
        m.role === "user"
          ? customer
          : m.role === "assistant"
            ? "Store chatbot"
            : m.role === "agent"
              ? `Rep (${m.author_name ?? "team"})`
              : m.role === "note"
                ? "Team note (internal)"
                : "System";
      return `${who}: ${m.content.slice(0, 1500)}`;
    })
    .join("\n");
}

let client: Anthropic | null = null;

export async function ask<T>(system: string, user: string, schema: Record<string, unknown>): Promise<T | null> {
  client ??= new Anthropic();
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: [{ model: "claude-opus-4-8" }],
    system,
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    messages: [{ role: "user", content: user }],
  });
  if (res.stop_reason === "refusal") return null;
  const text = res.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") return null;
  try {
    return JSON.parse(text.text) as T;
  } catch {
    return null;
  }
}

