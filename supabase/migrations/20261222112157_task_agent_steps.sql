-- To-Do slice 4b-3: an agent ticks steps and asks for help, a person answers,
-- and the board shows who has each card. Everything stays service_role only.
alter table public.task_agent_work
  -- What the agent needs from a person. Set only while it waits for the answer.
  add column if not exists question text check (length(question) between 1 and 1000),
  add column if not exists asked_at timestamptz,
  add column if not exists answered_at timestamptz;
grant update (question,asked_at,answered_at) on public.task_agent_work to service_role;

-- A checklist as people see it: what each step says and whether it is ticked.
create or replace function public.task_steps(p_list jsonb)
returns jsonb language sql immutable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_array(i->>'id',i->>'text',
    coalesce(i->'completed'='true'::jsonb,false)) order by n),'[]'::jsonb)
  from jsonb_array_elements(case jsonb_typeof(p_list) when 'array' then p_list else '[]'::jsonb end)
    with ordinality a(i,n);
$$;

-- A person's save replaces the whole list. It is refused (null) when the list
-- is no longer the one they were looking at, so it never undoes an agent's
-- tick. Who ticked a step, and when, is set here and never taken from a request.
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
  select coalesce(jsonb_agg((i-'done_by'-'done_at')||case
      when i->'completed' is distinct from 'true'::jsonb then '{}'::jsonb
      when was.step->'completed'='true'::jsonb then
        jsonb_strip_nulls(jsonb_build_object('done_by',was.step->'done_by','done_at',was.step->'done_at'))
      else jsonb_build_object('done_by',p_name,'done_at',clock_timestamp()) end order by n),'[]'::jsonb)
    into saved
    from jsonb_array_elements(p_items) with ordinality a(i,n)
    left join lateral (select s as step from jsonb_array_elements(stored) s where s->>'id'=i->>'id' limit 1) was on true;
  insert into public.kv_store_91ed8379(key,value) values('task_checklist:'||p_task,saved)
    on conflict (key) do update set value=excluded.value;
  return saved;
end;
$$;

-- An agent ticks a step, or unticks one it ticked itself.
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
  if ticked and not p_done and step->>'done_by' is distinct from label then
    return '{"result":"not_yours"}'::jsonb;
  end if;
  if ticked<>p_done then
    list:=jsonb_set(list,array[place::text],(step-'done_by'-'done_at')||jsonb_build_object('completed',p_done)
      ||case when p_done then jsonb_build_object('done_by',label,'done_at',clock_timestamp()) else '{}'::jsonb end);
    if p_preview is false then
      update public.kv_store_91ed8379 set value=list where key='task_checklist:'||p_task::text;
      update public.task_agent_work set changed_at=clock_timestamp() where id=w.id;
    end if;
  end if;
  return (select jsonb_build_object('result','ok','done',count(*) filter (where i->'completed'='true'::jsonb),'total',count(*))
    from jsonb_array_elements(list) i);
end;
$$;

-- The question is also an update on the card, so it stays in its history.
create or replace function public.ask_agent_help(p_agent uuid,p_task uuid,p_question text,p_preview boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  w public.task_agent_work;
  stamp timestamptz:=clock_timestamp();
begin
  w:=public.agent_task_lock(p_agent,p_task);
  if w.id is null or coalesce(length(btrim(p_question)),0) not between 1 and 1000 then return false; end if;
  if p_preview is not false then return true; end if;
  update public.task_agent_work set question=btrim(p_question),asked_at=stamp,answered_at=null,changed_at=stamp where id=w.id;
  return public.post_task_update(p_task::text,w.task_created,p_agent::text,w.agent_name||' (agent)',
    'Needs help: '||btrim(p_question)) is not null;
end;
$$;

-- A person answers the question they are looking at (p_asked). The agent reads
-- the answer as the newest update on its next run.
create or replace function public.answer_agent_task(
  p_task uuid,p_work uuid,p_asked timestamptz,p_answer text,p_actor uuid,p_name text
) returns boolean language plpgsql security invoker set search_path='' as $$
declare
  w public.task_agent_work;
  stamp timestamptz:=clock_timestamp();
begin
  perform 1 from public.kv_store_91ed8379 where key='task:'||p_task::text for update;
  if not found or nullif(btrim(p_answer),'') is null then return false; end if;
  update public.task_agent_work set question=null,asked_at=null,answered_at=stamp,opened_at=null,changed_at=stamp
    where id=p_work and task_id=p_task and state='given' and asked_at=p_asked returning * into w;
  if not found then return false; end if;
  return public.post_task_update(p_task::text,w.task_created,p_actor::text,p_name,
    'Answer for '||w.agent_name||': '||btrim(p_answer)) is not null;
end;
$$;

-- Who has each card, for the board: the last agent whose part still stands.
create or replace function public.board_task_agents()
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('task',w.task_id,'created',w.task_created,'name',w.agent_name,
    'state',case when w.state<>'given' then w.state when w.question is not null then 'help'
      when w.opened_at is not null then 'working' else 'given' end,
    'since',case when w.state='given' then coalesce(w.asked_at,w.opened_at,w.given_at) else w.changed_at end)),'[]'::jsonb)
  from (select distinct on (task_id) * from public.task_agent_work where state<>'stopped'
    order by task_id,given_at desc) w
  join public.kv_store_91ed8379 t on t.key='task:'||w.task_id::text
    and coalesce(t.value->>'created_at',t.value->>'createdAt')=w.task_created
  where coalesce(t.value->>'status','new')<>'archived';
