-- ============================================================================
-- Market artwork: pictures about the fortnight's market events, drawn by itself
-- ============================================================================
--
-- WHAT IT DOES
-- Every two weeks the server looks up what moved South African markets and
-- household finances, writes a headline and captions for a few of those events,
-- and has a picture drawn for each channel. Everything waits as a draft under
-- Social & Marketing → AI generator → Market artwork until a person approves it.
-- Approving puts the finished picture on the channel's Assets shelf
-- (`social_channel_assets`), which is where the publishing routine picks from, so
-- nothing made here can be published before somebody has looked at it.
--
-- THE JOB
-- `social-market-artwork` runs hourly at :25 and posts to
-- /social-artwork/jobs/fortnightly. An hour with nothing to do costs one call and
-- two small queries. It is hourly because a run is more work than one request
-- has time for: a call looks up the events and draws what it can, and the next
-- one draws what is left. Whether a fortnight has passed is decided in
-- `social_artwork_start_run`, not by the schedule, so a missed hour or a failed
-- run is made up for by the next one.
--
-- SWITCHING IT OFF
-- The switch on the screen, or:
--   update public.social_automation_settings set market_artwork_enabled = false
--     where id = 'default';
--
-- AFTER APPLYING, CHECK IT RAN (docs/runbooks/scheduled-jobs.md)
--   select status, period_from, period_to, error from public.social_artwork_runs
--     order by started_at desc limit 5;
-- ============================================================================

alter table public.social_automation_settings
  add column if not exists market_artwork_enabled boolean not null default true;

comment on column public.social_automation_settings.market_artwork_enabled is
  'Whether market artwork is made by itself every two weeks. A person can start a run either way.';

create table if not exists public.social_artwork_runs (
  id            uuid primary key default gen_random_uuid(),
  trigger       text not null check (trigger in ('scheduled', 'manual')),
  status        text not null default 'researching'
                check (status in ('researching', 'ready', 'failed')),
  period_from   date not null,
  period_to     date not null,
  summary       text,
  error         text,
  model         text,
  requested_by  text,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz
);

comment on table public.social_artwork_runs is
  'One look at the market''s fortnight. Ready means its events were found and written; each picture''s own state is on social_artworks.';

create index if not exists idx_social_artwork_runs_started
  on public.social_artwork_runs (started_at desc);

create table if not exists public.social_artworks (
  id              uuid primary key default gen_random_uuid(),
  run_id          uuid not null references public.social_artwork_runs (id) on delete cascade,
  event_no        smallint not null,
  event_title     text not null,
  event_summary   text not null,
  sources         jsonb not null default '[]'::jsonb,
  channel         text not null check (channel in ('linkedin', 'instagram', 'x')),
  headline        text not null,
  support         text not null default '',
  caption         text not null,
  alt_text        text not null default '',
  image_brief     text not null,
  image_status    text not null default 'pending'
                  check (image_status in ('pending', 'drawing', 'ready', 'failed')),
  image_attempts  smallint not null default 0,
  image_claimed_at timestamptz,
  image_error     text,
  storage_path    text,
  status          text not null default 'draft'
                  check (status in ('draft', 'approved', 'discarded')),
  asset_id        uuid references public.social_channel_assets (id) on delete set null,
  reviewed_by     text,
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  constraint social_artworks_one_per_channel unique (run_id, event_no, channel)
);

comment on table public.social_artworks is
  'A picture with its words for one channel, about one event. A draft until a person approves or discards it.';

create index if not exists idx_social_artworks_asset
  on public.social_artworks (asset_id) where asset_id is not null;
create index if not exists idx_social_artworks_to_draw
  on public.social_artworks (created_at)
  where status = 'draft' and image_status <> 'ready';

alter table public.social_artwork_runs enable row level security;
alter table public.social_artworks     enable row level security;
revoke all on table public.social_artwork_runs from anon, authenticated;
revoke all on table public.social_artworks     from anon, authenticated;
grant select, insert, update, delete on table public.social_artwork_runs to service_role;
grant select, insert, update, delete on table public.social_artworks     to service_role;

