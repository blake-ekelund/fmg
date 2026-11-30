/**
 * Holidays and "excuse to talk or run a discount" days for the Sassy & Co and
 * Natural Inspirations stores, shown on the dashboard calendar.
 *
 * Picked for who the brands sell to and what they are: days about women,
 * small business and women-owned business; gifting days; self-care and
 * bath-and-body days; the big shopping days; and the main US holidays.
 *
 * Dates are computed from rules (fixed date, "second Sunday of May", Easter),
 * so a year never has to be typed in by hand. Three kinds are not rule-based:
 *   • Hanukkah follows the Hebrew calendar — first nights are listed per year.
 *   • National Small Business Week is set by the SBA each year. It has been
 *     the week starting the first Sunday of May (2025, 2026); marked
 *     `approximate` so the calendar says to confirm it.
 *   • Many "National ___ Day"s are informal observances with no official
 *     body. They are included because they are widely used for promotions.
 *
 * Covers FIRST_YEAR through LAST_YEAR. To extend, raise LAST_YEAR and add the
 * new years to HANUKKAH_FIRST_NIGHT.
 */

export type MarketingDayKind =
  | "women"
  | "small-business"
  | "gifting"
  | "self-care"
  | "shopping"
  | "holiday";

export type MarketingDay = {
  id: string;
  /** Local calendar day, yyyy-mm-dd. */
  date: string;
  name: string;
  kind: MarketingDayKind;
  /** Why it's on the list / what to do with it. */
  note: string;
  /** The date is a best estimate — confirm before planning around it. */
  approximate?: boolean;
};

export const MARKETING_DAYS_FIRST_YEAR = 2026;
export const MARKETING_DAYS_LAST_YEAR = 2028;

export const MARKETING_KIND_LABEL: Record<MarketingDayKind, string> = {
  women: "Women",
  "small-business": "Small business",
  gifting: "Gifting",
  "self-care": "Self-care",
  shopping: "Shopping",
  holiday: "Holiday",
};

/* ─── Date rules ─── */

const SUN = 0, MON = 1, TUE = 2, THU = 4, SAT = 6;

