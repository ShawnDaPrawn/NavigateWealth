-- ============================================================================
-- Client numbers — a short, readable number for every client: NAV-ZA-0001
-- ============================================================================
--
-- WHY THIS EXISTS
-- A client's only identifier was their Supabase Auth id, a UUID. The client
-- header showed it cut down to "8c41…8eee", which nobody can read out on a
-- call, type into a search or write on a form. Every client now also has a
-- client number:
--
--   NAV-ZA-0001
--   │   │  └── one firm-wide sequence, in the order clients joined; four
--   │   │      digits, growing past 9999 on its own
--   │   └── the client's country of residence when the number was issued,
--   │       ISO 3166-1 alpha-2 (South Africa = ZA, the default)
--   └── Navigate Wealth
--
-- The sequence is firm-wide, not per country, so the digits alone identify a
-- client: there is one 0042, never a NAV-ZA-0042 and a NAV-GB-0042.
--
-- A NUMBER NEVER CHANGES. It is issued once and kept, even if the client moves
-- country or the account is closed. A number is never reused.
--
-- WHERE IT LIVES
--   1. `client_numbers` is the record: one row per client.
--   2. A copy sits on the client's profile, `user_profile:{id}:personal_info`,
--      as `clientNumber`, so every screen that already reads the profile
--      (the client list, the client page, Ask Vasco) has it with no Edge
--      Function change. The function is at its deploy-size limit
--      (docs/STATUS.md, Standing constraints).
--   A trigger keeps the copy right: any write of a profile row issues the
--   number if the client has none, and puts the recorded number back on the
--   profile, so neither a client's own save nor a stale form can change or
--   remove it.
--
-- WHO GETS ONE
-- A profile whose id is a Supabase Auth user and not staff
-- (`personnel:profile:{id}` absent). Staff profiles, including the super
-- admin's staff test profile, and profile rows whose user was deleted get
-- none. If a staff member later becomes a client, the next write of their
-- profile issues the number.
--
-- The trigger never blocks the write it fires on: any error inside it is
-- caught and reported as a warning, and the profile is saved without a number.
--
-- CONVENTIONS (supabase/migrations/README.md)
--   - RLS on, no policies, explicit revoke from anon/authenticated;
--   - SECURITY DEFINER functions pin search_path and are revoked from PUBLIC
--     explicitly before any grant.
--
-- Safe to re-run: `if not exists`, `create or replace`, and the backfill only
-- issues numbers to clients without one.
-- ============================================================================

-- ── 1. The record ────────────────────────────────────────────────────────────

create sequence if not exists public.client_number_seq as integer start 1;

