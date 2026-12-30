-- The private object key is <job UUID>.jpg in the private higgsfield-images
-- bucket. No browser grants. Readers and moves go through staff-only routes.
alter table public.higgsfield_jobs
  add column ai_title text check (char_length(ai_title) between 1 and 140),
  add column ai_saved_at timestamptz,
  add column library_path text,
  add column moved_by uuid,
  add column moved_at timestamptz,
  add column private_removed_at timestamptz,
  add constraint higgsfield_result_closed check (
    ai_saved_at is null or (stage = 'closed' and content is null)
  ),
  add constraint higgsfield_result_move check (
    (moved_at is null and moved_by is null and library_path is null and private_removed_at is null)
    or (ai_saved_at is not null and moved_at is not null and moved_by is not null and library_path is not null)
  );

create index higgsfield_ai_images on public.higgsfield_jobs (ai_saved_at desc, id)
  where ai_saved_at is not null and moved_at is null;
create index higgsfield_outstanding on public.higgsfield_jobs (created_at)
  where stage in ('poll','ready');
