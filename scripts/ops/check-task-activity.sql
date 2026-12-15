-- Execute together. No real tasks, staff or clients. All test rows roll back.
begin;
set local role service_role;
do $test$
declare
  task uuid:=gen_random_uuid();
  id text:=task::text;
  k text:='task:'||id;
  actor text:=gen_random_uuid()::text;
  a uuid:=gen_random_uuid();
  b uuid:=gen_random_uuid();
  entry jsonb;
  rev text;
begin
  if has_table_privilege('authenticated','public.task_activity','SELECT, INSERT, UPDATE, DELETE')
    or has_table_privilege('anon','public.task_activity','SELECT, INSERT, UPDATE, DELETE')
    or has_table_privilege('service_role','public.task_activity','UPDATE, DELETE, TRUNCATE')
    or exists (select from pg_proc where pronamespace='public'::regnamespace and proname in (
        'record_task_change','start_task_work_as','post_task_update','task_entry','task_history_page',
        'task_update_times','current_task_client','client_linked_tasks','set_task_client')
      and (has_function_privilege('anon',oid,'execute') or has_function_privilege('authenticated',oid,'execute')))
    then raise exception 'excessive grants'; end if;
  if public.post_task_update(id,'born',actor,'Test','missing') is not null then raise exception 'missing'; end if;
  insert into public.kv_store_91ed8379(key,value) values(k,jsonb_build_object('id',id,'title','Sample',
    'status','new','created_at','born','updated_at','before','created_by',actor));
  perform public.start_task_work_as(task,'born','before',actor);
  entry:=public.task_history_page(id,'born',null);
  if jsonb_array_length(entry)<>2 or entry#>>'{0,kind}' is distinct from 'status'
    or entry#>>'{0,authorId}' is distinct from actor or entry#>>'{1,kind}' is distinct from 'created'
    then raise exception 'start attribution'; end if;
  if public.post_task_update(id,'stale',actor,'Test','old') is not null
    or public.post_task_update(id,'born',actor,'Test',' ') is not null then raise exception 'invalid update'; end if;
  perform public.post_task_update(id,'born',actor,'Test','First');
  entry:=public.post_task_update(id,'born',actor,'Test',' Second ');
  if entry->>'text' is distinct from 'Second' or entry->>'authorId' is distinct from actor
    or public.task_history_page(id,'born',(entry->>'id')::bigint)#>>'{0,text}' is distinct from 'First'
    or public.task_update_times(array[id])#>>'{0,at}' is distinct from entry->>'createdAt'
    then raise exception 'updates'; end if;
  update public.kv_store_91ed8379 set value=value||jsonb_build_object('assignment_history','[]'::jsonb,
    'updated_at','after','_nw_actor',jsonb_build_object('id',actor,'at','after')) where key=k;
  entry:=public.task_history_page(id,'born',null);
  if entry#>>'{0,kind}' is distinct from 'assigned' or entry#>>'{0,authorId}' is distinct from actor
    then raise exception 'edit attribution'; end if;
  if public.set_task_client(id,'born',actor,a,null) then raise exception 'missing client'; end if;
  -- Seed synthetic link events directly so no client profile has to be created or touched.
  insert into public.task_activity(task_id,task_created,actor_id,kind,body,client_id)
    values(id,'born',actor,'client','Client linked',a);
  if public.client_linked_tasks(a)#>>'{0,id}' is distinct from id
    or public.task_history_page(id,'born',null)::text like '%'||a||'%'
    or public.set_task_client(id,'born',actor,null,null) then raise exception 'client privacy or revision'; end if;
  insert into public.task_activity(task_id,task_created,actor_id,kind,body,client_id)
    values(id,'born',actor,'client','Client link changed',b);
  rev:=public.current_task_client(id)->>'revision';
  if public.client_linked_tasks(a)<>'[]'::jsonb or public.client_linked_tasks(b)#>>'{0,id}' is distinct from id
    or not public.set_task_client(id,'born',actor,null,rev) then raise exception 'replace'; end if;
  if public.client_linked_tasks(b)<>'[]'::jsonb
    then raise exception 'replace or unlink'; end if;
  insert into public.task_activity(task_id,task_created,actor_id,kind,body,client_id)
    values(id,'born',actor,'client','Client linked',a);
  update public.kv_store_91ed8379 set value=value||'{"status":"awaiting_approval"}'::jsonb where key=k;
  rev:=public.current_task_client(id)->>'revision';
  if public.set_task_client(id,'born',actor,null,rev) or public.task_history_page(id,'born',null)#>>'{0,authorId}' is not null
    then raise exception 'review lock or stale actor'; end if;
  update public.kv_store_91ed8379 set value=jsonb_build_object('id',id,'created_at','different','status','new') where key=k;
  if public.current_task_client(id) is not null or public.client_linked_tasks(a)<>'[]'::jsonb
    or jsonb_array_length(public.task_history_page(id,'different',null))<>1
    or public.set_task_client(id,'born',actor,b,null) then raise exception 'reused ID'; end if;
end;
$test$;
rollback;