$$;

-- ── Changed: the question and the answer travel with the card. ──────────────

create or replace function public.task_agent_card(p_task uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'agents',coalesce((select jsonb_agg(jsonb_build_object('id',a.agent,'name',a.label,'open',a.open)
      order by a.label) from public.task_agents() a),'[]'::jsonb),
    'work',(select jsonb_build_object('id',w.id,'agentId',w.agent_id,'agentName',w.agent_name,
        'instructions',w.instructions,'givenBy',w.given_by,'givenAt',w.given_at,'state',w.state,
        'openedAt',w.opened_at,'sentBackAt',w.sent_back_at,
        'question',w.question,'askedAt',w.asked_at,'answeredAt',w.answered_at,'changedAt',w.changed_at,
        'connected',exists(select 1 from public.task_agents() a where a.agent=w.agent_id))
      from public.task_agent_work w
      where w.task_id=p_task and w.task_created=coalesce(t.value->>'created_at',t.value->>'createdAt')
        and w.state<>'stopped'
      order by w.given_at desc limit 1))
  from public.kv_store_91ed8379 t
  where t.key='task:'||p_task::text and t.value->>'id'=p_task::text;
$$;

create or replace function public.follow_agent_task() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  k text:=substr(coalesce(new.key,old.key),6);
  now_at timestamptz:=clock_timestamp();
  was text:=coalesce(old.value->>'status','new');
  is_now text;
begin
  if k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return null; end if;
  if tg_op='DELETE' then
    update public.task_agent_work set state='stopped',changed_at=now_at
      where task_id=k::uuid and state in ('given','review');
    return null;
  end if;
  is_now:=coalesce(new.value->>'status','new');
  if is_now='completed' then
    update public.task_agent_work set state=case when state='review' then 'done' else 'stopped' end,changed_at=now_at
      where task_id=k::uuid and state in ('given','review');
  elsif is_now='archived' then
    update public.task_agent_work set state='stopped',changed_at=now_at
      where task_id=k::uuid and state in ('given','review');
  elsif was='completed' then
    -- Reopened: whoever finishes it now did it, so the card stops naming the agent.
    update public.task_agent_work set state='stopped',changed_at=now_at
      where task_id=k::uuid and state='done';
  elsif is_now='awaiting_approval' then
    -- The agent's own send set 'review' first, so this is a person finishing it.
    update public.task_agent_work set state='stopped',changed_at=now_at
      where task_id=k::uuid and state='given';
  elsif was='awaiting_approval' then
    -- Sent back, with a note on the card: the agent's again.
    update public.task_agent_work set state='given',opened_at=null,answered_at=null,sent_back_at=now_at,changed_at=now_at
      where task_id=k::uuid and state='review';
  end if;
  return null;
end;
$$;

create or replace function public.agent_tasks(p_agent uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',w.task_id,'title',w.task->>'title','priority',coalesce(w.task->>'priority','medium'),
      'due',left(coalesce(w.task->>'due_date',w.task->>'dueDate'),10),'given_at',w.given_at,
      'opened',w.opened_at is not null,'asked',w.question is not null,
      'answered_at',w.answered_at,'sent_back_at',w.sent_back_at))
      order by w.question is not null,w.given_at),'[]'::jsonb)
  from (select a.*,t.value as task from public.task_agent_work a
    join public.kv_store_91ed8379 t on t.key='task:'||a.task_id::text
      and coalesce(t.value->>'created_at',t.value->>'createdAt')=a.task_created
    where a.agent_id=p_agent and a.state='given' and coalesce(t.value->>'status','new') in ('new','in_progress')
    order by a.question is not null,a.given_at limit 50) w;
$$;

