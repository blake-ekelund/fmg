-- Let Feedback & Testimonials save its statuses.
--
-- 20260723060000_storefront_feedback.sql declares
--   status in ('new', 'reviewed', 'actioned', 'archived')
-- but it used CREATE TABLE IF NOT EXISTS, and prod already had an older
-- storefront_feedback table whose status check allows a different set. So the
-- page's "Mark as read" / "Mark done" fail with
--   violates check constraint "storefront_feedback_status_check"
-- (20260726120000 reconciled the columns of that older table, not this check.)
--
-- Replace the check with the set the app uses. Idempotent, and no row is lost:
-- a status from the older design that the app doesn't know becomes 'reviewed'.

alter table public.storefront_feedback
  drop constraint if exists storefront_feedback_status_check;

update public.storefront_feedback
   set status = 'reviewed'
 where status is null
    or status not in ('new', 'reviewed', 'actioned', 'archived');

alter table public.storefront_feedback
  alter column status set default 'new',
  alter column status set not null;

alter table public.storefront_feedback
  add constraint storefront_feedback_status_check
  check (status in ('new', 'reviewed', 'actioned', 'archived'));
