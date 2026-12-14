-- A save appends one revision. The primary key rejects two edits made from the same version.
create table if not exists public.operating_manual_revisions (
  id uuid not null,
  version integer not null check (version > 0),
  state text not null check (state in ('draft', 'published', 'suspended')),
  skill jsonb not null check (jsonb_typeof(skill) = 'object' and coalesce(length(btrim(skill->>'title')), 0) > 0),
  author_id uuid not null,
  created_at timestamptz not null default now(),
  constraint operating_manual_revisions_pk primary key (id, version)
);
alter table public.operating_manual_revisions enable row level security;
revoke all on public.operating_manual_revisions from public, anon, authenticated, service_role;
grant select, insert on public.operating_manual_revisions to service_role;

-- Resolve the latest release BEFORE filtering on terms or permissions. A saved draft
-- preserves the prior publication. A suspension, rename or audience change never
-- exposes an older matching revision. Only the trusted function chooses the audience.
create or replace function public.operating_manual_search(
  p_audience text, p_query text default '', p_id uuid default null,
  p_offset integer default 0, p_agent uuid default null,
  p_services text[] default '{}', p_service text default null
) returns setof jsonb language sql stable security invoker set search_path = '' as $$
  with heads as (
    select id, max(version) as head,
           max(version) filter (where state <> 'draft') as released
    from public.operating_manual_revisions
    where p_id is null or id = p_id
    group by id
  )
  select (case when p_audience = 'editor' then r.skill
               else (r.skill - 'agentIds' - 'serviceId' - 'vasco') end)
         || jsonb_build_object('id',r.id,'version',r.version,'state',r.state,
            'updatedAt',r.created_at,'publishedVersion',
            case when pub.state = 'published' then h.released end)
  from heads h
  join public.operating_manual_revisions r
    on r.id = h.id and r.version = case when p_audience = 'editor' then h.head else h.released end
  left join public.operating_manual_revisions pub on pub.id = h.id and pub.version = h.released
  where (p_audience = 'editor' or (r.state = 'published' and (
    p_audience = 'staff'
    or (p_audience = 'vasco' and r.skill->'vasco' = 'true'::jsonb)
    or (p_audience = 'agent' and p_agent is not null and r.skill->'agentIds' ? p_agent::text
      and (p_services is null or r.skill->>'serviceId' is null or r.skill->>'serviceId' = any(p_services))
      and (p_service is null or r.skill->>'serviceId' = p_service))
  )))
  and not exists (
    select 1 from regexp_split_to_table(lower(btrim(p_query)), '[[:space:]]+') term
    where strpos(lower(concat_ws(' ',r.skill->>'title',r.skill->>'category',
      r.skill->>'whenToUse',r.skill->>'steps')), term) = 0
  )
  order by lower(r.skill->>'title') = lower(btrim(p_query)) desc, lower(r.skill->>'title'), r.id
  limit case when p_audience in ('editor','staff') then 21 else 4 end
  offset greatest(0, p_offset);
$$;
revoke all on function public.operating_manual_search(text,text,uuid,integer,uuid,text[],text)
  from public, anon, authenticated;
grant execute on function public.operating_manual_search(text,text,uuid,integer,uuid,text[],text)
  to service_role;
