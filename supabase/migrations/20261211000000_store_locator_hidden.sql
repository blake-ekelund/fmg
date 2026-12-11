-- Accounts left off the storefronts' "Where to buy" lookup.
--
-- The lookup (lib/storeLocator.ts) shows shoppers the few wholesale stores
-- nearest their zip that recently ordered a product. A row here keeps every
-- location of that Fishbowl customer out of it: a store that asked not to be
-- listed, a chain we should not send shoppers to, an account that is not a
-- shop. Staff set it from the Store Finder page.
--
-- Service-role only: RLS on with no policies. FMG's API checks the caller.

create table if not exists public.store_locator_hidden (
  customer_id text primary key,
  hidden_by uuid,
  hidden_at timestamptz not null default now()
);

alter table public.store_locator_hidden enable row level security;
