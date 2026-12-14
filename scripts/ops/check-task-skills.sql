-- Run as one batch. Every task, checklist and publication here is synthetic.
begin;
set local role service_role;
do $test$
declare
  tid uuid := gen_random_uuid();
  sid uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  stamp text := now()::text;
  key_task text := 'task:'||tid;
  key_list text := 'task_checklist:'||tid;
  procedure_doc jsonb := '{"title":"Example","steps":["One","Two"],"agentIds":["hidden"],"vasco":true}';
  link jsonb;
  items jsonb;
begin
  if has_table_privilege('authenticated','public.task_skill_links','SELECT')
    or has_function_privilege('anon','public.get_task_skill(uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.set_task_skill(uuid,text,uuid,integer,uuid,boolean,uuid)','EXECUTE')
    then raise exception 'Access grants'; end if;
  if public.get_task_skill(tid) is not null then raise exception 'Unexpected task'; end if;
  insert into public.kv_store_91ed8379(key,value) values
    (key_task,jsonb_build_object('id',tid,'created_at',stamp,'status','new','title','Synthetic')),
    (key_list,'[]');
  insert into public.operating_manual_revisions values(sid,1,'draft',procedure_doc,actor,now());
  if public.set_task_skill(tid,stamp,sid,1,null,true,actor)<>'withdrawn' then raise exception 'Draft'; end if;
  insert into public.operating_manual_revisions values(sid,2,'published',procedure_doc,actor,now());
  insert into public.operating_manual_revisions values(sid,3,'draft',procedure_doc,actor,now());
  if public.set_task_skill(tid,'old',sid,2,null,true,actor)<>'changed' then raise exception 'Stale task'; end if;
  if public.set_task_skill(tid,stamp,sid,2,null,true,actor)<>'ok' then raise exception 'Link'; end if;
  link:=public.get_task_skill(tid)->'link';
  select value into items from public.kv_store_91ed8379 where key=key_list;
  if link#>>'{skill,title}' is distinct from 'Example' or link->'skill' ? 'agentIds'
    or link->>'version' is distinct from '2' or items#>>'{0,text}' is distinct from 'One'
    or items#>>'{1,text}' is distinct from 'Two' or items#>>'{1,completed}' is distinct from 'false'
    then raise exception 'Pinned checklist'; end if;
  if public.set_task_skill(tid,stamp,sid,2,null,true,actor)<>'changed'
    or public.set_task_skill(tid,stamp,null,null,gen_random_uuid(),false,actor)<>'changed'
    then raise exception 'Stale request'; end if;
  insert into public.operating_manual_revisions values(sid,4,'published',procedure_doc,actor,now());
  if public.get_task_skill(tid)#>'{link,skill}' is distinct from 'null'::jsonb
    then raise exception 'Republished'; end if;
  if public.set_task_skill(tid,stamp,null,null,(link->>'id')::uuid,false,actor)<>'ok'
    then raise exception 'Unlink'; end if;
  if public.set_task_skill(tid,stamp,sid,4,null,true,actor)<>'occupied'
    or public.get_task_skill(tid)->'link' is distinct from 'null'::jsonb
    or (select value from public.kv_store_91ed8379 where key=key_list) is distinct from items
    then raise exception 'Replaced checklist'; end if;
  if public.set_task_skill(tid,stamp,sid,4,null,false,actor)<>'ok' then raise exception 'Link only'; end if;
  insert into public.operating_manual_revisions values(sid,5,'suspended',procedure_doc,actor,now());
  if public.get_task_skill(tid)#>'{link,skill}' is distinct from 'null'::jsonb then raise exception 'Suspended'; end if;
  update public.kv_store_91ed8379 set value=value||'{"created_at":"other","status":"archived"}' where key=key_task;
  if public.get_task_skill(tid)->'link' is distinct from 'null'::jsonb
    or public.set_task_skill(tid,'other',sid,4,null,false,actor)<>'changed'
    then raise exception 'Recreated or archived task'; end if;
end;
$test$;
rollback;
