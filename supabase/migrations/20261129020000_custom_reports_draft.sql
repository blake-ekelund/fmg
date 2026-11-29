-- Reports: preview before saving.
--
-- A report opened from a starter, or built by Sage, is created as a DRAFT: it
-- runs live and can be changed like any report, but only its creator sees it,
-- it is left off the team's list and its email schedule stays off until they
-- click Save. Drafts nobody saves are removed after 7 days.
--
-- Best-effort: without this column new reports are simply saved straight away,
-- as before.
alter table custom_reports
  add column if not exists is_draft boolean not null default false;
