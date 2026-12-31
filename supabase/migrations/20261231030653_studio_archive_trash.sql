-- Expand the two value checks only. Version history and service-only grants stay intact.
alter table public.fmg_studio_versions
  drop constraint fmg_studio_versions_stage_check,
  drop constraint fmg_studio_versions_action_check,
  add constraint fmg_studio_versions_stage_check check (stage in ('draft','review','approved','changes','archived','trash')),
  add constraint fmg_studio_versions_action_check check (action in ('save','submit','approve','changes','reopen','archive','trash','restore'));
