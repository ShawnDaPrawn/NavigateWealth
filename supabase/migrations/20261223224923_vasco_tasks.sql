-- To-Do slice 5c: Vasco in the same list as the connected agents. It works
-- inside Navigate Wealth: the Edge Function starts it when a card is given to
-- it, answered or sent back, and it only writes a draft, which a person reviews.

-- Vasco's id, the same as VASCO_AGENT_ID in src/shared/task-agents.ts. It has
-- no connection, so nothing can sign in as it.
create or replace function public.vasco_agent()
returns uuid language sql immutable security invoker set search_path='' as $$
  select '7a5c0000-0000-4000-8000-000000000001'::uuid;
$$;

-- As before, and Vasco, unless a super admin has paused all AI access.
create or replace function public.task_agents()
returns table(agent uuid,label text,open bigint)
language sql stable security invoker set search_path='' as $$
  select a.id,a.name,(select count(*) from public.task_agent_work w where w.agent_id=a.id and w.state='given')
  from (
    select (k.value->>'id')::uuid as id,left(k.value->>'name',80) as name
    from public.kv_store_91ed8379 k
    where k.key like 'pvault-connection:%' and k.key='pvault-connection:'||(k.value->>'id')
      and k.value->>'status'='active' and nullif(btrim(k.value->>'name'),'') is not null
      and coalesce(k.value->>'tasks','work')<>'off'
      and (k.value->>'expiresAt')::timestamptz>statement_timestamp()
    union all
    select public.vasco_agent(),'Vasco' where not exists
      (select 1 from public.kv_store_91ed8379 where key='pvault-settings:global' and value->>'aiPaused'='true')
  ) a
  order by 2;
$$;

create or replace function public.task_agent_card(p_task uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'agents',coalesce((select jsonb_agg(jsonb_build_object('id',a.agent,'name',a.label,'open',a.open,
        'tool',k.value->>'tool','runs',left(k.value->>'runs',120),'checkedAt',k.value->>'tasksCheckedAt')
      order by a.label) from public.task_agents() a
        left join public.kv_store_91ed8379 k on k.key='pvault-connection:'||a.agent::text),'[]'::jsonb),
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

-- An agent's change of status shows its name, as its notes do.
create or replace function public.task_entry(e public.task_activity)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_strip_nulls(jsonb_build_object('id',e.seq::text,'taskId',e.task_id,
    'authorId',e.actor_id,'authorName',coalesce(e.author_name,
      case when e.actor_id=public.vasco_agent()::text then 'Vasco (agent)' end,
      (select left(k.value->>'name',80)||' (agent)'
        from public.kv_store_91ed8379 k where k.key='pvault-connection:'||e.actor_id)),
    'text',e.body,'createdAt',e.happened_at,'kind',e.kind));
$$;

-- The whole card, for one run only: null unless the card is waiting for Vasco.
-- After five minutes a run is taken to have stopped, and another may start.
create or replace function public.claim_vasco_task(p_task uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  w public.task_agent_work;
  card jsonb;
begin
  w:=public.agent_task_lock(public.vasco_agent(),p_task);
  if w.id is null or w.question is not null or w.opened_at>clock_timestamp()-interval '5 minutes'
    or not exists(select 1 from public.task_agents() a where a.agent=w.agent_id) then return null; end if;
  update public.task_agent_work set opened_at=null where id=w.id;
  card:=public.open_agent_task(w.agent_id,p_task);
  return card||(select jsonb_build_object('openedAt',opened_at) from public.task_agent_work where id=w.id);
end;
$$;

-- What that run made of it: a draft, which moves the card to Review with
-- p_note for the reviewer, or without one p_note as a question. False, and
-- nothing saved, once the run is no longer the one working on the card.
create or replace function public.finish_vasco_task(p_task uuid,p_opened timestamptz,p_draft text,p_note text,p_reviewer uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare w public.task_agent_work;
begin
  w:=public.agent_task_lock(public.vasco_agent(),p_task);
  if w.id is null or w.opened_at is distinct from p_opened then return false; end if;
  if p_draft is null then return public.ask_agent_help(w.agent_id,p_task,p_note,false); end if;
  if not public.add_agent_note(w.agent_id,p_task,p_draft,false)
    or public.send_agent_task(w.agent_id,p_task,p_note,p_reviewer,false) is null then
    raise exception 'The draft and its note must both be saved';
  end if;
  return true;
end;
$$;

revoke all on function public.vasco_agent(),public.claim_vasco_task(uuid),
  public.finish_vasco_task(uuid,timestamptz,text,text,uuid) from public,anon,authenticated;
grant execute on function public.vasco_agent(),public.claim_vasco_task(uuid),
  public.finish_vasco_task(uuid,timestamptz,text,text,uuid) to service_role;
