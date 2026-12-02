-- Store shoppers are not FMG staff.
--
-- The stores and FMG share one sign-in system, and every sign-up gets a
-- `profiles` row. Those rows came with access 'user', a staff role, so a
-- shopper's account counted as staff: in Settings → Team, in FMG's sign-in, and
-- in auth_is_internal(), which guards sales data. The FMG code was closed first
-- (lib/staff.ts); this makes the database agree.
--
-- Staff = a staff role AND a name. Staff are always added with one; store
-- sign-ups never are. Reps ('rep') are unchanged.

-- 1. A profile can be without a role (and a shopper's is).
alter table public.profiles alter column access drop not null;
alter table public.profiles alter column access drop default;

-- 2. The shoppers' profiles there are now lose their role.
update public.profiles
set access = null
where coalesce(trim(first_name), '') = ''
  and access is distinct from 'rep';

-- 3. Who is staff, for every policy that asks.
create or replace function auth_is_internal() returns boolean
  language sql security definer stable
as $$
  select exists (
    select 1 from profiles
    where id = auth.uid()
      and access in ('owner', 'admin', 'user', 'sales', 'marketing', 'investor', 'operations')
      and coalesce(trim(first_name), '') <> ''
  );
$$;
revoke all on function auth_is_internal() from public;
grant execute on function auth_is_internal() to authenticated;

-- 4. Roles are given, never taken. A new profile without a name gets none; and
--    only an owner or admin (or the server) can give or change one. Without
--    this, anyone signed in could write their own role if a profiles policy
--    lets people edit their own row.
create or replace function profiles_guard_access() returns trigger
  language plpgsql security definer
as $$
declare
  caller text := coalesce(auth.role(), '');
begin
  -- The server (service role) and direct database sessions are trusted.
  if caller in ('', 'service_role') then
    if tg_op = 'INSERT' and coalesce(trim(new.first_name), '') = '' and new.access is distinct from 'rep' then
      new.access := null;
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not auth_is_admin() or coalesce(trim(new.first_name), '') = '' then
      new.access := null;
    end if;
  elsif new.access is distinct from old.access and not auth_is_admin() then
    raise exception 'Only an owner or admin can change someone''s role.';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_access on public.profiles;
create trigger profiles_guard_access
  before insert or update on public.profiles
  for each row execute function profiles_guard_access();

-- 5. Tables any signed-in account could read (some, write): staff only.
do $$
begin
  if to_regclass('public.competitors') is not null then
    drop policy if exists "competitors auth all" on competitors;
    create policy "competitors auth all" on competitors for all to authenticated
      using (auth_is_internal()) with check (auth_is_internal());
  end if;
  if to_regclass('public.scrape_runs') is not null then
    drop policy if exists "scrape_runs auth all" on scrape_runs;
    create policy "scrape_runs auth all" on scrape_runs for all to authenticated
      using (auth_is_internal()) with check (auth_is_internal());
  end if;
  if to_regclass('public.competitor_stores') is not null then
    drop policy if exists "competitor_stores auth all" on competitor_stores;
    create policy "competitor_stores auth all" on competitor_stores for all to authenticated
      using (auth_is_internal()) with check (auth_is_internal());
  end if;
  if to_regclass('public.brand_settings') is not null then
    drop policy if exists "read brand_settings" on brand_settings;
    create policy "read brand_settings" on brand_settings for select to authenticated
      using (auth_is_internal());
  end if;
  if to_regclass('public.user_email_templates') is not null then
    drop policy if exists "shared select user templates" on user_email_templates;
    create policy "shared select user templates" on user_email_templates for select to authenticated
      using (auth_is_internal());
    drop policy if exists "shared insert user templates" on user_email_templates;
    create policy "shared insert user templates" on user_email_templates for insert to authenticated
      with check (user_id = auth.uid() and auth_is_internal());
    drop policy if exists "shared update user templates" on user_email_templates;
    create policy "shared update user templates" on user_email_templates for update to authenticated
      using (auth_is_internal()) with check (auth_is_internal());
    drop policy if exists "shared delete user templates" on user_email_templates;
    create policy "shared delete user templates" on user_email_templates for delete to authenticated
      using (auth_is_internal());
  end if;
  if to_regclass('public.sales_reps') is not null then
    drop policy if exists "read sales_reps" on sales_reps;
    create policy "read sales_reps" on sales_reps for select to authenticated
      using (auth_is_internal());
    drop policy if exists "write sales_reps" on sales_reps;
    create policy "write sales_reps" on sales_reps for all to authenticated
      using (auth_is_internal()) with check (auth_is_internal());
  end if;
  if to_regclass('public.email_asset_meta') is not null then
    drop policy if exists "email_asset_meta read" on public.email_asset_meta;
    create policy "email_asset_meta read" on public.email_asset_meta for select to authenticated
      using (auth_is_internal());
    drop policy if exists "email_asset_meta write" on public.email_asset_meta;
    create policy "email_asset_meta write" on public.email_asset_meta for all to authenticated
      using (auth_is_internal()) with check (auth_is_internal());
  end if;
  if to_regclass('public.email_template_grades') is not null then
    drop policy if exists "authenticated read template grades" on email_template_grades;
    create policy "authenticated read template grades" on email_template_grades for select to authenticated
      using (auth_is_internal());
  end if;
  if to_regclass('public.inventory_variance_overrides') is not null then
    drop policy if exists inventory_variance_overrides_read on public.inventory_variance_overrides;
    create policy inventory_variance_overrides_read on public.inventory_variance_overrides for select to authenticated
      using (auth_is_internal());
  end if;
  if to_regclass('public.fragrance_images') is not null then
    drop policy if exists "fragrance_images read" on public.fragrance_images;
    create policy "fragrance_images read" on public.fragrance_images for select to authenticated
      using (auth_is_internal());
  end if;
  if to_regclass('public.fragrance_image_exclusions') is not null then
    drop policy if exists "fragrance_image_exclusions read" on public.fragrance_image_exclusions;
    create policy "fragrance_image_exclusions read" on public.fragrance_image_exclusions for select to authenticated
      using (auth_is_internal());
  end if;
end $$;
