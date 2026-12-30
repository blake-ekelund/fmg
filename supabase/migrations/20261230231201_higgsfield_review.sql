alter table public.higgsfield_jobs
  add column ai_deleted_at timestamptz,
  add column ai_deleted_by uuid,
  add column ai_purged_at timestamptz,
  add column ai_purged_by uuid,
  add column ai_purge_pending boolean not null default false,
  add column ai_move_token uuid,
  add column ai_move_started_at timestamptz,
  add column ai_product_part text,
  add constraint higgsfield_ai_review check (
    (ai_deleted_at is null) = (ai_deleted_by is null)
    and (ai_purged_at is null) = (ai_purged_by is null)
    and (ai_purged_at is null or ai_deleted_at is not null)
    and (not ai_purge_pending or ai_purged_at is not null)
    and (ai_deleted_at is null or (ai_saved_at is not null and moved_at is null))
    and (ai_move_started_at is null) = (ai_move_token is null)
    and (ai_move_token is null or (ai_saved_at is not null and ai_deleted_at is null and moved_at is null))
    and (ai_product_part is null or moved_at is not null)
  );

create index higgsfield_trash on public.higgsfield_jobs(ai_deleted_at desc, id)
  where ai_deleted_at is not null and ai_purged_at is null;

-- Link a verified media-kit file and finish its move in the same transaction.
-- No change to other images, fragrance groups, rep permissions or listings.
create function public.finish_higgsfield_product_move(
  p_job uuid, p_actor uuid, p_token uuid, p_part text, p_path text, p_hash text, p_live_confirmed boolean
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  next_position integer;
begin
  perform 1 from public.higgsfield_jobs where id=p_job and ai_move_token=p_token
    and ai_saved_at is not null and ai_deleted_at is null and moved_at is null
    and (slot='team' or (slot=p_actor::text and actor=p_actor)) for update;
  if not found then return 'changed'; end if;
  perform 1 from public.inventory_products where part=p_part for update;
  if not found then return 'missing'; end if;
  if p_live_confirmed is not true and exists (select 1 from public.storefront_products where part=p_part) then
    return 'live';
  end if;
  if not exists (select 1 from public.email_asset_meta where path='media-kit:'||p_path and sha256=p_hash) then
    return 'unverified';
  end if;
  if not exists (select 1 from public.media_kit_assets where part=p_part and storage_path=p_path) then
    select coalesce(max(coalesce(sort_order,999)),0)+1 into next_position
      from public.media_kit_assets where part=p_part;
    insert into public.media_kit_assets(part,asset_type,storage_path,is_primary,uploaded_by,sort_order,share_with_reps)
      values(p_part,'lifestyle',p_path,false,p_actor,next_position,false);
  end if;
  update public.higgsfield_jobs set moved_by=p_actor,moved_at=now(),library_path='media-kit:'||p_path,
    ai_product_part=p_part,ai_move_token=null,ai_move_started_at=null where id=p_job;
  return 'moved';
end;
$$;
revoke all on function public.finish_higgsfield_product_move(uuid,uuid,uuid,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.finish_higgsfield_product_move(uuid,uuid,uuid,text,text,text,boolean) to service_role;
