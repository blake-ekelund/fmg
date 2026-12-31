import type { ChatFile, Reaction } from "./chatFiles";
export const statuses = {online:"Online",away:"Away",busy:"Busy",pto:"PTO"} as const;
export type Person = { id: string; name: string; online: boolean; avatar?:string|null; availability?:keyof typeof statuses; note?:string; returnOn?:string | null };
export const statusOf = (p?:Person) => p?.availability && p.availability!=="online" ? statuses[p.availability] : p?.online ? "Online" : "Offline";
export const statusDetail = (p?:Person) => [statusOf(p),p?.note,p?.returnOn && "Back "+new Date(p.returnOn+"T12:00:00")
  .toLocaleDateString("en-US",{month:"short",day:"numeric"})].filter(Boolean).join(" · ");
export type Room = {
  id: string; kind: "board" | "direct" | "group"; title: string; description: string;
  members: string[]; last: number | null; unread: number; revision?:number; mentions?:number;
};
export type Inbox = { me: string; people: Person[]; rooms: Room[]; signal: string };
// Only internal conversations belong on the Chat badge. Support continues
// to use the customer service alert and the portal notification bell.
export const unreadChats = (rooms:Pick<Room,"unread">[]) => rooms.filter(r=>r.unread>0).length;
export type ChatMessage = {
  mentions?:string[]; thread_only?:boolean; saved?:boolean; pinned?:boolean;
  files?:ChatFile[]; reactions?:Reaction[]; edited_at?:string | null;
  id: number; body: string; author: string; sage: boolean; created_at: string; reply_to: number | null;
};
export type Ticket = {
  id: string; store: string; subject: string | null; name: string | null; status: "needs_human" | "human" | "bot";
  assigned_to: string | null; agent_unread: boolean;
};
export const nameOf = (inbox: Inbox, id: string) =>
  inbox.people.find(p => p.id === id)?.name ?? "Former teammate";
export const personalRoom = (room:Room,me:string) => room.kind==="direct" && room.members.length===1 && room.members[0]===me;
export const directPeer = (room: Room, me: string) => room.members.find(id => id !== me) ?? (personalRoom(room,me)?me:"");
export const roomTitle = (room: Room, inbox: Inbox) => room.kind === "direct"
  ? personalRoom(room,inbox.me) ? "My chat" : nameOf(inbox, directPeer(room, inbox.me)) : room.title;
export const ticketName = (t: Ticket) => t.name?.trim() || t.subject?.trim() || "Store visitor";
export const timeOf = (value: string) => new Date(value).toLocaleString("en-US", {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});
export const boardRequest = (value: string) => /^@sage(?:[\s,:]|$)/i.test(value.trim());
export const uuid = (s: unknown): s is string => typeof s === "string" &&
  /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(s);
export const messageId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
export const canReadRoom = (room: Pick<Room, "members" | "kind">, user: string) =>
  room.kind === "board" || room.members.includes(user);
export const mergeMessages = (current: ChatMessage[], items: ChatMessage[]) =>
  [...new Map([...current, ...items].map(m => [m.id, m])).values()].sort((a,b) => a.id - b.id);
export function membersFor(kind: Room["kind"], actor: string, selected: unknown, eligible: string[]) {
  if (!Array.isArray(selected) || selected.some(id => !uuid(id) || !eligible.includes(id))) return null;
  if (kind === "board") return selected.length ? null : [];
  const members = [...new Set([actor, ...selected])].sort();
  if (kind === "direct" ? members.length !== 2 : members.length < 3) return null;
  return members;
}
