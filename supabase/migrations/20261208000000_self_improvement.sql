-- Self Improvement (/self-improvement, System): a daily review of the portal
-- that writes down where it could be better, for an owner or admin to approve,
-- dismiss or turn into a task.
--
-- improvement_ideas: one row per idea. Written by the daily review
-- (/api/cron/self-improvement, which reads where Sage fell short, open bug
-- reports and which pages people ask the most about) and by a Claude Code
-- review of the code itself (POST /api/self-improvement with the
-- SELF_IMPROVEMENT_TOKEN). An approved idea is what a Claude Code run picks up
-- to build; it reports back with a link to the change.
--
-- improvement_runs: one row per review, so the page can say when it last
-- looked and what it read, even on a day it found nothing new.
--
-- Service-role only: RLS on with no policies. The page reads through
-- /api/self-improvement (owner / admin).

create table if not exists improvement_ideas (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  -- daily_review | code_review | manual
  source          text not null default 'daily_review',
  -- bug | speed | clarity | missing | sage | cleanup
  kind            text not null default 'clarity',
  -- The page it is about, e.g. /customers ('' = the whole portal).
  area            text not null default '',
  title           text not null,
  -- What was seen that prompted it, in plain words.
  why             text not null default '',
  suggestion      text not null default '',
  -- small | medium | large
  effort          text not null default 'small',
  -- The instructions to hand to Claude Code to make the change.
  brief           text not null default '',
  -- new | approved | building | done | dismissed
  status          text not null default 'new',
  -- Lower-cased area + title: the same idea is never filed twice.
  fingerprint     text not null unique,
  decided_at      timestamptz,
  decided_by_name text,
  task_id         uuid,
  -- Where the change ended up (a pull request or commit link) and a line about it.
  result_url      text,
  result_note     text
);

create index if not exists improvement_ideas_status_idx on improvement_ideas (status, created_at desc);

comment on table improvement_ideas is
  'Self Improvement: ideas for making the portal better, from the daily review and Claude Code. Service-role only; RLS on with no policies.';

alter table improvement_ideas enable row level security;

create table if not exists improvement_runs (
  id      uuid primary key default gen_random_uuid(),
  ran_at  timestamptz not null default now(),
  source  text not null default 'daily_review',
  -- What the review read: { sageMisses, bugReports, busyPages }
  read    jsonb not null default '{}'::jsonb,
  added   int not null default 0,
  note    text
);

create index if not exists improvement_runs_ran_at_idx on improvement_runs (ran_at desc);

comment on table improvement_runs is
  'Self Improvement: one row per review run (what it read, how many ideas it added). Service-role only; RLS on with no policies.';

alter table improvement_runs enable row level security;
