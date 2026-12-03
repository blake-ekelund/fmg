-- Wholesale onboarding (Sassy + NI), 2026-12-03.
--
-- storefront_profiles: which Fishbowl customer a wholesale account is, and
-- whether it's a RETURNING customer (the buyer confirmed a match) or NEW
-- (Julie approves, which creates the Fishbowl customer).
--
-- orders: the Stripe invoice FMG sends when a card-on-file wholesale order
-- ships (NET 30; the saved card is charged on the due date if still unpaid).

alter table storefront_profiles add column if not exists fishbowl_customer text;
alter table storefront_profiles add column if not exists fishbowl_customer_id text;
alter table storefront_profiles add column if not exists customer_kind text;
alter table storefront_profiles add column if not exists customer_kind_at timestamptz;
alter table storefront_profiles add column if not exists fishbowl_created_at timestamptz;
alter table storefront_profiles add column if not exists fishbowl_created_by text;

do $$ begin
  alter table storefront_profiles
    add constraint storefront_profiles_customer_kind_check
    check (customer_kind is null or customer_kind in ('returning', 'new'));
exception when duplicate_object then null; end $$;

comment on column storefront_profiles.fishbowl_customer is
  'Exact Fishbowl customer name this wholesale account books under (null = not linked yet).';
comment on column storefront_profiles.customer_kind is
  'returning = buyer confirmed a Fishbowl match; new = no match, Julie approves + creates the customer; null = not asked yet.';

alter table orders add column if not exists stripe_invoice_id text;
alter table orders add column if not exists invoice_number text;
alter table orders add column if not exists invoice_url text;
alter table orders add column if not exists invoice_sent_at timestamptz;
alter table orders add column if not exists invoice_due_at timestamptz;

create unique index if not exists idx_orders_stripe_invoice_id
  on orders (stripe_invoice_id) where stripe_invoice_id is not null;

comment on column orders.stripe_invoice_id is
  'Stripe invoice sent when a card-on-file wholesale order shipped (app/api/cron/charge-wholesale-due).';
