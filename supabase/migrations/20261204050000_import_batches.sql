-- Mass imports through Sage: one row per file someone asked Sage to import
-- (reps, products). Sage reads the file, matches each line to a record and
-- saves the proposal here. Nothing in the app changes until the person clicks
-- Apply on the card in the chat; the values that were there before are kept
-- on each row so the whole import can be undone.
--
-- Written only by the service-role API routes (/api/help/assistant proposes,
-- /api/imports/:id/apply and /undo act). RLS on with NO policies: nobody
-- reads or writes it directly.

create table if not exists import_batches (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users (id) on delete set null,
  -- reps | products
  kind        text not null,
  file_name   text not null default '',
  -- The file was read from a photo or PDF, so every line needs a human look.
  from_image  boolean not null default false,
  -- proposed | applied | undone
  status      text not null default 'proposed',
  -- file column -> field it was read as
  mapping     jsonb not null default '{}'::jsonb,
  -- { change, create, same, unsure, unmatched, skip }
  counts      jsonb not null default '{}'::jsonb,
  -- One entry per line of the file: its match, each field's old and new
  -- value, and (once applied) what was really there before.
  rows        jsonb not null default '[]'::jsonb,
  applied_at  timestamptz,
  applied_by  uuid references auth.users (id) on delete set null,
  undone_at   timestamptz,
  -- "61 updated, 4 added" / what an undo put back.
  result      text
);

create index if not exists import_batches_created_idx on import_batches (created_by, created_at desc);

comment on table import_batches is
  'Files imported through Sage (proposal, applied values, before-values for undo). Service-role only; RLS on with no policies.';

alter table import_batches enable row level security;
