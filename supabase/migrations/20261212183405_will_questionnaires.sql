-- ============================================================================
-- will_questionnaires — a person's unfinished answers to the will builder
-- ============================================================================
--
-- The questionnaire is long, and a person fills it in over more than one
-- sitting and on more than one device. This keeps what they have answered so
-- far: one row per person, replaced each time the questionnaire saves, and
-- removed when they start again (ROADMAP §9d slice 12).
--
-- The answers name a family and carry identity numbers, so they live in a
-- table that goes when the account goes, and not in the browser or the
-- key-value table.
--
-- They are not what a will is drafted from. A drafted will keeps its own copy
-- of the finished answers in `wills.answers`; these may be half finished and
-- nothing judges them.
--
-- Row Level Security is on with no policy and no grant to `anon` or
-- `authenticated`: only the `wills` Edge Function, holding the service role,
-- reads or writes the table, and it only touches the caller's own row.
--
-- The second statement is for `wills`: one draft runs at a time for each
-- person. The function looks before it writes, and this index is what stops
-- the two requests that arrive together.
-- ============================================================================

create table if not exists public.will_questionnaires (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  answers     jsonb not null check (jsonb_typeof(answers) = 'object'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.will_questionnaires is
  'One row per person: their unfinished answers to the will builder''s questionnaire (Edge Function wills). Written and read only by that function with the service role; RLS on, no policy, no grant to anon or authenticated.';

alter table public.will_questionnaires enable row level security;
revoke all on table public.will_questionnaires from public, anon, authenticated;

create unique index if not exists wills_one_drafting_per_user_idx
  on public.wills (user_id)
  where status = 'drafting';