-- ── Starting a run ──────────────────────────────────────────────────────────
-- Answers the new run's id, or null when there is nothing to start: one is
-- already under way, or (for the schedule) it is switched off or not yet due.
-- One decision at a time, so two calls cannot both start one.
create or replace function public.social_artwork_start_run(
  p_trigger text,
  p_requested_by text default null,
  p_every_days int default 14
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_last_to date;
  v_today   date := (now() at time zone 'Africa/Johannesburg')::date;
  v_id      uuid;
begin
  perform pg_advisory_xact_lock(hashtext('social_artwork_start_run'));

  update public.social_artwork_runs
     set status = 'failed', finished_at = now(),
         error = 'The run stopped before it was finished.'
   where status = 'researching' and started_at < now() - interval '15 minutes';

  if exists (select 1 from public.social_artwork_runs where status = 'researching') then
    return null;
  end if;

  if p_trigger = 'scheduled' then
    if not coalesce((select market_artwork_enabled from public.social_automation_settings
                      where id = 'default'), false) then
      return null;
    end if;
    -- Three hours of grace, so that the hour of the day does not creep later.
    if exists (select 1 from public.social_artwork_runs
                where status = 'ready'
                  and started_at > now() - make_interval(days => p_every_days, hours => -3)) then
      return null;
    end if;
    if exists (select 1 from public.social_artwork_runs
                where status = 'failed' and started_at > now() - interval '6 hours') then
      return null;
    end if;
  end if;

  select max(period_to) into v_last_to from public.social_artwork_runs where status = 'ready';

  insert into public.social_artwork_runs (trigger, requested_by, period_from, period_to)
  values (
    p_trigger,
    p_requested_by,
    -- Never less than a week, so that a second run on one day has news to find.
    greatest(v_today - p_every_days, least(coalesce(v_last_to, v_today - p_every_days), v_today - 7)),
    v_today
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- ── Taking pictures to draw ─────────────────────────────────────────────────
-- Each is handed to one caller. One whose caller died is free again after ten
-- minutes, and one that failed is tried three times in all.
create or replace function public.social_artwork_claim(p_limit int)
returns setof public.social_artworks
language sql
security invoker
set search_path = ''
as $$
  update public.social_artworks a
     set image_status = 'drawing',
         image_attempts = a.image_attempts + 1,
         image_claimed_at = now()
   where a.id in (
     select w.id from public.social_artworks w
      where w.status = 'draft'
        and w.image_attempts < 3
        and (w.image_status in ('pending', 'failed')
             or (w.image_status = 'drawing' and w.image_claimed_at < now() - interval '10 minutes'))
      order by w.image_attempts, w.created_at, w.event_no, w.channel
      limit greatest(1, least(p_limit, 6))
      for update skip locked
   )
  returning a.*;
$$;

revoke execute on function public.social_artwork_start_run(text, text, int) from public, anon, authenticated;
revoke execute on function public.social_artwork_claim(int)                 from public, anon, authenticated;
grant execute on function public.social_artwork_start_run(text, text, int) to service_role;
grant execute on function public.social_artwork_claim(int)                 to service_role;

-- ── The schedule ────────────────────────────────────────────────────────────
-- No key or token appears in this file: each call reads the shared cron token
-- from Vault. Safe to re-run: the job is unscheduled first if it exists.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'social-market-artwork') then
    perform cron.unschedule('social-market-artwork');
  end if;
end
$$;

select
  cron.schedule(
    'social-market-artwork',
    '25 * * * *',
    $job$
    select net.http_post(
      url := 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379/social-artwork/jobs/fortnightly',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-nw-cron-auth', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'navigatewealth_cron_auth_token'
          order by created_at desc
          limit 1
        )
      ),
      body := '{"dryRun": false}'::jsonb,
      timeout_milliseconds := 150000
    );
    $job$
  );
