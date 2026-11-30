-- Bundles: predetermined groupings of products that save a percentage when
-- bought together. Website only, retail (D2C) only. Built in FMG (Storefronts →
-- Bundles); there is no bundle product and no Fishbowl kit. The bag holds the
-- ordinary products, the storefront recognizes the grouping, and the order is
-- written as its real parts with the saving as a discount.
--
-- The pieces are a JSON list on the row (`slots`), ordered by hand:
--   { "kind": "product", "part": "110-00-08", "name": "…", "quantity": 1 }
--       that exact product
--   { "kind": "type", "type": "Hand + Body Lotion", "name": "…", "quantity": 1 }
--       any product of that type, in any scent
--   { "kind": "note", "name": "Cyprès Candle", "quantity": 1 }
--       a piece with no product behind it. Fine on a coming-soon page; a bundle
--       holding one cannot go on sale.
--
-- status:  draft        not on the storefront
--          coming_soon  has its page, and (optionally) a "Remind me" signup
--          live         saves `percent_off` whenever a bag makes it
--
-- The storefronts read this with the service role (as they do orders), so
-- there are no public policies.

create table if not exists public.storefront_bundles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  brand text not null check (brand in ('NI', 'Sassy')),
  -- The page address: /bundles/<slug>.
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  short_description text not null default '',
  long_description text not null default '',
  -- One benefit per line.
  benefits text not null default '',
  -- Photo URLs, the first is the lead image.
  images jsonb not null default '[]'::jsonb,
  slots jsonb not null default '[]'::jsonb,
  -- Every scented piece has to be the same scent.
  same_scent boolean not null default false,
  percent_off numeric(5, 2) check (percent_off is null or (percent_off > 0 and percent_off <= 90)),
  status text not null default 'draft' check (status in ('draft', 'coming_soon', 'live')),
  -- Also list it under Gifts.
  is_gift boolean not null default false,
  coming_label text,
  remind boolean not null default false,
  sort_order integer not null default 0,
  unique (brand, slug),
  check (status <> 'live' or percent_off is not null)
);

create index if not exists storefront_bundles_brand_status_idx
  on public.storefront_bundles (brand, status, sort_order);

alter table public.storefront_bundles enable row level security;

-- The first one, as a coming-soon gift: Cyprès Indulgence for Him. Eight of its
-- nine pieces are products; the candle isn't one yet, so it can't go on sale.
insert into public.storefront_bundles
  (brand, slug, name, short_description, long_description, benefits, slots, status, is_gift, remind, sort_order)
values (
  'NI',
  'cypres-indulgence',
  'Cyprès Indulgence for Him',
  'Nine essentials. One signature scent. The ultimate head-to-toe indulgence featuring our sophisticated Cyprès fragrance. A complete collection of luxurious grooming, body care and home fragrance essentials designed to cleanse, condition, moisturize and refresh.',
  E'Give him the ultimate grooming experience with Cyprès Indulgence for Him. This nine-piece collection brings together everything he needs for a complete head-to-toe routine, from invigorating shower essentials to nourishing skin care, beard care and fragrance.\n\nEach product features our signature Cyprès fragrance — a sophisticated blend of fresh, woodsy notes with a warm, masculine finish. Thoughtfully crafted with skin-loving ingredients, this collection transforms everyday grooming into a moment of indulgence. The coordinating Cyprès Candle extends the experience beyond the bath, filling his space with the same distinctive fragrance.\n\nSophisticated grooming. Effortless indulgence.',
  E'Complete Head-to-Toe Care – Nine coordinated essentials for hair, hands, body, beard and home fragrance.\nSignature Cyprès Fragrance – Fresh, woodsy and sophisticated with a warm, masculine finish.\nCleanse + Refresh – Hand Wash, Shower Gel and Shampoo gently cleanse.\nMoisturize + Nourish – Hand Lotion and Boxed Hand Crème soften and hydrate hardworking hands.\nCondition + Soften – Conditioner and Beard Oil help keep hair and facial hair soft and manageable.\nThe Finishing Touch – Fragrance Mist adds a final layer of distinctive Cyprès scent.\nSet the Mood – The coordinating Cyprès Candle brings sophisticated fragrance into his space.\nA Gift Worth Giving – An indulgent collection for the man who appreciates a little everyday luxury.',
  '[
    {"kind": "product", "part": "100-00-08", "name": "Hand + Face Wash", "quantity": 1},
    {"kind": "product", "part": "110-00-08", "name": "Hand + Body Lotion", "quantity": 1},
    {"kind": "product", "part": "121-00-08", "name": "Boxed Hand Crème", "quantity": 1},
    {"kind": "product", "part": "150-00-08", "name": "Bath + Shower Gel", "quantity": 1},
    {"kind": "product", "part": "270-00-08", "name": "Shampoo", "quantity": 1},
    {"kind": "product", "part": "271-00-08", "name": "Conditioner", "quantity": 1},
    {"kind": "product", "part": "273-00-08", "name": "Beard Oil", "quantity": 1},
    {"kind": "product", "part": "200-00-08", "name": "Fragrance Mist", "quantity": 1},
    {"kind": "note", "name": "Cyprès Candle", "quantity": 1}
  ]'::jsonb,
  'coming_soon',
  true,
  true,
  10
)
on conflict (brand, slug) do nothing;
