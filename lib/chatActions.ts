import { addDays, FREQUENCIES, NAMED_DAYS, nextOccurrence, type RecurringRule } from "@/lib/recurringTasks";

export type ChatProduct = {
  part: string; name: string; brand: string; size: string; fragrance: string; description: string;
};
export const productPath = (part: string) => "/products/" + encodeURIComponent(part);
export const productUrl = (part: string) => "https://app.fragrancemarketinggroup.com" + productPath(part);
export const cardPattern = /(?<!\S)https:\/\/app\.fragrancemarketinggroup\.com\/products\/([\w.%-]+)(?=\s|$)/g;

export function command(input: string) {
  const match = input.match(/^\s*\/(product|task|schedule)(?=$|[\s/])(?:[\s/]+)?([\s\S]*)$/i);
  if (!match) return null;
  return { type: match[1].toLowerCase(), text: match[2].trim() };
}

export function matchProducts(list: ChatProduct[], search: string) {
  const normalized = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const words = normalized(search).split(/\s+/).filter(w => !["sku","description"].includes(w));
  const needle = words.join("");
  return list.map(p => {
    const sku = normalized(p.part).replaceAll(" ","");
    const headline = normalized([p.name, p.fragrance, p.part, p.brand, p.size].join(" "));
    const all = [headline, sku, normalized(p.description)].join(" ");
    const rank = needle === sku ? 0 : words.every(w => headline.includes(w)) ? 1 :
      words.every(w => all.includes(w)) ? 2 : 3;
    return { p, rank };
  }).filter(r => r.rank < 3).sort((a,b) => a.rank-b.rank || a.p.part.localeCompare(b.p.part)).map(r => r.p);
}

export function centralToday() {
  return new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
}
export const dateString = (d: unknown): d is string =>
  typeof d === "string" && /^20\d\d-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && addDays(d,0) === d;

type ScheduleInput = Omit<RecurringRule,"due_day">;
export function scheduleFor(input: ScheduleInput, start: string, today: string) {
  if (!input || !dateString(start) || start <= today ||
      !FREQUENCIES.includes(input.frequency) || !Number.isInteger(input.due_days) ||
      input.due_days === null || input.due_days < 0 || input.due_days > 365) return null;
  const weekly = input.frequency === "weekly";
  const yearly = input.frequency === "yearly";
  const { weekday, month, day_rule } = input;
  if (weekly && (!Number.isInteger(weekday) || weekday === null || weekday < 0 || weekday > 6)) return null;
  if (yearly && (!Number.isInteger(month) || month === null || month < 1 || month > 12)) return null;
  if (!weekly && (typeof day_rule !== "string" || !NAMED_DAYS.some(d => d === day_rule) &&
      !/^(?:[1-9]|1\d|2[0-8])$/.test(day_rule))) return null;
  const rule: RecurringRule = {
    frequency: input.frequency, weekday: weekly ? weekday : null, month: yearly ? month : null,
    day_rule: weekly ? null : day_rule, due_days: input.due_days, due_day: null,
  };
  const first = nextOccurrence(rule, addDays(start, -1));
  return { rule, first, due: addDays(first,input.due_days) };
}
