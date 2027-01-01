-- ============================================================================
-- advice_records: every Record of Advice, as a row of its own
-- ============================================================================
--
-- WHY: a Record of Advice is a document a regulator or an ombud may ask for
-- years later (FAIS General Code of Conduct, s9 and s3(2)). The older wizard
-- kept drafts, compiled output and files under many keys of the key-value
-- store, where nothing stopped a finished record from being changed.
--
-- WHAT IT ADDS
--   public.advice_records          one row per version of a record. `content`
--                                  is the whole record; its shape is
--                                  src/shared/advice-records/record.ts.
--   public.advice_record_numbers   the running number in the reference
--                                  (RoA-0012). A new version keeps its number.
--   public.advice_records_frozen() a finished record cannot be changed or
--                                  deleted. A correction is a new version
--                                  (GUIDELINES §23.3).
--   public.advice_records_page()   the list: the newest version of each
--                                  record, newest first, 50 at a time.
--   public.advice_record_files     the quotes, schedules and statements a
--                                  record was made from, and what was read in
--                                  them. Those of a finished record stay.
--   public.advice_contracts        a super admin's own wording of an advice
--                                  contract, every version kept. The newest
--                                  one is used in place of the contract in
--                                  src/shared/advice-records/contracts/;
--                                  a newest one without content means: back
--                                  to that one.
--
-- ACCESS: only the `advice-records` Edge Function (service_role). Row level
-- security is on with no policy; anon and authenticated hold no grant.
-- Safe to re-run.
-- ============================================================================

create sequence if not exists public.advice_record_numbers;

create table if not exists public.advice_records (
  id uuid primary key default gen_random_uuid(),
  number bigint not null default nextval('public.advice_record_numbers') check (number > 0),
  version integer not null default 1 check (version > 0),
  previous_id uuid references public.advice_records (id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'final')),

  client_id text not null check (length(client_id) between 1 and 64),
  second_client_id text check (length(second_client_id) between 1 and 64),
  adviser_id text not null check (length(adviser_id) between 1 and 64),
  -- Copied out of `content` for the list and its search.
  client_names text[] not null default '{}',
  adviser_name text not null default '',
  topics text[] not null default '{}',

  content jsonb not null check (jsonb_typeof(content) = 'object'),
  -- Goes up with every save. A save names the revision it was made on.
  revision integer not null default 0 check (revision >= 0),

  -- The issued PDF, which is stored and never made again.
  pdf_path text,
  pdf_sha256 text,
  pdf_bytes integer check (pdf_bytes > 0),
  -- Where each person signs on it: page and position.
  signature_places jsonb not null default '[]' check (jsonb_typeof(signature_places) = 'array'),
  -- When it was put with the clients' documents, and its e-signature envelope.
  filed_at timestamptz,
  envelope_id text,

  created_at timestamptz not null default now(),
  created_by text not null,
  updated_at timestamptz not null default now(),
  updated_by text not null,
  finalised_at timestamptz,
  finalised_by text,

  constraint advice_records_number_version unique (number, version),
  constraint advice_records_two_clients check (second_client_id is distinct from client_id),
  constraint advice_records_final_is_complete check (
    status = 'draft'
    or (finalised_at is not null and finalised_by is not null
        and pdf_path is not null and pdf_sha256 is not null and pdf_bytes is not null)
  )
);

comment on table public.advice_records is
  'Records of Advice, one row per version. A final row is frozen (advice_records_frozen). Written only by the advice-records Edge Function.';

-- One draft at a time per record, so two colleagues do not correct it apart.
create unique index if not exists advice_records_one_draft
  on public.advice_records (number) where status = 'draft';
create index if not exists advice_records_updated on public.advice_records (updated_at desc);
create index if not exists advice_records_client on public.advice_records (client_id);
create index if not exists advice_records_second_client
  on public.advice_records (second_client_id) where second_client_id is not null;
create index if not exists advice_records_adviser on public.advice_records (adviser_id);
create index if not exists advice_records_previous
  on public.advice_records (previous_id) where previous_id is not null;

alter sequence public.advice_record_numbers owned by public.advice_records.number;

-- ── A finished record stays as it is ────────────────────────────────────────

create or replace function public.advice_records_frozen()
returns trigger
language plpgsql set search_path = ''
as $fn$
begin
  if old.status <> 'final' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'A finished Record of Advice cannot be deleted' using errcode = '23001';
  end if;
  -- Only what happens to the document afterwards may still be written.
  if (to_jsonb(new) - 'envelope_id' - 'filed_at') is distinct from
     (to_jsonb(old) - 'envelope_id' - 'filed_at') then
    raise exception 'A finished Record of Advice cannot be changed' using errcode = '23001';
  end if;
  return new;
