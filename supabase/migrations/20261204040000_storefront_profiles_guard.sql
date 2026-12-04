-- storefront_profiles: a shopper can edit their own details, and nothing else
-- (2026-12-04).
--
-- The row-level policy lets a signed-in shopper update their OWN row, but it
-- says nothing about WHICH columns. With the site's public key and their own
-- session, a shopper could write any column on their row straight to the
-- database: make themselves an approved wholesale account, point
-- fishbowl_customer_id at another shop (and read its order history), mark
-- NET 30 approved, or mark an email as confirmed.
--
-- The stores only ever write nine columns with the shopper's session (the
-- profile form). Everything else — role, approval, Fishbowl link, payment
-- terms, card on file, proof and email-confirmation state — is written by the
-- server with the service role. So: for anyone who is not the server, an
-- update keeps those nine columns and silently puts every other column back.
-- New columns are protected by default; add to `editable` to open one up.
--
-- Accounts are created by the stores' servers too, never from a browser
-- session, so a row inserted by anyone else is refused.

create or replace function public.storefront_profiles_guard() returns trigger
  language plpgsql
  set search_path = public
as $$
declare
  caller text := coalesce(auth.role(), '');
  editable constant text[] := array[
    'business_name', 'contact_name', 'phone', 'business_phone', 'website',
    'instagram', 'tax_id', 'business_type', 'expected_monthly_volume'
  ];
  kept jsonb;
begin
  -- The server (service role) and direct database sessions are trusted.
  if caller in ('', 'service_role') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'Storefront accounts are created by the store.';
  end if;
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
    into kept
    from jsonb_each(to_jsonb(new)) as e
   where e.key = any (editable);
  -- The row as it was, with only the editable columns taken from the update.
  new := jsonb_populate_record(old, kept);
  return new;
end;
$$;

-- Named to sort before storefront_profiles_touch, so updated_at is still set.
drop trigger if exists storefront_profiles_guard on public.storefront_profiles;
create trigger storefront_profiles_guard
  before insert or update on public.storefront_profiles
  for each row execute function public.storefront_profiles_guard();
