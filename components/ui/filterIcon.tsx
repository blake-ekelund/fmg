import {
  ArrowDownUp,
  CalendarClock,
  CircleDollarSign,
  CircleDot,
  Folder,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  ListFilter,
  Mail,
  MapPin,
  Megaphone,
  Package,
  Star,
  Store,
  Tag,
  Users,
  type LucideIcon,
} from "lucide-react";

/**
 * The icon a filter gets when its page didn't choose one, picked from the
 * filter's own words ("All statuses", "Type a store…", "agencies"). The
 * second value is the icon-* class (app/globals.css) that says how it moves
 * on hover; none means the plain sway.
 *
 * First match wins, so the more specific words sit higher.
 */
const RULES: [RegExp, LucideIcon, string][] = [
  [/\bsort|order by|newest|oldest/, ArrowDownUp, "icon-swap"],
  [/email|inbox|bounce|suppress/, Mail, ""],
  [/status|\blive\b|paused|draft|approved|\bactive|archiv|missing|waiting/, CircleDot, "icon-dot"],
  [/platform|\bsites?\b|marketplace|faire|markettime/, Globe, ""],
  [/\bwho\b|owner|people|person|\breps?\b|agenc|audience|everyone|customer|asked|\bteam/, Users, "icon-people"],
  [/store|brand|sassy|\bni\b|signup/, Store, ""],
  [/\bstates?\b|territor|region|\bzip|\bcity|distance|miles/, MapPin, ""],
  [/period|\bdates?\b|\bdays?\b|week|month|\byears?\b|last order|ordered|time span|\bwhen\b|ending/, CalendarClock, ""],
  [/spend|amount|price|\$|\bpaid|balance|revenue/, CircleDollarSign, ""],
  [/folder|\bsets?\b|collection/, Folder, "icon-folder"],
  [/\btags?\b|label|topic|keyword/, Tag, ""],
  [/channel|source|purpose|\bstarts?\b|trigger|campaign/, Megaphone, ""],
  [/photo|image|media|picture/, ImageIcon, "icon-image"],
  [/rating|\bstars?\b|review/, Star, ""],
  [/product|sku|fragrance|\bitems?\b/, Package, ""],
  [/\btypes?\b|\bkinds?\b|\bpart\b|\barea|section|categor/, LayoutGrid, ""],
];

export function filterIconFor(words: string): { Icon: LucideIcon; motion: string } {
  const w = words.toLowerCase();
  for (const [re, Icon, motion] of RULES) if (re.test(w)) return { Icon, motion };
  return { Icon: ListFilter, motion: "icon-lines" };
}

export function FilterIcon({ words, size = 15, className }: { words: string; size?: number; className?: string }) {
  const { Icon, motion } = filterIconFor(words);
  return <Icon size={size} className={[motion, "shrink-0", className].filter(Boolean).join(" ")} />;
}