end;
$fn$;

revoke all on function public.advice_records_frozen() from public, anon, authenticated;

drop trigger if exists advice_records_frozen on public.advice_records;
create trigger advice_records_frozen
  before update or delete on public.advice_records
  for each row execute function public.advice_records_frozen();

-- ── The list ────────────────────────────────────────────────────────────────

create or replace function public.advice_records_page(
  p_query text default '',
  p_user text default null,
  p_client text default null,
  p_offset integer default 0,
  p_limit integer default 50
)
returns table (
  id uuid, number bigint, version integer, status text, client_id text,
  second_client_id text, client_names text[], adviser_name text, topics text[],
  updated_at timestamptz, finalised_at timestamptz
)
language sql stable set search_path = ''
as $fn$
  select r.id, r.number, r.version, r.status, r.client_id, r.second_client_id,
         r.client_names, r.adviser_name, r.topics, r.updated_at, r.finalised_at
  from public.advice_records r
  where not exists (
      select 1 from public.advice_records newer
      where newer.number = r.number and newer.version > r.version
    )
    -- p_user: only the records this colleague made or advises on.
    and (p_user is null or r.adviser_id = p_user or r.created_by = p_user)
    and (p_client is null or p_client in (r.client_id, r.second_client_id))
    and (
      btrim(coalesce(p_query, '')) = ''
      or strpos(
        lower(
          'roa-' || lpad(r.number::text, 4, '0') || ' ' || r.adviser_name || ' '
          || array_to_string(r.client_names, ' ') || ' ' || array_to_string(r.topics, ' ')
        ),
        lower(btrim(p_query))
      ) > 0
    )
  order by r.updated_at desc, r.id
  offset greatest(p_offset, 0)
  limit least(greatest(p_limit, 1), 100);
$fn$;

revoke all on function public.advice_records_page(text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.advice_records_page(text, text, text, integer, integer)
  to service_role;

-- ── The files a record was made from ────────────────────────────────────────

create table if not exists public.advice_record_files (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.advice_records (id) on delete cascade,
  name text not null check (length(name) between 1 and 300),
  media_type text not null check (length(media_type) between 1 and 150),
  bytes integer not null check (bytes > 0),
  path text not null unique,
  -- What was read in the file; null until it has been read.
  facts jsonb,
  created_at timestamptz not null default now(),
  created_by text not null
);

comment on table public.advice_record_files is
  'Source documents of a Record of Advice. Written only by the advice-records Edge Function.';

create index if not exists advice_record_files_record
  on public.advice_record_files (record_id, created_at);

create or replace function public.advice_record_files_frozen()
returns trigger
language plpgsql set search_path = ''
as $fn$
begin
  if exists (
    select 1 from public.advice_records r where r.id = old.record_id and r.status = 'final'
  ) then
    raise exception 'The files of a finished Record of Advice cannot be changed or deleted'
      using errcode = '23001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$fn$;

revoke all on function public.advice_record_files_frozen() from public, anon, authenticated;

drop trigger if exists advice_record_files_frozen on public.advice_record_files;
create trigger advice_record_files_frozen
  before update or delete on public.advice_record_files
  for each row execute function public.advice_record_files_frozen();

-- ── A super admin's own wording of a contract ───────────────────────────────

create table if not exists public.advice_contracts (
  id text not null check (id ~ '^[a-z0-9-]{1,64}$'),
  version integer not null check (version > 0),
  content jsonb check (jsonb_typeof(content) = 'object'),
  saved_at timestamptz not null default now(),
  saved_by text not null,
  primary key (id, version)
);

comment on table public.advice_contracts is
  'Edited advice contracts, every version kept. Written only by the advice-records Edge Function.';

-- ── Access ──────────────────────────────────────────────────────────────────

alter table public.advice_records enable row level security;
revoke all on public.advice_records from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.advice_records to service_role;
revoke all on sequence public.advice_record_numbers from public, anon, authenticated;
grant usage, select on sequence public.advice_record_numbers to service_role;

alter table public.advice_record_files enable row level security;
revoke all on public.advice_record_files from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.advice_record_files to service_role;

-- A version is added, never changed.
alter table public.advice_contracts enable row level security;
revoke all on public.advice_contracts from public, anon, authenticated, service_role;
grant select, insert on public.advice_contracts to service_role;