create or replace function public.open_agent_task(p_agent uuid,p_task uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  w public.task_agent_work;
  t jsonb;
begin
  w:=public.agent_task_lock(p_agent,p_task);
  if w.id is null then return null; end if;
  update public.task_agent_work set opened_at=clock_timestamp(),changed_at=clock_timestamp()
    where id=w.id and opened_at is null;
  select value into t from public.kv_store_91ed8379 where key='task:'||p_task::text;
  return jsonb_build_object(
    'task',jsonb_build_object('id',p_task,'title',t->>'title','description',t->>'description',
      'priority',coalesce(t->>'priority','medium'),'due',left(coalesce(t->>'due_date',t->>'dueDate'),10),
      'category',t->>'category','tags',coalesce(t->'tags','[]'::jsonb)),
    'instructions',w.instructions,'givenBy',w.given_by,'givenAt',w.given_at,'sentBackAt',w.sent_back_at,
    'question',w.question,'answeredAt',w.answered_at,
    'checklist',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',i->>'id','text',i->>'text',
        'done',coalesce(i->'completed'='true'::jsonb,false),'done_by',i->>'done_by','done_at',i->>'done_at')) order by n)
      from public.kv_store_91ed8379 c
      cross join lateral jsonb_array_elements(case jsonb_typeof(c.value) when 'array' then c.value else '[]'::jsonb end)
        with ordinality a(i,n)
      where c.key='task_checklist:'||p_task::text),'[]'::jsonb),
    'notes',coalesce((select jsonb_agg(jsonb_build_object('at',e.happened_at,'by',e.author_name,'text',e.body)
        order by e.seq desc)
      from (select * from public.task_activity where task_id=p_task::text and task_created=w.task_created
        and kind='update' order by seq desc limit 50) e),'[]'::jsonb),
    'files',coalesce((select jsonb_agg(jsonb_build_object('name',f->>'name','type',f->>'type','size',f->'size') order by n)
      from public.kv_store_91ed8379 c
      cross join lateral jsonb_array_elements(case jsonb_typeof(c.value) when 'array' then c.value else '[]'::jsonb end)
        with ordinality a(f,n)
      where c.key='task_attachments:'||p_task::text),'[]'::jsonb),
    'skill',(select jsonb_build_object('id',l.skill_id,'version',l.version)
      from public.task_skill_links l where l.task_id=p_task and l.task_created_at=w.task_created and l.unlinked_at is null)
  );
end;
$$;

create or replace function public.send_agent_task(p_agent uuid,p_task uuid,p_summary text,p_reviewer uuid,p_preview boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  w public.task_agent_work;
  stamp timestamptz:=clock_timestamp();
  left_over int;
begin
  w:=public.agent_task_lock(p_agent,p_task);
  if w.id is null or coalesce(length(btrim(p_summary)),0) not between 1 and 500 then return null; end if;
  select count(*) into left_over from public.kv_store_91ed8379 c
    cross join lateral jsonb_array_elements(case jsonb_typeof(c.value) when 'array' then c.value else '[]'::jsonb end) i
    where c.key='task_checklist:'||p_task::text and i->'completed' is distinct from 'true'::jsonb;
  if p_preview is not false then return jsonb_build_object('sent',false,'unticked',left_over); end if;
  -- Sending it settles an open question: the summary says what is left.
  update public.task_agent_work set state='review',question=null,asked_at=null,changed_at=stamp where id=w.id;
  -- The history names the agent: record_task_change reads this setting.
  perform set_config('nw.task_actor',p_agent::text,true);
  update public.kv_store_91ed8379 set value=(value-'completedAt')||jsonb_build_object(
    'status','awaiting_approval','updated_at',stamp,'completed_at',null,'reviewer_id',coalesce(p_reviewer,w.given_by),
    'waiting_reason',btrim(p_summary),'follow_up_date',null,'approved_by',null,'approved_at',null)
    where key='task:'||p_task::text;
  perform set_config('nw.task_actor','',true);
  return jsonb_build_object('sent',true,'unticked',left_over);
end;
$$;

revoke all on function public.task_steps(jsonb),public.save_task_checklist(text,jsonb,jsonb,text),
  public.tick_agent_step(uuid,uuid,text,boolean,boolean),public.ask_agent_help(uuid,uuid,text,boolean),
  public.answer_agent_task(uuid,uuid,timestamptz,text,uuid,text),public.board_task_agents()
  from public,anon,authenticated;
grant execute on function public.task_steps(jsonb),public.save_task_checklist(text,jsonb,jsonb,text),
  public.tick_agent_step(uuid,uuid,text,boolean,boolean),public.ask_agent_help(uuid,uuid,text,boolean),
  public.answer_agent_task(uuid,uuid,timestamptz,text,uuid,text),public.board_task_agents()
  to service_role;
