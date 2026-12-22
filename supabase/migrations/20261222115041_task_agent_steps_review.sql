-- A correction to 20261222112157 (task_agent_steps), from its review: two
-- connections may have the same name, so a step an agent ticks also keeps the
-- connection's id (`done_by_id`), and only that connection can untick it.
-- `done_by` stays the name people see. A person's save keeps both, and a
-- request sets neither.
create or replace function public.save_task_checklist(p_task text,p_items jsonb,p_base jsonb,p_name text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  stored jsonb;
  saved jsonb;
begin
  perform 1 from public.kv_store_91ed8379 where key='task:'||p_task for update;
  if not found or jsonb_typeof(p_items) is distinct from 'array' then return null; end if;
  select value into stored from public.kv_store_91ed8379 where key='task_checklist:'||p_task;
  if jsonb_typeof(stored) is distinct from 'array' then stored:='[]'::jsonb; end if;
  if p_base is not null and public.task_steps(p_base)<>public.task_steps(stored) then return null; end if;
  select coalesce(jsonb_agg((i-'done_by'-'done_by_id'-'done_at')||case
      when i->'completed' is distinct from 'true'::jsonb then '{}'::jsonb
      when was.step->'completed'='true'::jsonb then
        jsonb_strip_nulls(jsonb_build_object('done_by',was.step->'done_by',
          'done_by_id',was.step->'done_by_id','done_at',was.step->'done_at'))
      else jsonb_build_object('done_by',p_name,'done_at',clock_timestamp()) end order by n),'[]'::jsonb)
    into saved
    from jsonb_array_elements(p_items) with ordinality a(i,n)
    left join lateral (select s as step from jsonb_array_elements(stored) s where s->>'id'=i->>'id' limit 1) was on true;
  insert into public.kv_store_91ed8379(key,value) values('task_checklist:'||p_task,saved)
    on conflict (key) do update set value=excluded.value;
  return saved;
end;
$$;

create or replace function public.tick_agent_step(p_agent uuid,p_task uuid,p_step text,p_done boolean,p_preview boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  w public.task_agent_work;
  list jsonb;
  step jsonb;
  place int;
  label text;
  ticked boolean;
begin
  w:=public.agent_task_lock(p_agent,p_task);
  if w.id is null then return null; end if;
  label:=w.agent_name||' (agent)';
  select value into list from public.kv_store_91ed8379 where key='task_checklist:'||p_task::text;
  if jsonb_typeof(list) is distinct from 'array' then list:='[]'::jsonb; end if;
  select i,n-1 into step,place from jsonb_array_elements(list) with ordinality a(i,n)
    where i->>'id'=p_step order by n limit 1;
  if not found then return '{"result":"no_step"}'::jsonb; end if;
  ticked:=coalesce(step->'completed'='true'::jsonb,false);
  if ticked and not p_done and step->>'done_by_id' is distinct from p_agent::text then
    return '{"result":"not_yours"}'::jsonb;
  end if;
  if ticked<>p_done then
    list:=jsonb_set(list,array[place::text],(step-'done_by'-'done_by_id'-'done_at')||jsonb_build_object('completed',p_done)
      ||case when p_done then jsonb_build_object('done_by',label,'done_by_id',p_agent,'done_at',clock_timestamp()) else '{}'::jsonb end);
    if p_preview is false then
      update public.kv_store_91ed8379 set value=list where key='task_checklist:'||p_task::text;
      update public.task_agent_work set changed_at=clock_timestamp() where id=w.id;
    end if;
  end if;
  return (select jsonb_build_object('result','ok','done',count(*) filter (where i->'completed'='true'::jsonb),'total',count(*))
    from jsonb_array_elements(list) i);
end;
$$;
