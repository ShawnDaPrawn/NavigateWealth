-- To-Do slice 6a: the Agent Hub's create_task checks and saves in one step.

-- Two emails of one conversation sent at the same moment would each see no card
-- and make one, and the daily limit could be passed the same way. One call at a
-- time looks (`check_new_card`) and saves. The card goes first in To do. `why`
-- says what stopped it: `same` email or card, `conversation`, `limit`, or `checked`
-- for a dry run that would have made the card.
create function public.create_agent_card(p_agent uuid,p_task jsonb,p_steps jsonb,p_separate boolean,p_limit integer,p_dry_run boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  card text:=p_task->>'id';
  known jsonb;
  cards jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('create_agent_card',0));
  known:=public.check_new_card(p_agent,p_task#>>'{source,ref}',p_task#>>'{source,thread}');
  select jsonb_agg(c) into cards from jsonb_array_elements(known->'cards') c where (c->>'same')::boolean;
  if cards is null then
    select jsonb_build_array(jsonb_build_object('title',value->>'title','status',coalesce(value->>'status','new'),'created',value->>'created_at','same',true))
      into cards from public.kv_store_91ed8379 where key='task:'||card;
  end if;
  if cards is not null then return jsonb_build_object('made',false,'why','same','cards',cards); end if;
  if jsonb_array_length(known->'cards')>0 and not p_separate then
    return jsonb_build_object('made',false,'why','conversation','cards',known->'cards');
  end if;
  if (known->>'today')::integer>=p_limit then return jsonb_build_object('made',false,'why','limit','cards','[]'::jsonb); end if;
  if p_dry_run then return jsonb_build_object('made',false,'why','checked','cards','[]'::jsonb); end if;
  insert into public.kv_store_91ed8379(key,value)
    values('task:'||card,p_task||jsonb_build_object('sort_order',(known->>'top')::numeric-1));
  if jsonb_array_length(p_steps)>0 then
    insert into public.kv_store_91ed8379(key,value) values('task_checklist:'||card,p_steps);
  end if;
  return jsonb_build_object('made',true);
end;
$$;
revoke all on function public.create_agent_card(uuid,jsonb,jsonb,boolean,integer,boolean) from public,anon,authenticated;
grant execute on function public.create_agent_card(uuid,jsonb,jsonb,boolean,integer,boolean) to service_role;
