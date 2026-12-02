-- Archive and cancel orders from Storefront orders (Faire, MarketTime, D2C).
--
-- archived_by   who archived it. Null = archived by the September clean-up,
--               which a marketplace Sync may undo for an order still open there.
--               Set = a person chose to, so a Sync leaves it archived.
-- cancelled_*   when, who and why an order was cancelled here. status becomes
--               'cancelled', which every Fishbowl, shipping and email job skips.

alter table public.orders
  add column if not exists archived_by text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by text,
  add column if not exists cancel_reason text;
