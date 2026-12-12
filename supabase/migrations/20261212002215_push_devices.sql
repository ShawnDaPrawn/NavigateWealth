-- ============================================================================
-- push_devices and push_delivery_log — push notifications (ROADMAP §9b item 4)
-- ============================================================================
--
-- WHY: the installed PWA, and later the store app, can receive push
-- notifications through Firebase Cloud Messaging. Every device a person turns
-- notifications on for gets one Firebase token, whatever the platform, so one
-- table holds them all and one sender (the `notifications` Edge Function)
-- sends to them. See docs/architecture/push-notifications.md.
--
-- push_devices: one row per token. A token is unique: when a shared computer
-- registers the same token for a second person, the row moves to them. A row
-- is never deleted by the app; it is revoked, with a reason, so a support
-- question ("why did I stop getting notifications?") has an answer.
--
-- push_delivery_log: one row for every attempt, the way email_delivery_log
-- does for email (GUIDELINES §25.1). It holds the kind, never the text: push
-- text is fixed per kind and carries no personal information (§23.4).
--
-- Access: RLS on, no policies; service_role only. The Edge Function reads and
-- writes on the signed-in user's behalf, scoped to their own rows in code.
-- ============================================================================

create table public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null check (platform in ('web', 'android', 'ios')),
  token text not null check (char_length(token) between 20 and 4096),
  label text check (label is null or char_length(label) <= 80),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count integer not null default 0,
  revoked_at timestamptz,
  revoked_reason text check (
    revoked_reason is null
    or revoked_reason in ('signed_out', 'turned_off', 'unregistered', 'invalid', 'replaced', 'stale', 'admin')
  ),
  constraint push_devices_token_key unique (token)
);

comment on table public.push_devices is
  'One row per push token (Firebase Cloud Messaging), for the PWA and the store app. Written by the notifications Edge Function.';
comment on column public.push_devices.label is
  'Browser and system, e.g. "Chrome on Android". Never a name or a phone number.';
comment on column public.push_devices.revoked_reason is
  'Why the token stopped being sent to. A revoked row is kept, not deleted.';

create index if not exists push_devices_user_active_idx
  on public.push_devices (user_id)
  where revoked_at is null;
create index if not exists push_devices_last_seen_active_idx
  on public.push_devices (last_seen_at)
  where revoked_at is null;

alter table public.push_devices enable row level security;
revoke all on table public.push_devices from public, anon, authenticated;
grant select, insert, update on table public.push_devices to service_role;

create table public.push_delivery_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null,
  device_id uuid references public.push_devices (id) on delete set null,
  platform text,
  kind text not null,
  status text not null check (status in ('accepted', 'rejected', 'failed', 'not_configured', 'no_devices')),
  error text,
  provider_message_id text,
  request_id text
);

comment on table public.push_delivery_log is
  'Every push send attempt, written by the notifications Edge Function. Holds the kind, never the text.';

create index if not exists push_delivery_log_user_created_idx
  on public.push_delivery_log (user_id, created_at desc);
create index if not exists push_delivery_log_created_idx
  on public.push_delivery_log (created_at desc);
create index if not exists push_delivery_log_kind_created_idx
  on public.push_delivery_log (kind, created_at desc);
create index if not exists push_delivery_log_device_idx
  on public.push_delivery_log (device_id)
  where device_id is not null;

alter table public.push_delivery_log enable row level security;
revoke all on table public.push_delivery_log from public, anon, authenticated;
grant select, insert on table public.push_delivery_log to service_role;
