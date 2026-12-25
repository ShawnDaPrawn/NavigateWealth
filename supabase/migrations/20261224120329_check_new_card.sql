-- To-Do slice 6a: what the Agent Hub's create_task looks up before it makes a card.

-- `cards`: those that came from the same email (`same`) or its conversation,
-- newest first. Until this slice the email routine kept the ID of an email or a
-- conversation in an "outlook:" tag. `today`: how many cards this agent made in
-- the last 24 hours. `top`: the highest place in To do (the lowest sort_order).
create function public.check_new_card(p_agent uuid,p_message text,p_thread text)
returns jsonb language sql stable security invoker set search_path='' as $$
  with cards as (
    select value->>'id' as id,value->>'title' as title,coalesce(value->>'status','new') as status,
      value->>'created_at' as created,value->>'created_by'=p_agent::text as mine,
      case when jsonb_typeof(value->'sort_order')='number' then floor((value->>'sort_order')::numeric) end as place,
      coalesce((value#>>'{source,kind}'='email' and value#>>'{source,ref}'=p_message) or value->'tags' ? ('outlook:'||p_message),false) as same,
      coalesce((value#>>'{source,kind}'='email' and value#>>'{source,thread}'=p_thread) or value->'tags' ? ('outlook:'||p_thread),false) as talk
    from public.kv_store_91ed8379 where key like 'task:%'
  )
  select jsonb_build_object(
    'today',(select count(*) from cards where mine and created>to_char((now()-interval '1 day') at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS')),
    'top',coalesce((select min(place) from cards where status not in ('awaiting_approval','completed','archived')),0),
    'cards',coalesce((select jsonb_agg(jsonb_build_object('title',c.title,'status',c.status,'created',c.created,'same',c.same) order by c.same desc,c.created desc)
      from (select * from cards where same or talk order by same desc,created desc limit 10) c),'[]'::jsonb));
$$;
revoke all on function public.check_new_card(uuid,text,text) from public,anon,authenticated;
grant execute on function public.check_new_card(uuid,text,text) to service_role;
