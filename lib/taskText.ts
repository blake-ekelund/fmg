/**
 * Reading view for a task's description and notes.
 *
 * Both are plain text (people, Sage, bug reports and the crons all write
 * them), so nothing is stored differently: this splits the text into
 * paragraphs, lists and signed updates, and finds the links in a line.
 */

export type TaskBlock =
  | { type: "p"; lines: string[] }
  | { type: "ol"; items: { n: number; text: string }[] }
  | { type: "ul"; items: string[] }
  /** "[Blake, Dec 1, 2026, 2:14 PM]": who wrote what follows. */
  | { type: "by"; name: string; when: string };

const OL = /^\s*(\d{1,3})[.)]\s+(.+)$/;
const UL = /^\s*[-*•]\s+(.+)$/;
const BY = /^\[([^,\]]{1,60}), ([A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} [AP]M)\]$/;

export function parseTaskText(text: string): TaskBlock[] {
  const out: TaskBlock[] = [];
  let gap = true;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      gap = true;
      continue;
    }
    const last = out[out.length - 1];
    const by = BY.exec(line.trim());
    const ol = OL.exec(line);
    const ul = UL.exec(line);
    if (by) {
      out.push({ type: "by", name: by[1], when: by[2] });
    } else if (ol) {
      const item = { n: Number(ol[1]), text: ol[2] };
      if (last?.type === "ol") last.items.push(item);
      else out.push({ type: "ol", items: [item] });
    } else if (ul) {
      if (last?.type === "ul") last.items.push(ul[1]);
      else out.push({ type: "ul", items: [ul[1]] });
    } else if (last?.type === "p" && !gap) {
      last.lines.push(line);
    } else {
      out.push({ type: "p", lines: [line] });
    }
    gap = false;
  }
  return out;
}

export type TextPart = { text: string; href?: string; internal?: boolean; image?: boolean };

/** This app's own address: links to it open in place. */
const APP_HOST = "app.fragrancemarketinggroup.com";

// In order: full URL · email · bare domain with a path · in-app path (two
// segments or more, so "and/or" and "/month" stay text).
const LINK =
  /(https?:\/\/[^\s<>"]+)|([\w.+-]+@[\w-]+(?:\.[\w-]+)+)|((?:www\.[\w-]+(?:\.[\w-]+)+|(?:[a-z0-9-]+\.)+[a-z]{2,}\/)[^\s<>"]*)|(?<![^\s(])(\/[a-z][a-z-]*\/[\w~./?=&%-]+)/gi;

export function linkParts(line: string): TextPart[] {
  const out: TextPart[] = [];
  let at = 0;
  for (const m of line.matchAll(LINK)) {
    let text = m[0].replace(/[.,;:!?'"]+$/, "");
    // "(see example.com/a)": the bracket closes the sentence, not the link.
    if (text.endsWith(")") && !text.includes("(")) text = text.slice(0, -1).replace(/[.,;:!?]+$/, "");
    if (!text) continue;
    const start = m.index;
    if (start > at) out.push({ text: line.slice(at, start) });
    if (m[2]) out.push({ text, href: `mailto:${text}` });
    else if (m[4]) out.push({ text, href: text, internal: true });
    else {
      const url = m[1] ? text : `https://${text}`;
      const inApp = url.startsWith(`https://${APP_HOST}/`);
      out.push({
        text,
        href: inApp ? url.slice(`https://${APP_HOST}`.length) : url,
        ...(inApp ? { internal: true } : {}),
        ...(/\.(png|jpe?g|webp|gif)(\?|$)/i.test(url) ? { image: true } : {}),
      });
    }
    at = start + text.length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });
  return out;
}

/** One line for list rows: no list markers, no update signatures. */
export function taskPreview(text: string | null | undefined): string {
  if (!text) return "";
  return parseTaskText(text)
    .flatMap((b) => {
      if (b.type === "by") return [];
      if (b.type === "p") return b.lines;
      return b.type === "ol" ? b.items.map((i) => `${i.n}. ${i.text}`) : b.items;
    })
    .join(" ");
}

/** The signature line an update is saved under (see BY above). */
function updateSignature(name: string, at: Date): string {
  const who = name.replace(/[,\]\n]/g, " ").trim().slice(0, 60) || "Someone";
  const day = at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");
  return `[${who}, ${day}, ${time}]`;
}

/** Adds a signed update to the end of a task's notes. */
export function appendUpdate(notes: string | null | undefined, name: string, body: string, at: Date): string {
  const entry = `${updateSignature(name, at)}\n${body.trim()}`;
  return notes?.trim() ? `${notes.trimEnd()}\n\n${entry}` : entry;
}

/* ─── Dates ─── */

/** Whole calendar days from today to a yyyy-mm-dd date (negative = past). */
export function daysUntil(date: string, now = new Date()): number {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
}

export function formatTaskDate(date: string, now = new Date()): string {
  const diff = daysUntil(date, now);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  const d = new Date(date.slice(0, 10) + "T00:00:00");
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

/** "3 days late", "Due today", "Due in 5 days". */
export function dueLabel(date: string, now = new Date()): string {
  const n = daysUntil(date, now);
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  if (n > 1) return `Due in ${n} days`;
  return `${-n} day${n === -1 ? "" : "s"} late`;
}

/* ─── Moving between tasks ─── */

const ORDER_KEY = "fmg.tasks.order";

/** The list on screen (ids in order, and its address with filters), so a task
 *  page can step through it and go back to it. */
export type TaskOrder = { ids: string[]; back: string };

export function saveTaskOrder(order: TaskOrder): void {
  try {
    window.sessionStorage.setItem(ORDER_KEY, JSON.stringify(order));
  } catch {
    /* private mode: task pages just don't get previous / next */
  }
}

export function readTaskOrder(): TaskOrder | null {
  try {
    const o = JSON.parse(window.sessionStorage.getItem(ORDER_KEY) ?? "null") as TaskOrder | null;
    return o && Array.isArray(o.ids) && typeof o.back === "string" && o.back.startsWith("/task-list") ? o : null;
  } catch {
    return null;
  }
}
