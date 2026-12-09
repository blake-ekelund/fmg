-- Product photos: an on/off switch for what sales reps can see and download.
--
-- Every product photo used to reach reps on the rep portal's Brand Assets tab.
-- `share_with_reps` lets staff keep a photo for our own use (the storefronts,
-- emails, marketplaces) without offering it to reps. Default true, so nothing
-- changes until someone switches a photo off.
--
-- The switch is set per picture, not per product: the API writes it to every
-- row that points at the same file (storage_path), and the portal hides a file
-- if any of its rows is switched off.
--
-- A curation flag like email_asset_meta.share_scope, not access control.

alter table public.media_kit_assets
  add column if not exists share_with_reps boolean not null default true;
