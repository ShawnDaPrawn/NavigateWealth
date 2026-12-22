-- A To-Do card given to one connected agent (Agent Hub → Agents). The agent
-- works on the card itself: it reads the card, posts notes and sends it for
-- review. Nothing here can complete a task, and only the Edge Functions
-- (service_role) can call any of it, with an identity they checked themselves.
create table if not exists public.task_agent_work (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  task_created text not null,
  agent_id uuid not null,
  agent_name text not null check (length(agent_name) between 1 and 80),
  instructions text not null check (length(instructions) between 1 and 4000),
  given_by uuid not null,
  given_at timestamptz not null default clock_timestamp(),
  -- given: the agent's to do. review: it sent the card for review. done: a
  -- person approved it. stopped: taken back, or a person finished the card.
  state text not null default 'given' check (state in ('given','review','done','stopped')),
  -- When the agent first read the card since it was given or sent back.
  opened_at timestamptz,
  sent_back_at timestamptz,
  changed_at timestamptz not null default clock_timestamp()
);
create unique index if not exists task_agent_work_active_idx
  on public.task_agent_work(task_id,task_created) where state in ('given','review');
create index if not exists task_agent_work_queue_idx
  on public.task_agent_work(agent_id,changed_at) where state in ('given','review');
create index if not exists task_agent_work_task_idx
  on public.task_agent_work(task_id,task_created,given_at desc);
alter table public.task_agent_work enable row level security;
revoke all on public.task_agent_work from public,anon,authenticated,service_role;
grant select,insert,update (state,opened_at,sent_back_at,changed_at) on public.task_agent_work to service_role;
create policy task_agent_work_service on public.task_agent_work for all to service_role using (true) with check (true);

-- The connected agents a card can be given to. Never the row or its hashes.
create or replace function public.task_agents()
returns table(agent uuid,label text,open bigint)
language sql stable security invoker set search_path='' as $$
  select (k.value->>'id')::uuid,left(k.value->>'name',80),
    (select count(*) from public.task_agent_work w
      where w.agent_id=(k.value->>'id')::uuid and w.state='given')
  from public.kv_store_91ed8379 k
  where k.key like 'pvault-connection:%' and k.key='pvault-connection:'||(k.value->>'id')
    and k.value->>'status'='active' and nullif(btrim(k.value->>'name'),'') is not null
    and (k.value->>'expiresAt')::timestamptz>statement_timestamp()
  order by 2;
$$;

-- Whose card it is now. Completed and taken-back work is history.
create or replace function public.task_agent_card(p_task uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'agents',coalesce((select jsonb_agg(jsonb_build_object('id',a.agent,'name',a.label,'open',a.open)
      order by a.label) from public.task_agents() a),'[]'::jsonb),
    'work',(select jsonb_build_object('id',w.id,'agentId',w.agent_id,'agentName',w.agent_name,
        'instructions',w.instructions,'givenBy',w.given_by,'givenAt',w.given_at,'state',w.state,
        'openedAt',w.opened_at,'sentBackAt',w.sent_back_at,
        'connected',exists(select 1 from public.task_agents() a where a.agent=w.agent_id))
      from public.task_agent_work w
      where w.task_id=p_task and w.task_created=coalesce(t.value->>'created_at',t.value->>'createdAt')
        and w.state<>'stopped'
      order by w.given_at desc limit 1))
  from public.kv_store_91ed8379 t
  where t.key='task:'||p_task::text and t.value->>'id'=p_task::text;
$$;

create or replace function public.give_task_to_agent(
  p_task uuid,p_created text,p_agent uuid,p_instructions text,p_actor uuid
) returns text language plpgsql security invoker set search_path='' as $$
declare
  t jsonb;
  label text;
  given uuid;
begin
  select value into t from public.kv_store_91ed8379 where key='task:'||p_task::text for update;
  if not found or t->>'id' is distinct from p_task::text or p_created is null
    or coalesce(t->>'created_at',t->>'createdAt') is distinct from p_created
    or coalesce(t->>'status','new') not in ('new','in_progress')
    or coalesce(t->>'is_template',t->>'isTemplate','false')<>'false' then return 'changed'; end if;
  select a.label into label from public.task_agents() a where a.agent=p_agent;
  if not found then return 'agent'; end if;
  -- Vasco may be drafting for this card (task_agent_runs).
  if exists(select 1 from public.task_skill_links l join public.task_agent_runs r on r.link_id=l.id
    where l.task_id=p_task and l.task_created_at=p_created and l.unlinked_at is null
      and r.state not in ('cancelled','completed')) then return 'busy'; end if;
  insert into public.task_agent_work(task_id,task_created,agent_id,agent_name,instructions,given_by)
    values(p_task,p_created,p_agent,label,btrim(p_instructions),p_actor)
    on conflict do nothing returning id into given;
  if given is null then return 'busy'; end if;
  insert into public.task_activity(task_id,task_created,actor_id,kind,body)
    values(p_task::text,p_created,p_actor::text,'assigned','Given to '||label||' (agent)');
  return 'ok';
end;
$$;

