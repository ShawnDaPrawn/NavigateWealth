-- ============================================================================
-- push_outbox — a push notification for every client email that warrants one
-- ============================================================================
--
-- WHY HERE, AND NOT IN THE MAIN EDGE FUNCTION
-- The main function is at its deploy size limit (docs/STATUS.md, "Standing
-- constraints"), and the places that tell a client something are spread
-- across it: e-sign, documents, requests, messages. All of them already pass
-- through one door, sendEmail(), which writes every attempt to
-- email_delivery_log under a catalogued kind (GUIDELINES §25.1). So that is
-- where push is decided: a trigger on that table turns a delivered email of
-- a mapped kind into a row here, for the person it was sent to, if they have
-- a device to send to. The notifications function sends it.
--
-- WHAT THE TRIGGER WILL NEVER DO
--   - fail or slow the email: any error is caught and raised as a warning;
--   - push for an email that failed, or for a kind not mapped below
--     (newsletters, campaigns, codes, staff alerts are never mapped);
--   - choose words: it names a push kind, and the words come from
--     PUSH_KINDS in src/shared/notifications/pushKinds.ts (§23.4).
--
-- WHO GETS IT
-- The email's client_id when the sender recorded one, else the sign-in user
-- whose address the email went to. Nobody else: a shared family mailbox does
-- not make one person's push another's.
--
-- DISPATCH
-- After commit, pg_net asks the notifications function to send
-- (POST /notifications/push/dispatch, with the Vault-backed cron token, the
-- same credential every scheduled job uses). The push-outbox-sweep job does
-- the same every two minutes, but only while something is waiting, so a
-- missed call or a retry is picked up.
--
-- Access: RLS on, no policies; service_role only, like push_devices.
-- See docs/architecture/push-notifications.md.
-- ============================================================================

create table public.push_outbox (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  link text,
  source text not null,
  source_id uuid,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'skipped', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz,
  result text,
  constraint push_outbox_source_id_key unique (source_id)
);

comment on table public.push_outbox is
  'One row per push notification to send, made from a delivered client email by private.enqueue_push_for_email. Sent by the notifications Edge Function.';

create index if not exists push_outbox_due_idx
  on public.push_outbox (next_attempt_at)
  where status in ('pending', 'sending');
create index if not exists push_outbox_user_created_idx
  on public.push_outbox (user_id, created_at desc);

alter table public.push_outbox enable row level security;
revoke all on table public.push_outbox from public, anon, authenticated;
grant select, insert, update on table public.push_outbox to service_role;

-- ----------------------------------------------------------------------------
-- Which email kinds become which push kinds. Null: no push.
-- Kept in step with PUSH_KINDS by push-outbox-mapping.test.ts.
-- ----------------------------------------------------------------------------
create or replace function private.push_kind_for_email(p_email_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_email_kind
    when 'esign_invitation' then 'esign_request'
    when 'esign_reminder' then 'esign_reminder'
    else null
  end;
$$;

-- ----------------------------------------------------------------------------
-- Ask the notifications function to send what is waiting. Fire and forget:
-- pg_net sends after commit and nothing waits for the answer.
-- ----------------------------------------------------------------------------
create or replace function private.request_push_dispatch()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/notifications/push/dispatch',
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
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- The trigger.
-- ----------------------------------------------------------------------------
create or replace function private.enqueue_push_for_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_user uuid;
begin
  if new.status <> 'sent' then
    return new;
  end if;
  v_kind := private.push_kind_for_email(new.kind);
  if v_kind is null then
    return new;
  end if;

  if new.client_id is not null then
    v_user := new.client_id;
  else
    select u.id into v_user
    from auth.users u
    where lower(u.email) = lower(trim(new.recipient))
    limit 1;
  end if;
  if v_user is null then
    return new;
  end if;

  -- Client kinds go to clients. A staff account (adviser, admin) that was
  -- sent a client email, as a signer for instance, gets the email only.
  if exists (
    select 1 from auth.users u
    where u.id = v_user
      and coalesce(u.raw_user_meta_data ->> 'role', 'client') <> 'client'
  ) then
    return new;
  end if;

  -- Only people who have turned notifications on somewhere.
  if not exists (
    select 1 from public.push_devices d
    where d.user_id = v_user and d.revoked_at is null
  ) then
    return new;
  end if;

  insert into public.push_outbox (user_id, kind, source, source_id)
  values (v_user, v_kind, 'email:' || new.kind, new.id)
  on conflict (source_id) do nothing;

  perform private.request_push_dispatch();
  return new;
exception
  when others then
    raise warning 'push enqueue for email % failed: %', new.id, sqlerrm;
    return new;
end;
$$;

revoke all on function private.push_kind_for_email(text) from public, anon, authenticated;
revoke all on function private.request_push_dispatch() from public, anon, authenticated;
revoke all on function private.enqueue_push_for_email() from public, anon, authenticated;

create trigger email_delivery_log_enqueue_push
  after insert on public.email_delivery_log
  for each row
  execute function private.enqueue_push_for_email();

-- ----------------------------------------------------------------------------
-- Claim what is due, for the notifications function. A row left in 'sending'
-- for five minutes (a function that died mid-send) is claimed again, up to
-- six claims; after that it stays 'sending' and shows in the admin history.
-- ----------------------------------------------------------------------------
create or replace function public.claim_push_outbox(p_limit integer default 50)
returns setof public.push_outbox
language sql
security definer
set search_path = ''
as $$
  update public.push_outbox o
  set status = 'sending', claimed_at = now(), attempts = o.attempts + 1
  where o.id in (
    select id from public.push_outbox
    where (status = 'pending' and next_attempt_at <= now())
       or (status = 'sending' and claimed_at < now() - interval '5 minutes'
           and attempts < 6)
    order by created_at
    limit greatest(1, least(p_limit, 200))
    for update skip locked
  )
  returning o.*;
$$;

revoke all on function public.claim_push_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_push_outbox(integer) to service_role;

-- ----------------------------------------------------------------------------
-- The sweep: every two minutes, and only while something is due.
-- ----------------------------------------------------------------------------
select cron.schedule(
  'push-outbox-sweep',
  '*/2 * * * *',
  $job$
    select private.request_push_dispatch()
    where exists (
      select 1 from public.push_outbox
      where (status = 'pending' and next_attempt_at <= now())
         or (status = 'sending' and claimed_at < now() - interval '5 minutes'
             and attempts < 6)
    );
  $job$
);
