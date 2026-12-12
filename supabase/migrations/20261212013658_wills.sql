-- ============================================================================
-- wills — one row per will the will builder drafts
-- ============================================================================
--
-- The will builder (Edge Function `wills`, docs/ROADMAP.md §9d) drafts a will
-- from a set of questionnaire answers. Drafting is several model requests and
-- takes minutes, so it runs after the request that asked for it has been
-- answered. This table is where the request leaves the answers, where the
-- background task leaves the result, and what the browser polls.
--
-- A row starts as `drafting` and ends as one of:
--   ready            the will, written out in full, for the client
--   held_for_review  the will, written out, for an adviser to read first
--   needs_adviser    no will: two drafts failed their readings (`findings`)
--   failed           no will: the model could not be reached or ran out of
--                    time (`failure` is the code the caller is shown)
--
-- `answers` holds what the client typed, identity numbers included, and
-- `will` holds the same details written into clauses. Nothing but the Edge
-- Function reads or writes this table: Row Level Security is on with no
-- policy, and `anon` and `authenticated` hold no grant. `service_role`
-- bypasses RLS. The function decides who may see a row (its owner, or an
-- admin), so a signed-in browser cannot read another person's will by asking
-- PostgREST for it.
--
-- Deleting a person's account deletes their wills with it. `created_by` is
-- who asked for the draft (the client, or an admin on their behalf) and is
-- kept as null when that account goes.
-- ============================================================================

create table if not exists public.wills (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  created_by      uuid references auth.users (id) on delete set null,
  status          text not null default 'drafting'
                    check (status in ('drafting', 'ready', 'held_for_review', 'needs_adviser', 'failed')),
  answers         jsonb not null check (jsonb_typeof(answers) = 'object'),
  assessment      jsonb not null check (jsonb_typeof(assessment) = 'object'),
  will            jsonb check (will is null or jsonb_typeof(will) = 'object'),
  findings        jsonb check (findings is null or jsonb_typeof(findings) = 'array'),
  failure         text check (failure is null or failure ~ '^[A-Z_]{1,64}$'),
  engine_version  text not null check (length(engine_version) between 1 and 32),
  model           text not null check (length(model) between 1 and 128),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  drafted_at      timestamptz,
  -- A row holds exactly what its status says it holds.
  constraint wills_will_matches_status
    check ((will is not null) = (status in ('ready', 'held_for_review'))),
  constraint wills_findings_match_status
    check ((findings is not null) = (status = 'needs_adviser')),
  constraint wills_failure_matches_status
    check ((failure is not null) = (status = 'failed')),
  constraint wills_drafted_at_matches_status
    check ((drafted_at is not null) = (status <> 'drafting'))
);

comment on table public.wills is
  'One row per will drafted by the will builder (Edge Function wills). Written and read only by that function with the service role; RLS on, no policy, no grant to anon or authenticated.';

-- A person's wills, newest first: the list the portal shows, and the lookup
-- for "is one already being drafted".
create index if not exists wills_user_id_created_at_idx
  on public.wills (user_id, created_at desc);

-- Deleting an account sets `created_by` to null on the wills it asked for;
-- this is the lookup for that.
create index if not exists wills_created_by_idx
  on public.wills (created_by)
  where created_by is not null;

alter table public.wills enable row level security;
revoke all on table public.wills from public, anon, authenticated;
