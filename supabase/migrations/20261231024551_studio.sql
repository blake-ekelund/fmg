-- One insert per edit or review decision. A concurrent save of revision N+1
-- loses the unique-key race and must reload. No browser access to these rows.
create table public.fmg_studio_versions (
  id uuid not null,
  revision integer not null check (revision > 0),
  design jsonb not null check (jsonb_typeof(design) = 'object'),
  stage text not null check (stage in ('draft','review','approved','changes')),
  action text not null check (action in ('save','submit','approve','changes','reopen')),
  note text not null default '',
  actor_id uuid not null,
  actor text not null,
  sage boolean not null default false,
  at timestamptz not null default now(),
  output_id uuid not null default gen_random_uuid(),
  primary key (id,revision),
  unique (output_id),
  check (not sage or action = 'save')
);
alter table public.fmg_studio_versions enable row level security;
revoke all on public.fmg_studio_versions from public, anon, authenticated, service_role;
grant select,insert on public.fmg_studio_versions to service_role;
create index fmg_studio_latest on public.fmg_studio_versions (id,revision desc);

create view public.fmg_studio_cards with (security_invoker=true) as
select distinct on (id) id, revision, stage, action, note, actor, sage, at,
  design->>'name' as name, design->>'brand' as brand, design->>'kind' as kind,
  coalesce(jsonb_path_query_first(design, '$.blocks[*].image ? (@ != "")') #>> '{}', '') as cover,
  left(coalesce(nullif(design->>'headline',''),nullif(design#>>'{blocks,0,text}',''),design->>'copy'),140) as excerpt
from public.fmg_studio_versions order by id, revision desc;
revoke all on public.fmg_studio_cards from public, anon, authenticated;
grant select on public.fmg_studio_cards to service_role;
