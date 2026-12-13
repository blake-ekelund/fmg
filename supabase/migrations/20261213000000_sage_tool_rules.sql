-- Sage Rules page (/sage-rules): the owner's own wording for one of Sage's
-- actions, used in place of the wording built into the code. One row per
-- action that has been changed; deleting the row puts the original back.
-- Read by lib/assistant/toolRules.ts; written only through /api/help/rules.

create table if not exists public.sage_tool_rules (
  tool text primary key,
  description text not null,
  updated_by uuid references auth.users (id) on delete set null,
  updated_by_name text,
  updated_at timestamptz not null default now()
);

alter table public.sage_tool_rules enable row level security;

-- Staff may read; changes go through the server (service role), owner only.
drop policy if exists sage_tool_rules_read on public.sage_tool_rules;
create policy sage_tool_rules_read on public.sage_tool_rules
  for select to authenticated using (auth_is_internal());
