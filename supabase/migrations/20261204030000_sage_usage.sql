-- How the team uses Sage: one row per question asked, so the owner can see
-- what people ask, which pages they ask from, what Sage did, and where it
-- fell short. This is NOT chat history: the answer text is never stored and
-- nobody's past chats come back in the widget.
--
-- Written only by the service-role API routes (/api/help/assistant logs the
-- turn, /api/help/feedback stores the thumbs up/down). RLS on with NO
-- policies: anon/authenticated get nothing directly. Owners and admins read
-- it through Sage's own "sage_usage" dataset (and so through Reports).

create table if not exists sage_usage_events (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  user_id          uuid references auth.users (id) on delete set null,
  user_name        text,
  role             text,
  -- The page they were on when they asked.
  pathname         text,
  page_title       text,
  question         text not null default '',
  -- 1 = the first question of a chat, 2 = a follow-up, …
  turn             integer not null default 1,
  -- Comma-separated tool names Sage ran, in order ('' = answered from the guide).
  tools_used       text not null default '',
  tool_count       integer not null default 0,
  tool_error_count integer not null default 0,
  -- "Open …" / Download / confirm buttons Sage produced.
  action_count     integer not null default 0,
  -- answered | could_not_help (Sage said it can't / isn't sure) | error
  outcome          text not null default 'answered',
  answer_chars     integer not null default 0,
  duration_seconds numeric(8, 1) not null default 0,
  -- Thumbs from the person who asked: 1 = helpful, -1 = not helpful.
  rating           smallint check (rating in (-1, 1)),
  rated_at         timestamptz
);

create index if not exists sage_usage_events_created_idx on sage_usage_events (created_at desc);
create index if not exists sage_usage_events_user_idx on sage_usage_events (user_id, created_at desc);

comment on table sage_usage_events is
  'One row per question asked of Sage (question, page, tools, outcome, rating). No answer text. Service-role only; RLS on with no policies.';

alter table sage_usage_events enable row level security;
