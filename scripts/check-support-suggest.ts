/**
 * Run the Customer Service reply suggestions on a made-up chat.
 *
 *   npx tsx --env-file=.env.local scripts/check-support-suggest.ts
 *
 * Calls the model twice (a few cents). Touches no customer data.
 */
import { REPLIES_SCHEMA, REWRITE_SCHEMA, ask, rules, transcript, type Row } from "../lib/support/suggestReplies";

const rows: Row[] = [
  { role: "user", content: "Hi, my hand creme arrived and the tube was split open, it leaked all over the box", author_name: null },
  { role: "assistant", content: "I'm so sorry about that! Let me get a person on the team to help. Could I have your email and phone number?", author_name: null },
  { role: "user", content: "sure its dana@example.com 555-0100. order was last week", author_name: null },
  { role: "system", content: "Handed to a person.", author_name: null },
  { role: "note", content: "Customer attached a photo of the split tube.", author_name: "Julie" },
  { role: "user", content: "hello? anyone there", author_name: null },
];

async function main() {
  const system = rules("ni", "Julie");
  const history = transcript(rows, "Customer (Dana)");
  const t0 = Date.now();
  const three = await ask<{ replies: { label: string; text: string }[] }>(
    system,
    `The conversation so far:\n${history}\n\nWrite exactly three replies Julie could send next. Make them genuinely different approaches to this moment, not rewordings of one reply: for example answering directly, asking for the one detail needed to help, or acknowledging the problem and saying what happens next. Give each a label of 2 to 4 words naming its approach (e.g. "Ask for order number", "Apologise and check").`,
    REPLIES_SCHEMA,
  );
  console.log(`replies (${Date.now() - t0} ms):`);
  for (const r of three?.replies ?? []) console.log(`  [${r.label}] ${r.text}`);
  const t1 = Date.now();
  const draft = three?.replies?.[0]?.text ?? "Sorry about that, I'll look into it.";
  const re = await ask<{ reply: string }>(
    system,
    `The conversation so far:\n${history}\n\nJulie's draft reply:\n"""${draft}"""\n\nRewrite the draft as asked, keeping its meaning and any facts in it unless the request changes them. The request: Shorter\n\nReturn only the rewritten reply.`,
    REWRITE_SCHEMA,
  );
  console.log(`rewrite "Shorter" (${Date.now() - t1} ms):\n  ${re?.reply}`);
  if (!three?.replies?.length || !re?.reply) process.exit(1);
}
void main();
