-- Quarterly access review (lib/accessReview.ts, Settings → Team).
-- One row per review an owner signed off: who did it, when, and a snapshot of
-- everyone who had access at that moment with the decision made for each
-- (keep or remove). Rows are never edited: this is the evidence the review
-- happened.
create table if not exists access_reviews (
  id uuid primary key default gen_random_uuid(),
  reviewed_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_by_name text not null,
  -- [{ id, name, email, access, lastSignInAt, twoStep, decision }]
  people jsonb not null,
  kept int not null default 0,
  removed int not null default 0,
  notes text
);

comment on table access_reviews is
  'Signed-off access reviews: a snapshot of everyone with access and the keep/remove decision for each. Service-role only; RLS on with no policies.';

create index if not exists access_reviews_reviewed_at_idx on access_reviews (reviewed_at desc);

alter table access_reviews enable row level security;
