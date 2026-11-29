-- Folders on the Email Templates page.
-- SAFE TO APPLY ANY TIME (purely additive, both nullable).
--
--   folder       — the folder a template is filed in ("Welcome series",
--                  "Abandoned cart", …). Free text: a folder exists for as long
--                  as at least one template names it, so there is no folders
--                  table to keep in step. NULL = not filed.
--   folder_order — position inside the folder, for emails that belong together
--                  as a sequence (1 = first email). NULL = no set order.
--
-- Until this runs the page simply shows no folders, and Sage still creates the
-- emails (unfiled).

alter table email_templates
  add column if not exists folder       text,
  add column if not exists folder_order integer;

create index if not exists idx_email_templates_folder
  on email_templates (folder)
  where folder is not null;
