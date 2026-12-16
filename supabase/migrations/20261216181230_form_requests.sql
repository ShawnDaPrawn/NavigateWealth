-- ============================================================================
-- Form requests: a form sent to a client to fill in from a link
-- ============================================================================
--
-- One row per link. The id is the link's only credential, so the database
-- makes it from a CSPRNG (gen_random_uuid). The form's blocks are copied in
-- when the link is made, and the client's answers are kept against that copy:
-- the answers print against the form the client saw, whatever happens to the
-- form later. A link takes one submission and closes at expires_at.
--
-- Only the Edge Function reads or writes the table (service_role); RLS is on
-- with no policies and anon and authenticated hold no grant. No role may
-- delete a row. Once a row leaves 'sent' nothing in it can change, and while
-- it is 'sent' the form it was sent with cannot change either.
-- `src/supabase/functions/server/repositories/form-requests-repository.ts` is
-- the only code that touches it.

create table public.form_requests (
  id uuid primary key default gen_random_uuid(),
  resource_id text not null check (length(resource_id) between 1 and 200),
  form_name text not null check (length(form_name) between 1 and 300),
  blocks jsonb not null check (jsonb_typeof(blocks) = 'array'),
  client_id uuid,
  recipient_name text not null check (length(recipient_name) between 1 and 200),
  recipient_email text check (length(recipient_email) between 3 and 320),
  status text not null default 'sent' check (status in ('sent', 'submitted', 'cancelled')),
  answers jsonb check (jsonb_typeof(answers) = 'object'),
  created_by text not null check (length(created_by) between 1 and 200),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  submitted_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by text,
  constraint form_requests_answers_when_submitted
    check ((status = 'submitted') = (answers is not null and submitted_at is not null)),
  constraint form_requests_cancelled_when_cancelled
    check ((status = 'cancelled') = (cancelled_at is not null and cancelled_by is not null)),
  constraint form_requests_expires_after_created check (expires_at > created_at)
);

create index if not exists form_requests_resource_idx
  on public.form_requests (resource_id, created_at desc);
create index if not exists form_requests_client_idx
  on public.form_requests (client_id, created_at desc) where client_id is not null;

alter table public.form_requests enable row level security;
revoke all on public.form_requests from public, anon, authenticated, service_role;
grant select, insert, update on public.form_requests to service_role;

create function public.form_requests_keep_what_was_sent() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.status <> 'sent' then
    raise exception 'form request % is %, and cannot change', old.id, old.status;
  end if;
  if new.id is distinct from old.id
     or new.resource_id is distinct from old.resource_id
     or new.form_name is distinct from old.form_name
     or new.blocks is distinct from old.blocks
     or new.client_id is distinct from old.client_id
     or new.recipient_name is distinct from old.recipient_name
     or new.recipient_email is distinct from old.recipient_email
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or new.expires_at is distinct from old.expires_at then
    raise exception 'form request % keeps the form and recipient it was sent with', old.id;
  end if;
  return new;
end;
$$;
revoke all on function public.form_requests_keep_what_was_sent() from public, anon, authenticated;

create trigger form_requests_keep_what_was_sent before update on public.form_requests
  for each row execute function public.form_requests_keep_what_was_sent();
