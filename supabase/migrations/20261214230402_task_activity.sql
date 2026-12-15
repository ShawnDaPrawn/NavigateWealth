-- Staff history for one incarnation of a To-Do task. No client names, contact
-- details, credentials or copies of task contents in change notifications.
create table public.task_activity (
  seq bigint generated always as identity primary key,
  task_id text not null,
  task_created text not null,
  happened_at timestamptz not null default clock_timestamp(),
  actor_id text,
  author_name text,
  kind text not null check(kind in ('created','assigned','approved','status','edited','follow_up','deleted','update','client')),
  body text not null check(length(body) between 1 and 5000),
  client_id uuid,
  check (client_id is null or kind='client')
);
create index if not exists task_activity_history_idx on public.task_activity(task_id, task_created, seq desc);
create index if not exists task_activity_link_idx on public.task_activity(task_id,task_created,seq desc) include(client_id) where kind='client';
create index if not exists task_activity_updates_idx on public.task_activity(task_id,seq desc) where kind='update';
alter table public.task_activity enable row level security;
revoke all on public.task_activity from public, anon, authenticated, service_role;
grant select, insert on public.task_activity to service_role;
create policy task_service_read on public.task_activity for select to service_role using (true);
create policy task_service_append on public.task_activity for insert to service_role with check (true);
revoke all on sequence public.task_activity_seq_seq from public, anon, authenticated;
grant usage on sequence public.task_activity_seq_seq to service_role;

-- The trigger sees the committed operation, including insert-on-conflict updates.
-- Record only the fields that changed. Sorting and repeated saves stay silent.
create function public.record_task_change() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  t jsonb;
  previous jsonb;
  born text;
  who text;
  category text;
  note text;
  changed text;
begin
  t:=case when tg_op='DELETE' then old.value else new.value end;
  born:=coalesce(t->>'created_at',t->>'createdAt');
  if born is null or nullif(t->>'id','') is null then return null; end if;
  if tg_op='DELETE' then
    category:='deleted'; note:='Task deleted';
  elsif tg_op='INSERT' then
    category:='created'; note:='Task created'; who:=t->>'created_by';
  else
    previous:=old.value;
    who:=case when t#>>'{_nw_actor,at}'=t->>'updated_at' and t->'_nw_actor' is distinct from previous->'_nw_actor'
      then t#>>'{_nw_actor,id}' else nullif(current_setting('nw.task_actor',true),'') end;
    if previous->>'status' is distinct from t->>'status' then
      category:=case when previous->>'status'='awaiting_approval' and t->>'status'='completed' and t->>'approved_by' is not null then 'approved' else 'status' end;
      note:=case when category='approved' then 'Approved and completed'
        else 'Status changed from '||replace(coalesce(nullif(previous->>'status','new'),'to do'),'_',' ')||
          ' to '||replace(coalesce(nullif(t->>'status','new'),'to do'),'_',' ') end;
    end if;
    if t->'assignment_history' is distinct from previous->'assignment_history' then
      category:=coalesce(category,'assigned'); note:=concat_ws(' · ',note,'Task assignments changed');
    end if;
    if t->>'follow_up_date' is distinct from previous->>'follow_up_date'
       or t->>'waiting_reason' is distinct from previous->>'waiting_reason' then
      category:=coalesce(category,'follow_up');
      note:=concat_ws(' · ',note,case when t->>'follow_up_date' is null then 'Follow-up cleared'
        else 'Follow up '||left(t->>'follow_up_date',10) end);
    end if;
    select string_agg(replace(f,'_',' '),', ' order by f) into changed
    from unnest(array['title','description','priority','due_date','category','tags','reminder_frequency','is_template']) f
    where t->>f is distinct from previous->>f;
    if changed is not null then
      category:=coalesce(category,'edited'); note:=concat_ws(' · ',note,'Updated '||changed);
    end if;
    if category is null then return null; end if;
  end if;
  insert into public.task_activity(task_id,task_created,actor_id,kind,body)
  values(t->>'id',born,who,category,left(note,5000));
  return null;
end;
$$;
create trigger nw_task_changes after insert or update on public.kv_store_91ed8379
for each row when (new.key like 'task:%') execute function public.record_task_change();
create trigger nw_task_deletion after delete on public.kv_store_91ed8379
for each row when (old.key like 'task:%') execute function public.record_task_change();

