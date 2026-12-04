-- Wholesale payment terms (Sassy + NI), 2026-12-03.
--
-- Every wholesale order is paid by CREDIT CARD: the card on the account is
-- charged when the order ships. After three orders a shop may ask for NET 30
-- on its wholesale dashboard; FMG approves or declines it on Storefronts →
-- Accounts. Only an approved account's orders are invoiced NET 30.
--
--   null       credit card (the default)
--   requested  the shop asked; still credit card until decided
--   approved   NET 30
--   denied     credit card

alter table storefront_profiles add column if not exists net30_status text;
alter table storefront_profiles add column if not exists net30_requested_at timestamptz;
alter table storefront_profiles add column if not exists net30_decided_at timestamptz;
alter table storefront_profiles add column if not exists net30_decided_by text;

do $$ begin
  alter table storefront_profiles
    add constraint storefront_profiles_net30_status_check
    check (net30_status is null or net30_status in ('requested', 'approved', 'denied'));
exception when duplicate_object then null; end $$;

comment on column storefront_profiles.net30_status is
  'NET 30 terms: null = credit card (default), requested = shop asked, approved = invoiced NET 30, denied = stays credit card.';
