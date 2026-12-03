-- Customer care is view-only on the catalog.
--
-- The `operations` role (Karen, customer care) looks up Products, Bundles,
-- Inventory and Discounts to answer customers but never changes them. In the
-- Image Library she may add images, and change or delete only her own.
--
-- The app enforces this in three places that must agree: the pages
-- (lib/catalogAccess.ts), the API routes (requireCatalogEditor) and here. The
-- pages write some of these tables straight from the browser, so the database
-- has to refuse too.
--
-- Triggers, not RLS policies: some of these tables (inventory_products,
-- media_kit_products) were made outside migrations and their RLS state isn't
-- known, and a trigger applies either way. It only ever stops a signed-in
-- view-only user: the service role (our API routes, crons) has no auth.uid(),
-- and every other role is untouched, so nothing else changes.

-- 1. Who may change the catalog. Mirrors lib/catalogAccess.ts.
create or replace function public.auth_is_catalog_view_only() returns boolean
  language sql security definer stable
  set search_path = public
as $$
  select exists (
    select 1 from profiles
    where id = auth.uid()
      and access in ('operations')
  );
$$;

revoke all on function public.auth_is_catalog_view_only() from public;
grant execute on function public.auth_is_catalog_view_only() to authenticated, service_role;

create or replace function public.auth_can_edit_catalog() returns boolean
  language sql security definer stable
  set search_path = public
as $$
  select auth_is_internal() and not auth_is_catalog_view_only();
$$;

revoke all on function public.auth_can_edit_catalog() from public;
grant execute on function public.auth_can_edit_catalog() to authenticated, service_role;

-- 2. The guard: refuse any insert / update / delete by a view-only user.
create or replace function public.catalog_refuse_view_only() returns trigger
  language plpgsql security definer
  set search_path = public
as $$
begin
  if auth.uid() is not null and auth_is_catalog_view_only() then
    raise exception 'You can view this but not change it. Ask Blake or Brooke if something needs updating.'
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'inventory_products',
    'media_kit_products',
    'media_kit_assets',
    'storefront_bundles',
    'storefront_bundle_sets',
    'storefront_discounts',
    'storefront_discount_codes',
    'inventory_demand_overrides',
    'inventory_on_order_overrides',
    'inventory_variance_overrides',
    'purchasing_part_settings',
    'purchasing_vendor_settings',
    'fragrance_images',
    'fragrance_image_exclusions'
  ]
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists catalog_view_only on public.%I', t);
      execute format(
        'create trigger catalog_view_only before insert or update or delete on public.%I
           for each row execute function public.catalog_refuse_view_only()',
        t
      );
    end if;
  end loop;
end;
$$;

-- 3. Image Library: who added each image, so a view-only user can change or
--    delete their own uploads (and only those). Adding is always allowed.
alter table public.email_asset_meta
  add column if not exists uploaded_by uuid references auth.users (id) on delete set null;

create or replace function public.email_asset_meta_own_only() returns trigger
  language plpgsql security definer
  set search_path = public
as $$
begin
  if auth.uid() is not null and auth_is_catalog_view_only()
     and old.uploaded_by is distinct from auth.uid() then
    raise exception 'You can only change or delete images you added yourself.'
      using errcode = '42501';
  end if;
  -- Nobody re-assigns who added an image from the browser.
  if tg_op = 'UPDATE' and auth.uid() is not null
     and new.uploaded_by is distinct from old.uploaded_by and old.uploaded_by is not null then
    new.uploaded_by := old.uploaded_by;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists email_asset_meta_own_only on public.email_asset_meta;
create trigger email_asset_meta_own_only before update or delete on public.email_asset_meta
  for each row execute function public.email_asset_meta_own_only();
