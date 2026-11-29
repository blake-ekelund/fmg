-- Monthly marketing plans (/marketing/plan).
-- SAFE TO APPLY ANY TIME (one new table, nothing else touched).
--
-- One plan per calendar month. Sage drafts it with a team member (emails for
-- current / at-risk / churned customers, blog ideas, social ideas, website
-- changes), an owner or admin approves it, and the items are then built and
-- ticked off. Items live in one jsonb array: they are edited together, in
-- order, and never queried on their own.
--
-- Read and written only by the app's server routes (service role), so RLS is
-- on with no policies.

create table if not exists public.marketing_plans (
  id               uuid primary key default gen_random_uuid(),
  month            date not null unique,            -- first day of the month planned
  status           text not null default 'draft',   -- draft | approved
  goal             text,                            -- the month's one goal, in a sentence
  summary          text,                            -- the strategy in a short paragraph
  items            jsonb not null default '[]'::jsonb,
  context          jsonb,                           -- the data the plan was built on
  created_by       uuid,
  created_by_name  text,
  approved_by      uuid,
  approved_by_name text,
  approved_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table public.marketing_plans enable row level security;

comment on table public.marketing_plans is
  'Monthly marketing plan drafted with Sage and approved by an owner/admin (/marketing/plan).';
