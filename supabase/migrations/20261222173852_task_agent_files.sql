-- Files on a To-Do card, for the agent working on it: it adds a file, and reads
-- one that is there. The file itself is in the private storage bucket; the
-- card's list is `task_attachments:<task id>` in the key-value table, as before.
-- An agent is told a file's id, name, type, size and who added it, and never
-- its path or signed address. Only the Edge Functions (service_role) can call
-- any of it.

-- A one-time address that takes one file from one agent for one card. Only the
-- hash of the address is kept, and using it deletes the row.
create table if not exists public.task_agent_uploads (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  work_id uuid not null references public.task_agent_work(id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  expires_at timestamptz not null
);
create index if not exists task_agent_uploads_work_idx on public.task_agent_uploads(work_id);
alter table public.task_agent_uploads enable row level security;
revoke all on public.task_agent_uploads from public,anon,authenticated,service_role;
grant select,insert,delete on public.task_agent_uploads to service_role;
create policy task_agent_uploads_service on public.task_agent_uploads
  for all to service_role using (true) with check (true);

-- Adds one file to a card's list in one step, so two files that arrive together
-- are both kept. A new task's files can come before the task itself.
create or replace function public.add_task_file(p_task text,p_file jsonb)
returns void language sql security invoker set search_path='' as $$
  insert into public.kv_store_91ed8379 as k (key,value) values('task_attachments:'||p_task,jsonb_build_array(p_file))
    on conflict (key) do update set value=case jsonb_typeof(k.value) when 'array' then k.value else '[]'::jsonb end
      ||jsonb_build_array(p_file);
$$;

-- Takes one file off the list and returns it, or null when it is not there.
create or replace function public.remove_task_file(p_task text,p_file text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  list jsonb;
  gone jsonb;
begin
  select value into list from public.kv_store_91ed8379 where key='task_attachments:'||p_task for update;
  if jsonb_typeof(list) is distinct from 'array' then return null; end if;
  select f into gone from jsonb_array_elements(list) f where f->>'id'=p_file limit 1;
  if gone is null then return null; end if;
  update public.kv_store_91ed8379 set value=coalesce((select jsonb_agg(f order by n)
      from jsonb_array_elements(list) with ordinality a(f,n) where f->>'id' is distinct from p_file),'[]'::jsonb)
    where key='task_attachments:'||p_task;
  return gone;
end;
$$;

-- An agent's file: null when the card is not its own to work on, 'full' at 50
-- files, else 'ok'. With no file, or as a preview, it checks and saves nothing.
-- The list says which agent added it, whatever the file says.
create or replace function public.add_agent_file(p_agent uuid,p_task uuid,p_file jsonb,p_preview boolean)
returns text language plpgsql security invoker set search_path='' as $$
declare
  w public.task_agent_work;
begin
  w:=public.agent_task_lock(p_agent,p_task);
  if w.id is null then return null; end if;
  if (select jsonb_typeof(value)='array' and jsonb_array_length(value)>=50
    from public.kv_store_91ed8379 where key='task_attachments:'||p_task::text) then return 'full'; end if;
  if p_preview is false and p_file is not null then
    perform public.add_task_file(p_task::text,p_file||jsonb_build_object('uploadedBy',w.agent_name||' (agent)'));
    update public.task_agent_work set changed_at=clock_timestamp() where id=w.id;
  end if;
  return 'ok';
end;
$$;

-- Opens a one-time address for a file. The same answers as add_agent_file.
create or replace function public.open_agent_upload(p_agent uuid,p_task uuid,p_hash text,p_name text)
returns text language plpgsql security invoker set search_path='' as $$
declare
  answer text:=public.add_agent_file(p_agent,p_task,null,true);
  w public.task_agent_work;
begin
  if answer is distinct from 'ok' then return answer; end if;
  w:=public.agent_task_lock(p_agent,p_task);
  delete from public.task_agent_uploads where work_id=w.id and expires_at<=clock_timestamp();
  if (select count(*) from public.task_agent_uploads where work_id=w.id)>=20 then return 'full'; end if;
  insert into public.task_agent_uploads values(p_hash,w.id,p_name,clock_timestamp()+interval '15 minutes');
  return 'ok';
end;
$$;

-- Uses an address up, and says whose card and which file it was for: null when
-- it is unknown, used or too old, or the card is no longer that agent's.
create or replace function public.use_agent_upload(p_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  u public.task_agent_uploads;
  w public.task_agent_work;
begin
  delete from public.task_agent_uploads where token_hash=p_hash returning * into u;
  if u.token_hash is null or u.expires_at<=clock_timestamp() then return null; end if;
  select * into w from public.task_agent_work where id=u.work_id;
  if (public.agent_task_lock(w.agent_id,w.task_id)).id is distinct from w.id then return null; end if;
  return jsonb_build_object('agent',w.agent_id,'agentName',w.agent_name,'task',w.task_id,'name',u.name);
end;
$$;

-- One file on the agent's own card, with its path for the server to read it by:
-- null when the card is not its own, '{}' when the card has no such file.
create or replace function public.agent_task_file(p_agent uuid,p_task uuid,p_file text)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if (public.agent_task_lock(p_agent,p_task)).id is null then return null; end if;
  return coalesce((select jsonb_build_object('name',f->>'name','type',f->>'type','size',f->'size','path',f->>'path')
    from public.kv_store_91ed8379 c
    cross join lateral jsonb_array_elements(case jsonb_typeof(c.value) when 'array' then c.value else '[]'::jsonb end) f
    where c.key='task_attachments:'||p_task::text and f->>'id'=p_file limit 1),'{}'::jsonb);
end;
$$;

-- ── Changed: each file has its id, who added it and when. ──────────────────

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
    'files',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',f->>'id','name',f->>'name',
        'type',f->>'type','size',f->'size','added_by',f->>'uploadedBy','added_at',f->>'uploadedAt')) order by n)
      from public.kv_store_91ed8379 c
      cross join lateral jsonb_array_elements(case jsonb_typeof(c.value) when 'array' then c.value else '[]'::jsonb end)
        with ordinality a(f,n)
      where c.key='task_attachments:'||p_task::text),'[]'::jsonb),
    'skill',(select jsonb_build_object('id',l.skill_id,'version',l.version)
      from public.task_skill_links l where l.task_id=p_task and l.task_created_at=w.task_created and l.unlinked_at is null)
  );
end;
$$;

revoke all on function public.add_task_file(text,jsonb),public.remove_task_file(text,text),
  public.add_agent_file(uuid,uuid,jsonb,boolean),public.open_agent_upload(uuid,uuid,text,text),
  public.use_agent_upload(text),public.agent_task_file(uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.add_task_file(text,jsonb),public.remove_task_file(text,text),
  public.add_agent_file(uuid,uuid,jsonb,boolean),public.open_agent_upload(uuid,uuid,text,text),
  public.use_agent_upload(text),public.agent_task_file(uuid,uuid,text)
  to service_role;
