-- Blog posts and social posts need approval before they go out.
--
-- approved_at / approved_by record the sign-off. A scheduled post with no
-- approval is HELD: it stays scheduled, shows on the dashboard's Approvals
-- card, and does not go live when its time passes. Approving it later lets it
-- out at once.
--
--   blog    the storefront view and the pg_cron publish step below both
--           require approved_at, so the rule holds even if the app is bypassed
--   social  the publish cron only claims approved rows (lib/social/publish.ts)
--
-- Everything already out is marked approved so history reads correctly and
-- nothing live is affected. Posts that are scheduled right now are left
-- unapproved on purpose — they are the first ones to review.
--
-- This replaces the draft-flag idea in 20261129010000 (review_requested_at),
-- whose columns are now unused and left in place.

alter table public.blog_posts
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users (id) on delete set null;

alter table public.social_posts
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users (id) on delete set null;

comment on column public.blog_posts.approved_at is
  'Sign-off to go live. A scheduled post without it is held. See lib/approvals.ts.';
comment on column public.social_posts.approved_at is
  'Sign-off to go out. A scheduled post without it is held. See lib/approvals.ts.';

-- Already out = already approved.
update public.blog_posts
   set approved_at = coalesce(published_at, publish_at, updated_at, now())
 where status = 'published' and approved_at is null;

update public.social_posts
   set approved_at = coalesce(published_at, scheduled_at, updated_at, now())
 where status in ('publishing', 'published', 'partial') and approved_at is null;

-- The publish step: only approved posts flip to published.
create or replace function public.publish_due_blog_posts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  update public.blog_posts
     set status = 'published',
         published_at = coalesce(published_at, publish_at),
         updated_at = now()
   where status = 'scheduled'
     and publish_at is not null
     and publish_at <= now()
     and approved_at is not null;
  get diagnostics n = row_count;
  return n;
end;
$$;

comment on function public.publish_due_blog_posts() is
  'Flips APPROVED scheduled blog posts whose publish_at has passed to published. Run by pg_cron every 10 minutes.';

-- The storefront view: same columns as before; a scheduled post is live only
-- once its time has passed AND it is approved.
create or replace view public.storefront_blog_posts
with (security_invoker = off) as
  select
    id,
    brand,
    title,
    coalesce(nullif(slug, ''), public.blog_slugify(title)) as slug,
    body,
    seo_meta,
    tags,
    hero_image_url,
    coalesce(published_at, publish_at, created_at) as published_at,
    coalesce(published_at, publish_at, created_at) as created_at,
    updated_at
  from public.blog_posts
  where status = 'published'
     or (
       status = 'scheduled'
       and publish_at is not null
       and publish_at <= now()
       and approved_at is not null
     );

comment on view public.storefront_blog_posts is
  'Live blog posts for the storefronts: published, plus APPROVED scheduled posts whose publish_at has passed. Drafts and unapproved posts never appear. created_at is the effective publish date. security_invoker=off so the anon key reads it past blog_posts RLS.';

grant select on public.storefront_blog_posts to anon, authenticated;

create index if not exists blog_posts_awaiting_approval_idx
  on public.blog_posts (publish_at) where status = 'scheduled' and approved_at is null;
create index if not exists social_posts_awaiting_approval_idx
  on public.social_posts (scheduled_at) where status = 'scheduled' and approved_at is null;
