-- Amazon Payments: SKU corrections per settlement (Blake, 2026-12-04).
--
-- Amazon's settlement file carries the LISTING's SKU, which is sometimes not
-- the Fishbowl part ("BobBut mini LavYan" for 131-00-02), so the estimate
-- import fails on that line. A person corrects it on the entry's Amazon Data
-- by SKU table; the correction is kept here as { "<sku in the file>": "<part>" }
-- and applied whenever the entry is read or pushed. The original file and the
-- saved line groups are never rewritten.
alter table public.amazon_settlements
  add column if not exists sku_map jsonb not null default '{}'::jsonb;
