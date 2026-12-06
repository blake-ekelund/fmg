-- Giving a removed person their access back (lib/offboarding.ts restoreAccess).
-- The offboarding record keeps when it was given back, by whom, and as what
-- role. A record with restored_at set no longer counts as open.
alter table staff_offboardings
  add column if not exists restored_at timestamptz,
  add column if not exists restored_by_name text,
  add column if not exists restored_role text;
