-- Sage Usage: let an owner or admin mark a question where Sage fell short as
-- resolved (looked at, fixed, or nothing to do), so it drops off the
-- dashboard's "Where Sage fell short" card and out of "Needs a look".
-- Clearing resolved_at puts it back.
--
-- Same access as before: service-role only, RLS on with no policies. Written
-- through PATCH /api/help/usage (owner / admin).

alter table sage_usage_events add column if not exists resolved_at timestamptz;
alter table sage_usage_events add column if not exists resolved_by uuid references auth.users (id) on delete set null;
