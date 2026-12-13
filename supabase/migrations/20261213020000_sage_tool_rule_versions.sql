-- Sage Rules: every saved wording is kept as a numbered version (v1.1, v1.2,
-- v2.1…), so an earlier one can be brought back. Rows are only ever added.
--
-- The first number goes up when the built-in wording in the code changes
-- (base_hash is a fingerprint of that built-in wording); the second counts
-- the saves made on top of it. Bringing back the original is a version too
-- (is_original = true, description = the built-in wording at that moment).
-- Written only through /api/help/rules.

create table if not exists public.sage_tool_rule_versions (
  id uuid primary key default gen_random_uuid(),
  tool text not null,
  major int not null,
  minor int not null,
  description text not null,
  is_original boolean not null default false,
  base_hash text not null,
  -- 'edit' | 'original' | 'restore'
  kind text not null default 'edit',
  -- For a restore: the version it brought back, e.g. 'v1.2'.
  restored_from text,
  saved_by uuid references auth.users (id) on delete set null,
  saved_by_name text,
  saved_at timestamptz not null default now(),
  unique (tool, major, minor)
);

create index if not exists sage_tool_rule_versions_tool_idx
  on public.sage_tool_rule_versions (tool, saved_at desc);

alter table public.sage_tool_rule_versions enable row level security;

drop policy if exists sage_tool_rule_versions_read on public.sage_tool_rule_versions;
create policy sage_tool_rule_versions_read on public.sage_tool_rule_versions
  for select to authenticated using (auth_is_internal());
