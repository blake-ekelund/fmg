-- Wholesale sign-up: "Yes, that's us" on a match Julie must check.
--
-- Only a VERIFIED email that's already on the Fishbowl customer links an
-- account on the buyer's word. A match on the street address or business name
-- (or an unverified email) is a claim: the account stays a new, pending shop
-- (no past orders, $300 minimum) until Julie confirms it on Storefronts →
-- Accounts, where she also sees how the sign-up differs from Fishbowl.
alter table public.storefront_profiles
  add column if not exists claimed_fishbowl_customer text,
  add column if not exists claimed_fishbowl_customer_id text,
  add column if not exists claim_via text,
  add column if not exists claimed_at timestamptz;

comment on column public.storefront_profiles.claimed_fishbowl_customer is
  'Fishbowl customer the buyer said they are, waiting for Julie to confirm (cleared once linked or created).';
