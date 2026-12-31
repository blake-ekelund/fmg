-- The Sassy+Co brand guide needs the full section editor.
-- Existing topics, approvals and access policies are unchanged.
set local lock_timeout = '5s';
alter table public.sage_brain_versions
  drop constraint sage_brain_versions_content_check,
  drop constraint sage_brain_versions_approved_check,
  add constraint sage_brain_versions_content_check check (
    char_length(trim(content)) between 1 and
      case when topic in ('sassy','ni','ni-email','ni-blog','ni-social','sassy-email','sassy-blog','sassy-social','photo','copy','catalog',
        'ni-copy-shopper','ni-copy-wholesale','sassy-copy-shopper','sassy-copy-wholesale','ni-artwork','sassy-artwork') then 12000 else 1800 end
  ),
  add constraint sage_brain_versions_approved_check check (
    char_length(trim(approved)) between 1 and
      case when topic in ('sassy','ni','ni-email','ni-blog','ni-social','sassy-email','sassy-blog','sassy-social','photo','copy','catalog',
        'ni-copy-shopper','ni-copy-wholesale','sassy-copy-shopper','sassy-copy-wholesale','ni-artwork','sassy-artwork') then 12000 else 1800 end
  );
