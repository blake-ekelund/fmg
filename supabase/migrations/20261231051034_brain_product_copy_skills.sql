-- Four separately editable copy guides. Retain the old limit for historical
-- versions of 'copy'. Brain no longer reads or accepts that topic.
set local lock_timeout = '5s';
alter table public.sage_brain_versions
  drop constraint sage_brain_versions_content_check,
  drop constraint sage_brain_versions_approved_check,
  add constraint sage_brain_versions_content_check check (
    char_length(trim(content)) between 1 and
      case when topic in ('ni-email','ni-blog','ni-social','sassy-email','sassy-blog','sassy-social','photo','copy','catalog',
        'ni-copy-shopper','ni-copy-wholesale','sassy-copy-shopper','sassy-copy-wholesale') then 12000 else 1800 end
  ),
  add constraint sage_brain_versions_approved_check check (
    char_length(trim(approved)) between 1 and
      case when topic in ('ni-email','ni-blog','ni-social','sassy-email','sassy-blog','sassy-social','photo','copy','catalog',
        'ni-copy-shopper','ni-copy-wholesale','sassy-copy-shopper','sassy-copy-wholesale') then 12000 else 1800 end
  );

-- Staff-only comparisons. No trade prices, costs or internal notes in the view.
create view public.sage_copy_sources with (security_invoker=true) as
select p.part,p.brand,p.display_name,p.product_name,p.product_form,p.fragrance,p.size,p.infused_with,
  p.collection,p.msrp,p.case_pack,p.moq,p.barcode,p.storefront_channel,p.storefront_in_stock,
  coalesce(p.metafields->'notes','{}'::jsonb) as notes,
  jsonb_build_object('shortDescription',coalesce(m.short_description,''),
    'longDescription',coalesce(m.long_description,''),'benefits',coalesce(m.benefits,''),
    'ingredients',coalesce(m.ingredients_text,''),'howToUse',coalesce(m.how_to_use,'')) as copy
from public.inventory_products p left join public.media_kit_products m on m.part=p.part;
revoke all on public.sage_copy_sources from public, anon, authenticated;
grant select on public.sage_copy_sources to service_role;

create table public.sage_copy_drafts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  part text not null,
  channel text not null check(channel in ('shopper','wholesale','faire','markettime','catalog','shelf','staff','search','photos')),
  revision int not null default 1 check (revision>0),
  proposed jsonb not null check(jsonb_typeof(proposed)='object' and proposed<>'{}'::jsonb),
  original jsonb not null, basis jsonb not null,
  created_by uuid not null, created_at timestamptz not null default now(),
  approved_by uuid, approved_at timestamptz, evidence text,
  unique(group_id,channel)
);
create index sage_copy_history on public.sage_copy_drafts(part,channel,approved_at desc);
alter table public.sage_copy_drafts enable row level security;
revoke all on public.sage_copy_drafts from public, anon, authenticated;
grant select,insert,update on public.sage_copy_drafts to service_role;

-- Keep the marketplace source separate when a shopper description is published.
-- Existing products retain their normal source until a reviewer opts in.
create table public.sage_copy_listings (
  part text not null, site text not null check(site in ('faire','markettime')),
  description text, shopper_text text, primary key(part,site)
);
alter table public.sage_copy_listings enable row level security;
revoke all on public.sage_copy_listings from public, anon, authenticated;
grant select,insert,update on public.sage_copy_listings to service_role;

-- The editor API validates the server-stored text and checks role and evidence.
-- Serialize approvals against catalog edits. A stale tab cannot overwrite them.
create function public.approve_sage_copy(p_id uuid,p_revision int,p_actor uuid,p_evidence text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  d public.sage_copy_drafts%rowtype;
  current_facts jsonb;
  old_copy jsonb;
  new_copy jsonb;
  dest text;
begin
  select * into d from public.sage_copy_drafts where id=p_id for update;
  if not found or d.approved_at is not null or d.revision<>p_revision then return false; end if;
  perform 1 from public.inventory_products where part=d.part for update;
  if not found then return false; end if;
  perform 1 from public.media_kit_products where part=d.part for update;
  select to_jsonb(s) into current_facts from public.sage_copy_sources s where s.part=d.part;
  if current_facts is null or (current_facts-'copy') is distinct from (d.basis-'copy')
     or current_facts#>'{copy,ingredients}' is distinct from d.basis#>'{copy,ingredients}' then return false; end if;
  if d.channel='shopper' then
    old_copy:=current_facts->'copy';
    if old_copy is distinct from d.original then return false; end if;
    new_copy:=old_copy||d.proposed;
    if new_copy->>'longDescription' is distinct from old_copy->>'longDescription' then
      foreach dest in array array['faire','markettime'] loop
        insert into public.sage_copy_listings as l (part,site,description,shopper_text)
          values(d.part,dest,old_copy->>'longDescription',new_copy->>'longDescription')
        on conflict(part,site) do update set
          description=case when l.shopper_text=old_copy->>'longDescription' then l.description else excluded.description end,
          shopper_text=excluded.shopper_text
        where l.shopper_text is not null;
      end loop;
    end if;
    insert into public.media_kit_products(part,short_description,long_description,benefits,ingredients_text,how_to_use,updated_at)
      values(d.part,new_copy->>'shortDescription',new_copy->>'longDescription',new_copy->>'benefits',
        new_copy->>'ingredients',new_copy->>'howToUse',now())
      on conflict(part) do update set
        short_description=case when d.proposed?'shortDescription' then excluded.short_description else media_kit_products.short_description end,
        long_description=case when d.proposed?'longDescription' then excluded.long_description else media_kit_products.long_description end,
        benefits=case when d.proposed?'benefits' then excluded.benefits else media_kit_products.benefits end,
        ingredients_text=case when d.proposed?'ingredients' then excluded.ingredients_text else media_kit_products.ingredients_text end,
        how_to_use=case when d.proposed?'howToUse' then excluded.how_to_use else media_kit_products.how_to_use end,updated_at=now();
  else
    select proposed into old_copy from public.sage_copy_drafts
      where part=d.part and channel=d.channel and approved_at is not null order by approved_at desc limit 1;
    if coalesce(old_copy,'{}'::jsonb) is distinct from d.original then return false; end if;
    if d.channel in ('faire','markettime') then
      insert into public.sage_copy_listings (part,site,description,shopper_text)
      values(d.part,d.channel,d.proposed->>'description',null)
      on conflict(part,site) do update set description=excluded.description,shopper_text=null;
    end if;
  end if;
  update public.sage_copy_drafts set approved_at=clock_timestamp(),approved_by=p_actor,evidence=p_evidence,revision=revision+1 where id=p_id;
  return true;
end $$;
revoke all on function public.approve_sage_copy(uuid,int,uuid,text) from public, anon, authenticated;
grant execute on function public.approve_sage_copy(uuid,int,uuid,text) to service_role;