create function public.start_task_work_as(p_task uuid,p_created text,p_updated text,p_actor text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
  perform set_config('nw.task_actor',p_actor,true);
  result:=public.start_task_work(p_task,p_created,p_updated);
  perform set_config('nw.task_actor','',true);
  return result;
end;
$$;

-- Only the projection below is sent to To-Do. Client identifiers are available
-- separately to staff who also have Client Management access.
create function public.task_entry(e public.task_activity)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_strip_nulls(jsonb_build_object('id',e.seq::text,'taskId',e.task_id,
    'authorId',e.actor_id,'authorName',e.author_name,'text',e.body,'createdAt',e.happened_at,'kind',e.kind));
$$;
create function public.task_history_page(p_task text,p_created text,p_before bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(a.entry order by a.seq desc),'[]'::jsonb) from (
    select e.seq,public.task_entry(e) as entry from public.task_activity e
    where e.task_id=p_task and e.task_created=p_created and (p_before is null or e.seq<p_before)
    order by e.seq desc limit 100
  ) a;
$$;

create function public.post_task_update(p_task text,p_created text,p_actor text,p_author text,p_text text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare entry public.task_activity;
begin
  perform 1 from public.kv_store_91ed8379 where key='task:'||p_task and value->>'id'=p_task
    and coalesce(value->>'created_at',value->>'createdAt')=p_created for update;
  if not found or nullif(btrim(p_actor),'') is null or nullif(btrim(p_text),'') is null then return null; end if;
  insert into public.task_activity(task_id,task_created,actor_id,author_name,kind,body)
  values(p_task,p_created,p_actor,p_author,'update',btrim(p_text)) returning * into entry;
  return public.task_entry(entry);
end;
$$;
create function public.task_update_times(p_tasks text[]) returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',task_id,'created',task_created,'at',happened_at)),'[]'::jsonb)
  from (select distinct on (task_id) task_id,task_created,happened_at from public.task_activity
    where kind='update' and task_id=any(p_tasks[1:500]) order by task_id,seq desc) latest;
$$;

create function public.current_task_client(p_task text) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('clientId',e.client_id,'revision',e.seq::text)
  from public.task_activity e join public.kv_store_91ed8379 t on t.key='task:'||p_task
  where e.kind='client' and e.task_id=p_task and e.task_created=coalesce(t.value->>'created_at',t.value->>'createdAt')
  order by e.seq desc limit 1;
$$;
create function public.set_task_client(p_task text,p_created text,p_actor text,p_client uuid,p_expected text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare current_link jsonb;
begin
  perform 1 from public.kv_store_91ed8379 where key='task:'||p_task and value->>'id'=p_task
    and coalesce(value->>'created_at',value->>'createdAt')=p_created
    and coalesce(value->>'status','new') in ('new','in_progress','blocked','waiting_client','waiting_provider')
    and coalesce(value->>'is_template',value->>'isTemplate','false')='false' for update;
  if not found or nullif(p_actor,'') is null then return false; end if;
  current_link:=public.current_task_client(p_task);
  if (current_link->>'revision') is distinct from p_expected then return false; end if;
  if (current_link->>'clientId') is not distinct from p_client::text then return true; end if;
  if p_client is not null and not exists (
    select 1 from public.kv_store_91ed8379 p
    left join public.kv_store_91ed8379 s on s.key='security:'||p_client::text
    where p.key='user_profile:'||p_client::text||':personal_info'
      and coalesce(lower(p.value->>'accountStatus'),'') in ('','active','approved')
      and coalesce(lower(p.value->>'applicationStatus'),'') not in ('rejected','declined')
      and coalesce(s.value->>'deleted','false')='false' and coalesce(s.value->>'suspended','false')='false'
      and not exists (select 1 from public.kv_store_91ed8379 where key='personnel:profile:'||p_client::text)
  ) then return false; end if;
  insert into public.task_activity(task_id,task_created,actor_id,kind,client_id,body)
  values(p_task,p_created,p_actor,'client',p_client,case when p_client is null then 'Client unlinked'
    when current_link->>'clientId' is null then 'Client linked' else 'Client link changed' end);
  return true;
end;
$$;
create function public.client_linked_tasks(p_client uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(row_data order by seq desc),'[]'::jsonb) from (
    select link.seq,jsonb_build_object('id',link.task_id,'title',t.value->>'title','status',t.value->>'status') as row_data
    from (select distinct on (task_id,task_created) task_id,task_created,client_id,seq
      from public.task_activity where kind='client' order by task_id,task_created,seq desc) link
    join public.kv_store_91ed8379 t on t.key='task:'||link.task_id
      and coalesce(t.value->>'created_at',t.value->>'createdAt')=link.task_created
    where link.client_id=p_client and coalesce(t.value->>'status','new')<>'archived'
      and coalesce(t.value->>'is_template',t.value->>'isTemplate','false')='false'
    order by link.seq desc limit 51
  ) matching;
$$;

revoke all on function public.record_task_change() from public,anon,authenticated;
revoke all on function public.start_task_work_as(uuid,text,text,text),public.task_entry(public.task_activity),
  public.task_history_page(text,text,bigint),public.post_task_update(text,text,text,text,text),
  public.task_update_times(text[]),public.current_task_client(text),public.set_task_client(text,text,text,uuid,text),
  public.client_linked_tasks(uuid) from public,anon,authenticated;
grant execute on function public.start_task_work_as(uuid,text,text,text),public.task_entry(public.task_activity),
  public.task_history_page(text,text,bigint),public.post_task_update(text,text,text,text,text),
  public.task_update_times(text[]),public.current_task_client(text),public.set_task_client(text,text,text,uuid,text),
  public.client_linked_tasks(uuid) to service_role;
