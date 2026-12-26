-- ============================================================================
-- funds — ISIN, share class, currency and since-inception return
-- ============================================================================
--
-- WHY: the public "Our Funds" page lists every fund the practice offers, once
-- each, with its return since inception. Most funds are reached through a
-- provider's platform and the platforms overlap, so a fund is recognised by
-- its ISIN rather than by how a platform spells its name.
--
-- An ISIN names a share class, not a fund. A row stays one fund; isin and
-- share_class say which class its figures are for.
--
-- currency is what the fund is priced in, and so what its returns are in. A
-- fund not in rand is the practice's "offshore". The older `offshore` column
-- is a different thing: the share of the fund's holdings outside South Africa.
--
-- return_since_inception is a year on average from inception_date to
-- fact_sheet_date, in percent after fees, with the same limits as the others.
--
-- Access is unchanged: RLS on, no policies, service_role only.
-- Safe to re-run: IF NOT EXISTS throughout.
-- ============================================================================

alter table public.funds
  add column if not exists isin text
    check (isin is null or isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  add column if not exists share_class text
    check (share_class is null or char_length(share_class) between 1 and 20),
  add column if not exists currency text not null default 'ZAR'
    check (currency ~ '^[A-Z]{3}$'),
  add column if not exists inception_date date,
  add column if not exists return_since_inception numeric(7, 3)
    check (return_since_inception is null or return_since_inception between -100 and 200);

comment on column public.funds.isin is
  'The ISIN of the share class these figures are for. Unique among funds not archived.';
comment on column public.funds.share_class is
  'That share class as the manager writes it: A, B1, R.';
comment on column public.funds.currency is
  'The currency the fund is priced in, and so what its returns are in. Not ZAR means offshore.';
comment on column public.funds.inception_date is
  'When the share class started: where return_since_inception is measured from.';
comment on column public.funds.return_since_inception is
  'Return a year from inception_date to fact_sheet_date, in percent after fees.';

create unique index if not exists funds_isin_active_idx
  on public.funds (isin)
  where archived_at is null and isin is not null;
