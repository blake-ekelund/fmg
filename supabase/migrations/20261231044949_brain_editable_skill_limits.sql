-- Allow the nine skill guides to hold complete, versioned instructions.
-- Other Brain topics retain the 1,800 character limit and all role checks.
set local lock_timeout = '5s';
alter table public.sage_brain_versions
  drop constraint sage_brain_versions_content_check,
  drop constraint sage_brain_versions_approved_check,
  add constraint sage_brain_versions_content_check check (
    char_length(trim(content)) between 1 and
      case when topic in ('ni-email','ni-blog','ni-social','sassy-email','sassy-blog','sassy-social','photo','copy','catalog')
        then 12000 else 1800 end
  ),
  add constraint sage_brain_versions_approved_check check (
    char_length(trim(approved)) between 1 and
      case when topic in ('ni-email','ni-blog','ni-social','sassy-email','sassy-blog','sassy-social','photo','copy','catalog')
        then 12000 else 1800 end
  );
