-- "Send for approval" on blog posts and social posts.
--
-- A draft its writer has finished is flagged for approval by stamping
-- review_requested_at. The post stays a draft — no new status — so every
-- existing list, filter and publish rule keeps working unchanged. The
-- dashboard's Approvals card lists drafts with the stamp set; approving
-- schedules the post (which takes it out of draft) and clears the stamp,
-- sending it back just clears the stamp.

alter table public.blog_posts
  add column if not exists review_requested_at timestamptz,
  add column if not exists review_requested_by uuid references auth.users (id) on delete set null;

alter table public.social_posts
  add column if not exists review_requested_at timestamptz,
  add column if not exists review_requested_by uuid references auth.users (id) on delete set null;

comment on column public.blog_posts.review_requested_at is
  'Set when the writer sends a draft for approval; cleared on approve or send back. See lib/approvals.ts.';
comment on column public.social_posts.review_requested_at is
  'Set when the writer sends a draft for approval; cleared on approve or send back. See lib/approvals.ts.';

create index if not exists blog_posts_review_idx
  on public.blog_posts (review_requested_at) where review_requested_at is not null;
create index if not exists social_posts_review_idx
  on public.social_posts (review_requested_at) where review_requested_at is not null;
