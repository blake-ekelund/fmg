-- Wholesale sign-up: PROVING "yes, that's us" (2026-12-03).
--
-- A shop that says it's an existing Fishbowl customer can now prove it and be
-- linked on the spot, instead of always waiting for Julie:
--   1. a 6-digit code sent to the email ALREADY on file for that customer, or
--   2. the number of one of that customer's past orders / invoices.
-- A handful of wrong tries and it falls back to a claim Julie confirms.
--
-- The code itself is never stored — only a keyed hash, with its expiry.

alter table storefront_profiles add column if not exists proof_code_hash text;
alter table storefront_profiles add column if not exists proof_code_expires_at timestamptz;
alter table storefront_profiles add column if not exists proof_customer_id text;
alter table storefront_profiles add column if not exists proof_codes_sent integer not null default 0;
alter table storefront_profiles add column if not exists proof_attempts integer not null default 0;
alter table storefront_profiles add column if not exists proved_via text;

comment on column storefront_profiles.proof_attempts is
  'Wrong answers to "prove you are this customer" (code or order number). At the limit the account falls back to a claim Julie confirms.';
comment on column storefront_profiles.proved_via is
  'How a returning account proved it: email_code | order_number (null = linked by Julie or not linked).';