const iso = (y: number, m: number, d: number): string =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Add days to a yyyy-mm-dd, rolling over months and years. */
function plus(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** The nth (1-based) given weekday of a month. */
function nth(y: number, m: number, weekday: number, n: number): string {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return iso(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
}

/** The last given weekday of a month. */
function last(y: number, m: number, weekday: number): string {
  const end = new Date(Date.UTC(y, m, 0));
  return iso(y, m, end.getUTCDate() - ((end.getUTCDay() - weekday + 7) % 7));
}

/** Easter Sunday (Gregorian, Anonymous / Meeus algorithm). */
function easter(y: number): string {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}

/** First night of Hanukkah (begins at sundown), by year. */
const HANUKKAH_FIRST_NIGHT: Record<number, string> = {
  2026: "2026-12-04",
  2027: "2027-12-24",
  2028: "2028-12-12",
};

/* ─── The list ─── */

type Rule = {
  key: string;
  name: string;
  kind: MarketingDayKind;
  note: string;
  on: (year: number) => string | null;
  approximate?: boolean;
};

const fixed = (m: number, d: number) => (y: number) => iso(y, m, d);
const thanksgiving = (y: number) => nth(y, 11, THU, 4);

const RULES: Rule[] = [
  /* January */
  { key: "new-year", name: "New Year's Day", kind: "holiday", on: fixed(1, 1), note: "Fresh-start and new-routine messaging." },
  { key: "bubble-bath", name: "National Bubble Bath Day", kind: "self-care", on: fixed(1, 8), note: "A natural fit for bath and body — feature a soak ritual." },
  { key: "know-customers-q1", name: "Get to Know Your Customers Day", kind: "small-business", on: (y) => nth(y, 1, THU, 3), note: "Small-business day: ask a question, share the story behind the brand." },
  { key: "compliment", name: "National Compliment Day", kind: "women", on: fixed(1, 24), note: "On-voice for Sassy: send a compliment, pair it with a small offer." },

  /* February */
  { key: "galentines", name: "Galentine's Day", kind: "women", on: fixed(2, 13), note: "Gifts for the girlfriends — bundles and buy-one-gift-one." },
  { key: "valentines", name: "Valentine's Day", kind: "gifting", on: fixed(2, 14), note: "Major gifting day. Last-ship cutoff lands about a week before." },
  { key: "kindness-acts", name: "Random Acts of Kindness Day", kind: "gifting", on: fixed(2, 17), note: "Surprise-and-delight: a free sample or gift with purchase." },

  /* March */
  { key: "womens-history", name: "Women's History Month begins", kind: "women", on: fixed(3, 1), note: "All of March. Tell the women-owned story across the month." },
  { key: "iwd", name: "International Women's Day", kind: "women", on: fixed(3, 8), note: "The biggest women's day of the year — lead with the founder story." },
  { key: "st-patricks", name: "St. Patrick's Day", kind: "holiday", on: fixed(3, 17), note: "Light, playful promo if it suits the brand." },
  { key: "fragrance", name: "National Fragrance Day", kind: "self-care", on: fixed(3, 21), note: "Made for a fragrance house — spotlight scents and how they're built." },
  { key: "mom-pop", name: "National Mom and Pop Business Owners Day", kind: "small-business", on: fixed(3, 29), note: "Celebrate the family business and thank wholesale retailers." },

  /* April */
  { key: "easter", name: "Easter", kind: "holiday", on: easter, note: "Spring gifting and basket fillers." },
  { key: "know-customers-q2", name: "Get to Know Your Customers Day", kind: "small-business", on: (y) => nth(y, 4, THU, 3), note: "Small-business day: ask a question, share the story behind the brand." },
  { key: "earth-day", name: "Earth Day", kind: "holiday", on: fixed(4, 22), note: "Strong for Natural Inspirations — ingredients and packaging." },
  { key: "admin-pros", name: "Administrative Professionals Day", kind: "gifting", on: (y) => plus(last(y, 4, SAT), -3), note: "Office gifting — small gift sets do well." },

  /* May */
  { key: "small-biz-week", name: "National Small Business Week begins", kind: "small-business", on: (y) => nth(y, 5, SUN, 1), approximate: true, note: "A full week. The SBA sets the dates each year — confirm before planning." },
  { key: "teachers", name: "Teacher Appreciation Day", kind: "gifting", on: (y) => plus(nth(y, 5, SUN, 1), 2), note: "Teacher gifts — small, affordable sets." },
  { key: "nurses", name: "National Nurses Day", kind: "gifting", on: fixed(5, 6), note: "Nurses Week runs May 6–12. Hand care and a thank-you discount." },
  { key: "mothers-day", name: "Mother's Day", kind: "gifting", on: (y) => nth(y, 5, SUN, 2), note: "The biggest gifting day for these brands. Start two to three weeks ahead." },
  { key: "memorial-day", name: "Memorial Day", kind: "holiday", on: (y) => last(y, 5, MON), note: "Long-weekend sale; start of summer scents." },

  /* June */
  { key: "best-friends", name: "National Best Friends Day", kind: "women", on: fixed(6, 8), note: "Gift-a-friend offers and tag-a-friend posts." },
  { key: "splurge", name: "National Splurge Day", kind: "self-care", on: fixed(6, 18), note: "Treat-yourself messaging with a one-day code." },
  { key: "juneteenth", name: "Juneteenth", kind: "holiday", on: fixed(6, 19), note: "Federal holiday. Acknowledge it; not a discount day." },
  { key: "fathers-day", name: "Father's Day", kind: "gifting", on: (y) => nth(y, 6, SUN, 3), note: "Gifts for him — beard and men's lines." },

  /* July */
  { key: "july-4", name: "Independence Day", kind: "holiday", on: fixed(7, 4), note: "Summer sale weekend." },
  { key: "know-customers-q3", name: "Get to Know Your Customers Day", kind: "small-business", on: (y) => nth(y, 7, THU, 3), note: "Small-business day: ask a question, share the story behind the brand." },
  { key: "self-care", name: "International Self-Care Day", kind: "self-care", on: fixed(7, 24), note: "Self-care routines and bundles." },
  { key: "lipstick", name: "National Lipstick Day", kind: "self-care", on: fixed(7, 29), note: "Feature lip products." },

  /* August */
  { key: "girlfriends", name: "National Girlfriends Day", kind: "women", on: fixed(8, 1), note: "Gifts between friends — a second Galentine's." },
  { key: "sisters-friendship", name: "National Sisters Day & Friendship Day", kind: "women", on: (y) => nth(y, 8, SUN, 1), note: "Both fall on the first Sunday of August." },
  { key: "relaxation", name: "National Relaxation Day", kind: "self-care", on: fixed(8, 15), note: "Unwind messaging — bath, body and home scents." },
  { key: "womens-equality", name: "Women's Equality Day", kind: "women", on: fixed(8, 26), note: "Marks the 19th Amendment. Good for the women-owned story." },

  /* September */
  { key: "labor-day", name: "Labor Day", kind: "holiday", on: (y) => nth(y, 9, MON, 1), note: "Long-weekend sale; turn to fall scents." },
  { key: "grandparents", name: "National Grandparents Day", kind: "gifting", on: (y) => plus(nth(y, 9, MON, 1), 6), note: "Gifts for grandma." },
  { key: "business-women", name: "American Business Women's Day", kind: "women", on: fixed(9, 22), note: "Celebrate women in business — squarely on brand." },
  { key: "daughters", name: "National Daughters Day", kind: "women", on: fixed(9, 25), note: "Mother-and-daughter gifting." },

  /* October */
  { key: "womens-small-biz-month", name: "National Women's Small Business Month begins", kind: "small-business", on: fixed(10, 1), note: "All of October. The most on-point month for a women-owned brand." },
  { key: "breast-cancer", name: "Breast Cancer Awareness Month begins", kind: "women", on: fixed(10, 1), note: "All of October. A give-back promotion fits better than a plain discount." },
  { key: "day-of-girl", name: "International Day of the Girl", kind: "women", on: fixed(10, 11), note: "Girls' empowerment — story-led rather than sale-led." },
  { key: "know-customers-q4", name: "Get to Know Your Customers Day", kind: "small-business", on: (y) => nth(y, 10, THU, 3), note: "Small-business day: ask a question, share the story behind the brand." },
  { key: "boss", name: "National Boss's Day", kind: "gifting", on: fixed(10, 16), note: "Office gifting; also a nod to women who run things." },
  { key: "sweetest", name: "Sweetest Day", kind: "gifting", on: (y) => nth(y, 10, SAT, 3), note: "Small gifts for someone you love — big in the Midwest." },
  { key: "halloween", name: "Halloween", kind: "holiday", on: fixed(10, 31), note: "Playful one-day promo; start of the holiday run-up." },

  /* November */
  { key: "veterans-singles", name: "Veterans Day & Singles' Day", kind: "holiday", on: fixed(11, 11), note: "Veterans Day thank-you; Singles' Day is a treat-yourself shopping day." },
  { key: "kindness", name: "World Kindness Day", kind: "gifting", on: fixed(11, 13), note: "Gift with purchase or a give-back." },
  { key: "entrepreneurs", name: "National Entrepreneurs' Day", kind: "small-business", on: (y) => nth(y, 11, TUE, 3), note: "Founder story day." },
  { key: "wed", name: "Women's Entrepreneurship Day", kind: "women", on: fixed(11, 19), note: "Women founders — one of the best fits on this list." },
  { key: "thanksgiving", name: "Thanksgiving", kind: "holiday", on: thanksgiving, note: "Thank customers; tee up the weekend." },
  { key: "black-friday", name: "Black Friday", kind: "shopping", on: (y) => plus(thanksgiving(y), 1), note: "Biggest shopping day of the year." },
  { key: "small-biz-saturday", name: "Small Business Saturday", kind: "small-business", on: (y) => plus(thanksgiving(y), 2), note: "The small-business shopping day — also push wholesale retailers' stores." },
  { key: "cyber-monday", name: "Cyber Monday", kind: "shopping", on: (y) => plus(thanksgiving(y), 4), note: "Biggest online shopping day." },
  { key: "giving-tuesday", name: "Giving Tuesday", kind: "gifting", on: (y) => plus(thanksgiving(y), 5), note: "Give-back promotion." },

  /* December */
  { key: "hanukkah", name: "Hanukkah begins", kind: "holiday", on: (y) => HANUKKAH_FIRST_NIGHT[y] ?? null, note: "Begins at sundown; eight nights of gifting." },
  { key: "green-monday", name: "Green Monday", kind: "shopping", on: (y) => nth(y, 12, MON, 2), note: "Last big online shopping day that still ships for Christmas." },
  { key: "super-saturday", name: "Super Saturday", kind: "shopping", on: (y) => plus(iso(y, 12, 25), -(((new Date(Date.UTC(y, 11, 25)).getUTCDay() - SAT + 7) % 7) || 7)), note: "Last Saturday before Christmas — last-minute gifts and gift cards." },
  { key: "christmas-eve", name: "Christmas Eve", kind: "holiday", on: fixed(12, 24), note: "Too late to ship — gift cards only." },
  { key: "christmas", name: "Christmas Day", kind: "holiday", on: fixed(12, 25), note: "Quiet day; after-Christmas offers start tomorrow." },
  { key: "new-years-eve", name: "New Year's Eve", kind: "holiday", on: fixed(12, 31), note: "Year-end sale and a thank-you to customers." },
];

let cache: MarketingDay[] | null = null;

/** Every listed day from FIRST_YEAR through LAST_YEAR, in date order. */
export function getMarketingDays(): MarketingDay[] {
  if (cache) return cache;
  const out: MarketingDay[] = [];
  for (let y = MARKETING_DAYS_FIRST_YEAR; y <= MARKETING_DAYS_LAST_YEAR; y++) {
    for (const r of RULES) {
      const date = r.on(y);
      if (!date) continue;
      out.push({
        id: `day:${r.key}:${y}`,
        date,
        name: r.name,
        kind: r.kind,
        note: r.note,
        ...(r.approximate ? { approximate: true } : {}),
      });
    }
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  cache = out;
  return out;
}

/** One listed day in a year (yyyy-mm-dd), by its key; null if it isn't listed. */
export function marketingDayOn(key: string, year: number): string | null {
  return RULES.find((r) => r.key === key)?.on(year) ?? null;
}

/** Every listed day, for choosing one. */
export const MARKETING_DAY_CHOICES: { key: string; name: string }[] = RULES.map(({ key, name }) => ({ key, name }));
