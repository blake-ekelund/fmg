-- Shared work is served only through the authenticated staff API.
-- These are references to the actual tasks, boards and versioned Studio work.
create table public.fmg_projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  brief text not null default '' check (length(brief)<=3000),
  brand text not null default 'FMG' check (brand in ('FMG','NI','Sassy')),
  owner text, due_date date, board_id uuid references public.fmg_chat_rooms(id) on delete set null,
  status text not null default 'active' check (status in ('planned','active','paused','done','archived')),
  created_by uuid not null, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), revision integer not null default 1
);
create index fmg_projects_board on public.fmg_projects(board_id);
create table public.fmg_project_tasks (
  task_id uuid primary key references public.tasks(id) on delete cascade,
  project_id uuid not null references public.fmg_projects(id) on delete cascade,
  blocked_by uuid references public.fmg_project_tasks(task_id) on delete set null,
  check (blocked_by is distinct from task_id)
);
create index fmg_project_tasks_parent on public.fmg_project_tasks(project_id);
create index fmg_project_tasks_before on public.fmg_project_tasks(blocked_by);
-- Cards is a latest-version view. Validate the stable design ID when linking.
create table public.fmg_project_designs (
  project_id uuid not null references public.fmg_projects(id) on delete cascade,
  design_id uuid not null, primary key(project_id,design_id)
);
create index fmg_projects_design on public.fmg_project_designs(design_id);
create table public.fmg_project_events (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.fmg_projects(id) on delete cascade,
  actor uuid not null, sage boolean not null, event text not null,
  at timestamptz not null default now()
);
create index fmg_project_events_recent on public.fmg_project_events(project_id,id desc);
alter table public.fmg_projects enable row level security;
alter table public.fmg_project_tasks enable row level security;
alter table public.fmg_project_designs enable row level security;
alter table public.fmg_project_events enable row level security;
revoke all on public.fmg_projects,public.fmg_project_tasks,public.fmg_project_designs,public.fmg_project_events from public,anon,authenticated;
grant select,insert,update,delete on public.fmg_projects,public.fmg_project_tasks,public.fmg_project_designs,public.fmg_project_events to service_role;
grant usage on sequence public.fmg_project_events_id_seq to service_role;

-- One transaction per action, including template tasks. A failed link cannot
-- leave a partial project. Serialize dependency checks on the project row.
create function public.fmg_project_change(p_actor uuid,p_data jsonb,p_sage boolean)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  act text:=p_data->>'action';
  pid uuid:=(p_data->>'project_id')::uuid;
  tid uuid:=(p_data->>'task_id')::uuid;
  did uuid:=(p_data->>'design_id')::uuid;
  board uuid:=(p_data->>'board_id')::uuid;
  blocker uuid:=(p_data->>'blocked_by')::uuid;
  step jsonb; label text; msg text; old public.fmg_projects; walk uuid;
begin
  if board is not null and not exists(select 1 from public.fmg_chat_rooms where id=board and kind='board') then
    raise exception 'Board unavailable';
  end if;
  if act='create' then
    insert into public.fmg_projects(name,brief,brand,owner,due_date,status,board_id,created_by)
    values(p_data->>'name',coalesce(p_data->>'brief',''),coalesce(p_data->>'brand','FMG'),p_data->>'owner',
      (p_data->>'due_date')::date,coalesce(p_data->>'status','active'),board,p_actor) returning id into pid;
    msg:='Created the project';
  else
    select * into old from public.fmg_projects where id=pid for update;
    if not found then raise exception 'Project unavailable'; end if;
    if act='edit' then
      if old.revision is distinct from (p_data->>'revision')::int then raise exception 'Project changed'; end if;
      update public.fmg_projects set name=coalesce(p_data->>'name',name),brief=coalesce(p_data->>'brief',brief),
        brand=coalesce(p_data->>'brand',brand),status=coalesce(p_data->>'status',status),
        owner=case when p_data?'owner' then p_data->>'owner' else owner end,
        due_date=case when p_data?'due_date' then (p_data->>'due_date')::date else due_date end,
        board_id=case when p_data?'board_id' then board else board_id end where id=pid;
      msg:=case when p_data->>'status' is distinct from old.status and p_data?'status'
        then 'Set status to '||(p_data->>'status') else 'Updated project details' end;
    elsif act='note' then msg:=p_data->>'note';
    elsif act='add_tasks' then msg:='Added tasks';
    elsif act in ('link_design','unlink_design') then
      if act='link_design' then
        if not exists(select 1 from public.fmg_studio_cards where id=did and stage not in ('trash','archived')) then raise exception 'Design unavailable'; end if;
        insert into public.fmg_project_designs values(pid,did) on conflict do nothing;
        if not found then return pid; end if;
        msg:='Linked a Studio design';
      else
        delete from public.fmg_project_designs where project_id=pid and design_id=did;
        if not found then return pid; end if;
        msg:='Unlinked a Studio design';
      end if;
    elsif act in ('link_task','unlink_task','dependency','task_status') then
      select name into label from public.tasks where id=tid for update;
      if not found then raise exception 'Task unavailable'; end if;
      if act='link_task' then
        insert into public.fmg_project_tasks(task_id,project_id) values(tid,pid);
        msg:='Linked task · '||label;
      else
        if not exists(select 1 from public.fmg_project_tasks where project_id=pid and task_id=tid) then raise exception 'Task unavailable'; end if;
        if act='unlink_task' then
          delete from public.fmg_project_tasks where project_id=pid and task_id=tid;
          msg:='Unlinked task · '||label;
        elsif act='dependency' then
          walk:=blocker;
          while walk is not null loop
            if walk=tid then raise exception 'Circular dependency'; end if;
            select blocked_by into walk from public.fmg_project_tasks where project_id=pid and task_id=walk;
            if not found then raise exception 'Task unavailable'; end if;
          end loop;
          update public.fmg_project_tasks set blocked_by=blocker where task_id=tid;
          msg:='Updated dependency · '||label;
        else
          update public.tasks set status=p_data->>'task_status',completed=(p_data->>'task_status'='done') where id=tid;
          msg:=label||' · '||replace(p_data->>'task_status','_',' ');
        end if;
      end if;
    else raise exception 'Unknown project change';
    end if;
    update public.fmg_projects set revision=revision+1,updated_at=now() where id=pid;
  end if;
  if act in ('create','add_tasks') and p_data?'tasks' then
    for step in select value from jsonb_array_elements(p_data->'tasks') loop
      insert into public.tasks(name,description,owner,priority,due_date,created_by,completed,status)
      values(step->>'name',step->>'description',step->>'owner',coalesce(step->>'priority','Medium'),
        (step->>'due_date')::date,p_actor,false,'todo') returning id into tid;
      insert into public.fmg_project_tasks(task_id,project_id) values(tid,pid);
    end loop;
    msg:=msg||' · '||jsonb_array_length(p_data->'tasks')||' new task(s)';
  end if;
  insert into public.fmg_project_events(project_id,actor,sage,event) values(pid,p_actor,p_sage,msg);
  return pid;
end;
$$;
revoke all on function public.fmg_project_change(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.fmg_project_change(uuid,jsonb,boolean) to service_role;
