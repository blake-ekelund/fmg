-- Retail shoppers: confirm your email, see your earlier orders (2026-12-04).
--
-- Store accounts are created without an inbox check, so the email on an
-- account proves nothing by itself. A shopper who confirms it with a 6-digit
-- code can see the web orders placed with that address before they had an
-- account (the retail orders booked in Fishbowl on the WEB channel) — and only
-- those. Nothing is ever matched on a street address.
--
-- verified_email is the ADDRESS that was confirmed, not a yes/no: if the
-- account's email later changes, it no longer matches and the history closes
-- until the new address is confirmed.
--
-- The code itself is never stored — only a keyed hash, with its expiry.

alter table storefront_profiles add column if not exists verified_email text;
alter table storefront_profiles add column if not exists email_verified_at timestamptz;
alter table storefront_profiles add column if not exists email_code_hash text;
alter table storefront_profiles add column if not exists email_code_expires_at timestamptz;
alter table storefront_profiles add column if not exists email_code_sent_at timestamptz;
alter table storefront_profiles add column if not exists email_codes_sent integer not null default 0;
alter table storefront_profiles add column if not exists email_code_attempts integer not null default 0;

comment on column storefront_profiles.verified_email is
  'The email address this account confirmed with a code (lower case). Earlier orders are shown only while it equals the account''s current email.';
