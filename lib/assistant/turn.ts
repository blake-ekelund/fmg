import type { ChatEvent } from "./helpAgent";
import type { ToolAction } from "./helpTools";
import type { PhotoPlan } from "./work";
import { isAppPath } from "@/lib/help/markdown";

export type TurnMessage = {
  role: "user" | "assistant";
  content: string;
  actions?: ToolAction[];
  photo?: PhotoPlan;
  files?: string[];
  next?: string[];
  usageId?: string;
  rating?: 1 | -1;
  running?: { id: string; since: number };
  completedTurnId?: string;
};
export type TurnEvent = ChatEvent
  | { t: "accepted"; id: string }
  | { t: "saved"; version: string }
  | { t: "unsaved" };

// Leave time for the final database write after the model timeout.
export const TURN_TIMEOUT = 280_000;
export const TURN_STALE = 310_000;
export const interrupted = "Sage couldn’t confirm completion. Check the destination app before retrying so you don’t repeat a change.";

export function runningTurn(messages: TurnMessage[], now = Date.now()) {
  const run = messages.at(-1)?.running;
  return run && now - run.since < TURN_STALE ? run : null;
}

export function recoverMessages(messages: TurnMessage[], now = Date.now()) {
  if (!messages.at(-1)?.running || runningTurn(messages, now)) return messages;
  return [...messages.slice(0,-1), {role:"assistant" as const,content:interrupted}];
}

// Use the same transcript for a live stream and for a return from another page.
export class TurnReply {
  text = "";
  actions: ToolAction[] = [];
  photo?: PhotoPlan;
  usageId?: string;

  add(event: ChatEvent, direct: boolean) {
    if (event.t === "text") this.text += event.v;
    if (event.t === "photo") this.photo = event.plan;
    if (event.t === "meta" && !direct) this.usageId = event.usageId;
    if (event.t !== "action") return;
    if ("review" in event && !direct) return;
    // Persist only the action fields used to reconstruct the card.
    const { label } = event;
    const action: ToolAction = "href" in event ? {label,href:event.href}
      : "download" in event ? {label,download:event.download}
      : "file" in event ? {label,file:event.file}
      : "review" in event ? {label,review:event.review}
      : "confirm" in event ? {label,confirm:event.confirm}
      : {label,import:event.import};
    if ("href" in action) {
      if (!isAppPath(action.href)) return;
      const path = action.href.split("?")[0];
      this.actions = this.actions.filter(a => !("href" in a) || a.href.split("?")[0] !== path);
    }
    if ("import" in action) this.actions = this.actions.filter(a => !("import" in a));
    this.actions.push(action);
  }

  message(): TurnMessage {
    let content = this.text;
    let next: string[] | undefined;
    const at = content.lastIndexOf("[[");
    const tail = at < 0 ? "" : content.slice(at);
    if (tail && (tail.startsWith("[[next") || "[[next".startsWith(tail))) {
      next = tail.match(/^\[\[next:([^\]]*)\]\]/)?.[1].split("|").map(x => x.trim()).filter(Boolean).slice(0,5);
      content = content.slice(0,at).trimEnd();
    }
    return { role:"assistant", content, actions:[...this.actions],
      ...(this.photo && {photo:this.photo}), ...(this.usageId && {usageId:this.usageId}),
      ...(next?.length && {next}) };
  }
}
