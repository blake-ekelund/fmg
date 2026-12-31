// A presence signal is random and unique to the receiving account. The
// ephemeral event has no account names, ids, room ids or message content.
export async function typingTag(signal: string, room: string, actor: string) {
  const bytes = new TextEncoder().encode([signal,room,actor].join(":"));
  const digest = await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,"0")).join("");
}
export type TypingEvent = { tag: string; active: boolean; at: number };
export const typingLifetime = 4800;
export function typingText(names: string[]) {
  if (!names.length) return "";
  if (names.length === 1) return names[0] + " is typing…";
  if (names.length === 2) return names.join(" and ") + " are typing…";
  return names.length + " people are typing…";
}
