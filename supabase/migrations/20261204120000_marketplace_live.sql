-- Marketplace listings, phase 5: "live" fields.
--
-- A field of a product (description, wholesale price, retail price, UPC) goes
-- LIVE on a site the first time someone pushes it there by hand. From then on,
-- saving that field in FMG sends it to the site without another click
-- (lib/marketplaceLive.ts). Nothing is live until that first manual push.
--
-- One row per site + product + field that has gone live:
--   last_value   what FMG last put on the site. If the site holds something
--                else, someone edited it there, and the update is HELD rather
--                than overwriting their work.
--   held_reason  why the latest update was not sent (big price jump, edited on
--                the site, over a limit…). Cleared when the field is in step.
--   off_at       live was turned off for this field (by hand, or by undoing a
--                push). A manual push turns it back on.
--
-- The row ('*', '*', '*') with off_at set pauses every live update at once.
--
-- Read and written only by FMG's server (service role).

create table if not exists public.marketplace_live (
  site         text not null,
  sku          text not null,
  field        text not null,
  live_since   timestamptz not null default now(),
  started_by   text,
  last_value   jsonb,
  last_sent_at timestamptz,
  held_reason  text,
  held_at      timestamptz,
  off_at       timestamptz,
  off_by       text,
  primary key (site, sku, field)
);

alter table public.marketplace_live enable row level security;
revoke all on public.marketplace_live from anon, authenticated;

-- Tells a live update from a push someone clicked.
alter table public.marketplace_push_log add column if not exists auto boolean not null default false;
