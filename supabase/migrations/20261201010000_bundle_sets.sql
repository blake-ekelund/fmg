-- Bundle sets: one set ("Sink Set") in several scents, each scent its own bundle
-- and page. Managed on Catalog → Bundles.
--
-- A set holds the settings its scents share (`shared`). Every save writes a
-- shared value onto each scent's own row as well, so the storefront keeps
-- reading plain bundle rows and nothing about pricing changes. A scent with its
-- own value for a shared setting lists that setting in `overrides`.

create table if not exists public.storefront_bundle_sets (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  brand text not null check (brand in ('NI', 'Sassy')),
  -- The set's own address, /bundles/<slug>, opens its first available scent.
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- As shoppers read it in the menu.
  name text not null,
  -- What each scent's name ends in: "Lavender Ylang" + "Sink Set".
  short_name text not null,
  -- percent_off, benefits_rows, same_scent, sell_short, is_gift, coming_label,
  -- remind, moments_layout. What a new scent starts from.
  shared jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0,
  unique (brand, slug)
);

alter table public.storefront_bundle_sets enable row level security;

alter table public.storefront_bundles
  add column if not exists set_id uuid references public.storefront_bundle_sets (id) on delete set null,
  -- The scent as shoppers read it: "Lavender Ylang".
  add column if not exists scent_label text,
  add column if not exists overrides text[] not null default '{}',
  -- Edits not yet published, as { field: value }. Drafts have no page, so theirs
  -- are saved straight to the row.
  add column if not exists draft jsonb,
  -- Null = the old way: a short first line of long_description is the heading.
  add column if not exists story_heading text,
  -- [{ "title": "…", "text": "…" }]. Null = the lines of `benefits`.
  add column if not exists benefits_rows jsonb,
  -- { "height": "short" | "standard" | "tall", "open": 0 }
  add column if not exists moments_layout jsonb;

create index if not exists storefront_bundles_set_idx on public.storefront_bundles (set_id);

-- The six sets there are. Their scents' names end in the short name.
insert into public.storefront_bundle_sets (brand, slug, name, short_name, sort_order)
values
  ('NI', 'sink-set', 'Hand Wash + Hand Lotion Sink Set', 'Sink Set', 20),
  ('NI', 'body-care-duo', 'Body Care Duo', 'Body Care Duo', 30),
  ('NI', 'mani-pedi-duo', 'Mani-Pedi Duo', 'Mani-Pedi Duo', 40),
  ('NI', 'travel-duo', 'Travel Duo', 'Travel Duo', 50),
  ('NI', 'ultimate-spa-escape', 'Ultimate Spa Escape', 'Ultimate Spa Escape', 60),
  ('NI', 'hand-care-duo', 'Hand Care Duo', 'Hand Care Duo', 70)
on conflict (brand, slug) do nothing;

update public.storefront_bundles b
set
  set_id = s.id,
  scent_label = case
    when b.name like '% ' || s.short_name then left(b.name, length(b.name) - length(s.short_name) - 1)
    else b.name
  end
from public.storefront_bundle_sets s
where b.set_id is null and b.brand = s.brand and b.slug like s.slug || '-%';

-- A setting is shared only where every scent already has the same value; any
-- other stays each scent's own. So no page changes.
do $$
declare
  s record;
  f text;
  n integer;
begin
  for s in select id from public.storefront_bundle_sets where shared = '{}'::jsonb loop
    foreach f in array array['percent_off', 'same_scent', 'sell_short', 'is_gift', 'coming_label', 'remind'] loop
      execute format('select count(distinct coalesce(to_jsonb(%I), ''null''::jsonb)) from public.storefront_bundles where set_id = $1', f)
        into n using s.id;
      if n <= 1 then
        execute format(
          'update public.storefront_bundle_sets set shared = shared || jsonb_build_object(%L, (select coalesce(to_jsonb(%I), ''null''::jsonb) from public.storefront_bundles where set_id = $1 limit 1)) where id = $1',
          f, f
        ) using s.id;
      else
        update public.storefront_bundles set overrides = array_append(overrides, f) where set_id = s.id and not (f = any (overrides));
      end if;
    end loop;
    select count(distinct benefits) into n from public.storefront_bundles where set_id = s.id;
    if n > 1 then
      update public.storefront_bundles set overrides = array_append(overrides, 'benefits_rows')
      where set_id = s.id and not ('benefits_rows' = any (overrides));
    end if;
  end loop;
end $$;