create table if not exists public.client_numbers (
  client_id      text primary key check (client_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  country_code   text not null check (country_code ~ '^[A-Z]{2}$'),
  seq            integer not null check (seq > 0),
  client_number  text generated always as
                   ('NAV-' || country_code || '-' || lpad(seq::text, 4, '0')) stored,
  issued_at      timestamptz not null default now(),
  constraint client_numbers_seq_key unique (seq),
  constraint client_numbers_client_number_key unique (client_number)
);

comment on table public.client_numbers is
  'One readable client number per client (NAV-ZA-0001), issued once and never changed or reused. Copied to user_profile:{id}:personal_info as clientNumber by the trigger kv_personal_info_client_number.';

alter sequence public.client_number_seq owned by public.client_numbers.seq;

alter table public.client_numbers enable row level security;
revoke all on table public.client_numbers from public, anon, authenticated;
revoke all on sequence public.client_number_seq from public, anon, authenticated;

-- ── 2. Country of residence → ISO code ───────────────────────────────────────

-- The profile stores countries as names ("South Africa"). Residence first,
-- then nationality; anything unrecognised is the firm's home, ZA.
create or replace function public.client_number_country(p_profile jsonb)
returns text
language plpgsql immutable set search_path = '' as $fn$
declare
  v_raw  text;
  v_code text;
begin
  foreach v_raw in array array[
    p_profile ->> 'residentialCountry',
    p_profile ->> 'nationality'
  ] loop
    v_raw := lower(btrim(coalesce(v_raw, '')));
    continue when v_raw = '';
    v_code := case
      when v_raw ~ '^[a-z]{2}$' then upper(v_raw)
      when v_raw in ('south africa', 'south african', 'rsa', 'republic of south africa') then 'ZA'
      when v_raw in ('namibia', 'namibian') then 'NA'
      when v_raw in ('botswana', 'motswana', 'batswana') then 'BW'
      when v_raw in ('zimbabwe', 'zimbabwean') then 'ZW'
      when v_raw in ('zambia', 'zambian') then 'ZM'
      when v_raw in ('mozambique', 'mozambican') then 'MZ'
      when v_raw in ('lesotho', 'mosotho', 'basotho') then 'LS'
      when v_raw in ('eswatini', 'swaziland', 'swazi') then 'SZ'
      when v_raw in ('malawi', 'malawian') then 'MW'
      when v_raw in ('kenya', 'kenyan') then 'KE'
      when v_raw in ('nigeria', 'nigerian') then 'NG'
      when v_raw in ('mauritius', 'mauritian') then 'MU'
      when v_raw in ('united kingdom', 'uk', 'great britain', 'britain', 'british', 'england', 'scotland', 'wales') then 'GB'
      when v_raw in ('ireland', 'irish') then 'IE'
      when v_raw in ('united states', 'united states of america', 'usa', 'american') then 'US'
      when v_raw in ('canada', 'canadian') then 'CA'
      when v_raw in ('australia', 'australian') then 'AU'
      when v_raw in ('new zealand', 'new zealander') then 'NZ'
      when v_raw in ('united arab emirates', 'uae', 'emirati') then 'AE'
      when v_raw in ('germany', 'german') then 'DE'
      when v_raw in ('netherlands', 'the netherlands', 'holland', 'dutch') then 'NL'
      when v_raw in ('portugal', 'portuguese') then 'PT'
      when v_raw in ('france', 'french') then 'FR'
      when v_raw in ('switzerland', 'swiss') then 'CH'
      else null
    end;
    if v_code is not null then
      return v_code;
    end if;
  end loop;
  return 'ZA';
end;
$fn$;

revoke all on function public.client_number_country(jsonb) from public, anon, authenticated;

-- ── 3. Issuing a number ──────────────────────────────────────────────────────

-- Returns the client's number, issuing one if they have none. Two writers
-- racing for the same client get the same number; the loser's sequence value
-- is left unused, which is a gap and nothing more.
create or replace function public.issue_client_number(p_client_id text, p_country_code text)
returns text
language plpgsql security definer set search_path = '' as $fn$
declare
  v_number text;
begin
  select n.client_number into v_number
    from public.client_numbers n
   where n.client_id = p_client_id;
  if v_number is not null then
    return v_number;
  end if;

  insert into public.client_numbers (client_id, country_code, seq)
  values (p_client_id, coalesce(p_country_code, 'ZA'), nextval('public.client_number_seq'))
  on conflict (client_id) do nothing;

  select n.client_number into v_number
    from public.client_numbers n
   where n.client_id = p_client_id;
  return v_number;
end;
$fn$;

comment on function public.issue_client_number(text, text) is
  'Return the client''s NAV number, issuing one if they have none. Never changes an issued number.';

revoke all on function public.issue_client_number(text, text) from public, anon, authenticated;
grant execute on function public.issue_client_number(text, text) to service_role;

-- Whether this profile id is a client who should have a number.
create or replace function public.client_number_eligible(p_client_id text)
returns boolean
language sql stable security definer set search_path = '' as $fn$
  select p_client_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     and exists (select 1 from auth.users u where u.id = p_client_id::uuid)
     and not exists (
       select 1 from public.kv_store_91ed8379 k where k.key = 'personnel:profile:' || p_client_id
     );
$fn$;

revoke all on function public.client_number_eligible(text) from public, anon, authenticated;

-- ── 4. The profile copy ──────────────────────────────────────────────────────

create or replace function public.kv_personal_info_client_number()
returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare
  v_client_id text := split_part(new.key, ':', 2);
  v_number    text;
begin
  if jsonb_typeof(new.value) is distinct from 'object' then
    return new;
  end if;

  select n.client_number into v_number
    from public.client_numbers n
   where n.client_id = v_client_id;

  if v_number is null then
    if not public.client_number_eligible(v_client_id) then
      return new;
    end if;
    v_number := public.issue_client_number(v_client_id, public.client_number_country(new.value));
  end if;

  if v_number is not null and new.value ->> 'clientNumber' is distinct from v_number then
    new.value := new.value || jsonb_build_object('clientNumber', v_number);
  end if;
  return new;
exception when others then
  raise warning 'kv_personal_info_client_number(%): %', new.key, sqlerrm;
  return new;
end;
$fn$;

revoke all on function public.kv_personal_info_client_number() from public, anon, authenticated;

drop trigger if exists kv_personal_info_client_number on public.kv_store_91ed8379;
create trigger kv_personal_info_client_number
  before insert or update of value on public.kv_store_91ed8379
  for each row
  when (new.key like 'user_profile:%:personal_info')
  execute function public.kv_personal_info_client_number();

-- ── 5. Existing clients ──────────────────────────────────────────────────────

-- Numbers in the order clients joined, so the earliest client is 0001. The
-- order comes from row_number(), not from nextval() in a sorted select, so it
-- does not depend on when the planner evaluates the sequence; the sequence is
-- then moved past the last number issued.
insert into public.client_numbers (client_id, country_code, seq)
select c.client_id,
       c.country_code,
       (select coalesce(max(n.seq), 0) from public.client_numbers n)
         + row_number() over (order by c.created_at, c.client_id)
  from (
    select split_part(k.key, ':', 2) as client_id,
           public.client_number_country(k.value) as country_code,
           u.created_at
      from public.kv_store_91ed8379 k
      join auth.users u on u.id::text = split_part(k.key, ':', 2)
     where k.key like 'user_profile:%:personal_info'
       and public.client_number_eligible(split_part(k.key, ':', 2))
       and not exists (
         select 1 from public.client_numbers n where n.client_id = split_part(k.key, ':', 2)
       )
  ) c;

select setval('public.client_number_seq', max(n.seq))
  from public.client_numbers n
having max(n.seq) is not null;

-- Copy each number onto its profile. The trigger does the copying.
update public.kv_store_91ed8379 k
   set value = k.value
 where k.key like 'user_profile:%:personal_info'
   and exists (
     select 1 from public.client_numbers n
      where n.client_id = split_part(k.key, ':', 2)
        and k.value ->> 'clientNumber' is distinct from n.client_number
   );
