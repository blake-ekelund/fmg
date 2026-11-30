-- Moments on a bundle's page ("In the shower"): a photo that opens to show the
-- pieces that belong to it. Set on Catalog → Bundles; the page leaves the
-- section out when there are fewer than two.
--
--   [{ "title": "In the shower", "image": "https://…",
--      "pieces": ["150-00-08", "type:hand + body lotion", "note:Cyprès Candle"] }]

alter table public.storefront_bundles
  add column if not exists moments jsonb not null default '[]'::jsonb;
