-- Sage Usage: keep the workbooks Sage made, so an owner or admin can open the
-- same file from the Sage Usage page.
--
-- One entry per Download button Sage put under its answer:
--   [{ "label": "...", "filename": "...xlsx", "spec": { title, format, sheets } }]
-- The file itself is not stored. It is rebuilt from the spec when someone
-- clicks it (lib/assistant/reportExport.ts), under that person's own role.
alter table public.sage_usage_events add column if not exists files jsonb;
