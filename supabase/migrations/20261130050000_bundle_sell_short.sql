-- A bundle that keeps selling when a piece sells out: buying every piece still in
-- stock (two at least) saves the same percentage. Off means all or nothing.

alter table public.storefront_bundles
  add column if not exists sell_short boolean not null default false;
