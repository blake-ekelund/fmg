-- A retail checkout has no identity sequence. Only a confirmed payment
-- reaches orders. Existing order and wholesale numbering remain intact.
create table public.storefront_checkouts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  store text not null check (store in ('ni','sassy')),
  state text not null default 'open' check (state in ('open','pending','expired','failed','cancelled','converted')),
  stripe_session_id text unique,
  is_test boolean not null default false,
  order_id uuid unique references public.orders(id),
  profile_id uuid references public.storefront_profiles(id) on delete set null,
  contact_name text, email text, business_name text,
  subtotal numeric not null, shipping numeric not null, total numeric not null,
  packaging numeric not null default 0, gift_mailer boolean not null default false,
  items jsonb not null, discount numeric not null default 0, discounts jsonb,
  note text, unique_code text, contest_code text, chat_session text,
  recovery_emailed_at timestamptz, archived_at timestamptz,
  check ((state = 'converted') = (order_id is not null))
);
create index storefront_checkouts_recovery on public.storefront_checkouts (store, created_at desc)
  where state in ('open','expired') and not is_test and archived_at is null;
alter table public.storefront_checkouts enable row level security;
revoke all on public.storefront_checkouts from public, anon, authenticated;
grant select, insert, update on public.storefront_checkouts to service_role;

-- Only the signed Stripe webhook calls this. Lock before INSERT so duplicate
-- deliveries cannot consume a second number or send a second receipt.
create function public.confirm_storefront_checkout(
  p_checkout_id uuid, p_store text, p_session_id text, p_payment_intent text,
  p_amount_cents bigint, p_tax_cents bigint, p_buyer jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  c public.storefront_checkouts%rowtype;
  placed public.orders%rowtype;
begin
  select * into strict c from public.storefront_checkouts
    where id=p_checkout_id and store=p_store and stripe_session_id=p_session_id
    for update;
  if c.state='converted' then return null; end if;
  if c.state not in ('open','pending') or c.is_test or left(p_session_id,8) <> 'cs_live_' then
    raise exception 'Checkout is not payable';
  end if;
  if p_amount_cents is null or p_tax_cents is null or p_amount_cents < 0 or p_tax_cents < 0
     or p_amount_cents <> round(c.total * 100) + p_tax_cents
     or (p_amount_cents > 0 and nullif(p_payment_intent,'') is null) then
    raise exception 'Checkout payment does not match cart';
  end if;
  insert into public.orders (
    channel, source, store, payment_status, payment_terms, profile_id, business_name,
    contact_name, email, phone, ship_to, bill_to, payment_intent_id, subtotal,
    shipping, tax, packaging, gift_mailer, discount, discounts, total, items, note
  ) values (
    'd2c','storefront',c.store,'paid','credit card',c.profile_id,c.business_name,
    coalesce(p_buyer->>'contact_name',c.contact_name),coalesce(p_buyer->>'email',c.email),
    p_buyer->>'phone',nullif(p_buyer->'ship_to','null'::jsonb),nullif(p_buyer->'bill_to','null'::jsonb),
    p_payment_intent,c.subtotal,c.shipping,p_tax_cents/100.0,c.packaging,c.gift_mailer,
    c.discount,c.discounts,p_amount_cents/100.0,c.items,
    nullif(concat_ws(' · ',c.note,'stripe ' || p_payment_intent),'')
  ) returning * into placed;
  update public.storefront_checkouts set state='converted', order_id=placed.id where id=c.id;
  if c.unique_code is not null then
    update public.storefront_discount_codes set order_id=placed.number::text
      where code=c.unique_code and redeemed_at is not null and order_id is null;
  end if;
  if c.contest_code is not null and c.store='sassy' then
    update public.contest_entries set order_number=placed.number
      where code=c.contest_code and code_redeemed_at is not null and order_number is null;
  end if;
  return jsonb_build_object('order',to_jsonb(placed),'chat_session',c.chat_session);
end;
$$;
revoke all on function public.confirm_storefront_checkout(uuid,text,text,text,bigint,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.confirm_storefront_checkout(uuid,text,text,text,bigint,bigint,jsonb) to service_role;

-- The portal, analytics and recovery jobs use the same eligibility rules.
-- Keep old sessions recoverable without changing any historical numbers.
create view public.storefront_abandoned_carts with (security_invoker=true) as
with carts as (
  select id, store, created_at, email, contact_name, profile_id, items, total,
    recovery_emailed_at, false as legacy
  from public.storefront_checkouts
  where state in ('open','expired') and left(stripe_session_id,8)='cs_live_'
    and not is_test and archived_at is null
  union all
  select id, store, created_at, email, contact_name, profile_id, items, total,
    recovery_emailed_at, true as legacy
  from public.orders
  where channel='d2c' and source='storefront' and store in ('sassy','ni')
    and payment_status='unpaid' and status='new' and archived_at is null
    and cancelled_at is null and payment_intent_id is null
    and coalesce(note,'') !~* '\m(test|qa|verification)\M'
)
select c.* from carts c
where c.created_at <= now() - interval '1 hour'
  and not exists (
    select 1 from public.orders o where o.store=c.store and o.channel='d2c'
      and o.source='storefront' and o.payment_status='paid' and o.created_at>=c.created_at
      and (o.profile_id=c.profile_id or (nullif(trim(c.email),'') is not null
        and lower(trim(o.email))=lower(trim(c.email))))
  );
revoke all on public.storefront_abandoned_carts from public,anon,authenticated;
grant select on public.storefront_abandoned_carts to service_role;

-- Recheck the eligible set before claiming, including older in-flight orders.
create function public.claim_cart_reminder(p_store text, p_ids uuid[])
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  claimed boolean;
begin
  update public.storefront_checkouts c set recovery_emailed_at=now()
  where c.id=any(p_ids) and c.store=p_store and c.recovery_emailed_at is null
    and c.state in ('open','expired') and c.archived_at is null and not c.is_test
    and exists (select 1 from public.storefront_abandoned_carts a where a.id=c.id and not a.legacy);
  claimed := found;
  update public.orders o set recovery_emailed_at=now()
  where o.id=any(p_ids) and o.store=p_store and o.recovery_emailed_at is null
    and o.status='new' and o.payment_status='unpaid' and o.archived_at is null
    and exists (select 1 from public.storefront_abandoned_carts a where a.id=o.id and a.legacy);
  return claimed or found;
end;
$$;
revoke all on function public.claim_cart_reminder(text,uuid[]) from public,anon,authenticated;
grant execute on function public.claim_cart_reminder(text,uuid[]) to service_role;