create or replace function public.stop_agent_task(p_task uuid,p_work uuid,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare w public.task_agent_work;
begin
  perform 1 from public.kv_store_91ed8379 where key='task:'||p_task::text for update;
  if not found then return false; end if;
  update public.task_agent_work set state='stopped',changed_at=clock_timestamp()
    where id=p_work and task_id=p_task and state='given' returning * into w;
  if not found then return false; end if;
  insert into public.task_activity(task_id,task_created,actor_id,kind,body)
    values(p_task::text,w.task_created,p_actor::text,'assigned','Taken back from '||w.agent_name||' (agent)');
  return true;
end;
$$;

-- The card follows what people do with it, whichever screen they use.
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
  elsif is_now='awaiting_approval' then
    -- The agent's own send set 'review' first, so this is a person finishing it.
    update public.task_agent_work set state='stopped',changed_at=now_at
      where task_id=k::uuid and state='given';
  elsif was='awaiting_approval' then
    -- Sent back, with a note on the card: the agent's again.
    update public.task_agent_work set state='given',opened_at=null,sent_back_at=now_at,changed_at=now_at
      where task_id=k::uuid and state='review';
  end if;
  return null;
end;
$$;
create trigger nw_task_work after update on public.kv_store_91ed8379
for each row when (new.key like 'task:%' and old.value->>'status' is distinct from new.value->>'status')
execute function public.follow_agent_task();
create trigger nw_task_work_deletion after delete on public.kv_store_91ed8379
for each row when (old.key like 'task:%') execute function public.follow_agent_task();

-- ── The agent's side. p_agent is always the authenticated connection. ───────

create or replace function public.agent_tasks(p_agent uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',w.task_id,'title',t.value->>'title','priority',coalesce(t.value->>'priority','medium'),
      'due',left(coalesce(t.value->>'due_date',t.value->>'dueDate'),10),'given_at',w.given_at,
      'opened',w.opened_at is not null,'sent_back_at',w.sent_back_at)) order by w.changed_at),'[]'::jsonb)
  from (select * from public.task_agent_work where agent_id=p_agent and state='given'
    order by changed_at limit 50) w
  join public.kv_store_91ed8379 t on t.key='task:'||w.task_id::text
    and coalesce(t.value->>'created_at',t.value->>'createdAt')=w.task_created
  where coalesce(t.value->>'status','new') in ('new','in_progress');
$$;

-- Locks the task, and answers only while the card is this agent's to work on.
create or replace function public.agent_task_lock(p_agent uuid,p_task uuid)
returns public.task_agent_work language plpgsql security invoker set search_path='' as $$
declare
  t jsonb;
  w public.task_agent_work;
begin
  select value into t from public.kv_store_91ed8379 where key='task:'||p_task::text for update;
  if not found or coalesce(t->>'status','new') not in ('new','in_progress') then return null; end if;
  select * into w from public.task_agent_work where task_id=p_task and agent_id=p_agent and state='given'
    and task_created=coalesce(t->>'created_at',t->>'createdAt');
  return w;
end;
$$;

-- The whole card. Reading it is what "Claude is working on this" means, so the
-- first read since it was given is recorded.
create or replace function public.open_agent_task(p_agent uuid,p_task uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  w public.task_agent_work;
  t jsonb;
begin
  w:=public.agent_task_lock(p_agent,p_task);
  if w.id is null then return null; end if;
  update public.task_agent_work set opened_at=clock_timestamp() where id=w.id and opened_at is null;
  select value into t from public.kv_store_91ed8379 where key='task:'||p_task::text;
  return jsonb_build_object(
    'task',jsonb_build_object('id',p_task,'title',t->>'title','description',t->>'description',
      'priority',coalesce(t->>'priority','medium'),'due',left(coalesce(t->>'due_date',t->>'dueDate'),10),
      'category',t->>'category','tags',coalesce(t->'tags','[]'::jsonb)),
    'instructions',w.instructions,'givenBy',w.given_by,'givenAt',w.given_at,'sentBackAt',w.sent_back_at,
    'checklist',coalesce((select jsonb_agg(jsonb_build_object('id',i->>'id','text',i->>'text',
        'done',coalesce(i->'completed'='true'::jsonb,false)) order by n)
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

create or replace function public.add_agent_note(p_agent uuid,p_task uuid,p_text text,p_preview boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare w public.task_agent_work;
begin
  w:=public.agent_task_lock(p_agent,p_task);
  if w.id is null or nullif(btrim(p_text),'') is null then return false; end if;
  if p_preview is not false then return true; end if;
  return public.post_task_update(p_task::text,w.task_created,p_agent::text,w.agent_name||' (agent)',p_text) is not null;
end;
$$;

-- Who may approve is worked out by the caller, from staff permissions, and
-- falls back to whoever gave the card. A null reviewer never reaches the card.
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
  update public.task_agent_work set state='review',changed_at=stamp where id=w.id;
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

-- An agent's change of status shows its name, as its notes do.
create or replace function public.task_entry(e public.task_activity)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_strip_nulls(jsonb_build_object('id',e.seq::text,'taskId',e.task_id,
    'authorId',e.actor_id,'authorName',coalesce(e.author_name,(select left(k.value->>'name',80)||' (agent)'
      from public.kv_store_91ed8379 k where k.key='pvault-connection:'||e.actor_id)),
    'text',e.body,'createdAt',e.happened_at,'kind',e.kind));
$$;

revoke all on function public.task_agents(),public.task_agent_card(uuid),
  public.give_task_to_agent(uuid,text,uuid,text,uuid),public.stop_agent_task(uuid,uuid,uuid),
  public.follow_agent_task(),public.agent_tasks(uuid),public.agent_task_lock(uuid,uuid),
  public.open_agent_task(uuid,uuid),public.add_agent_note(uuid,uuid,text,boolean),
  public.send_agent_task(uuid,uuid,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.task_agents(),public.task_agent_card(uuid),
  public.give_task_to_agent(uuid,text,uuid,text,uuid),public.stop_agent_task(uuid,uuid,uuid),
  public.agent_tasks(uuid),public.agent_task_lock(uuid,uuid),
  public.open_agent_task(uuid,uuid),public.add_agent_note(uuid,uuid,text,boolean),
  public.send_agent_task(uuid,uuid,text,uuid,boolean) to service_role;
