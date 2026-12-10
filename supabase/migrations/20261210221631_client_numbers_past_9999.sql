-- ============================================================================
-- Client numbers — keep every digit past 9999
-- ============================================================================
--
-- `20261210180053_client_numbers.sql` built the number with
-- `lpad(seq::text, 4, '0')` and said it would grow past 9999 on its own. It
-- would not: `lpad` truncates a longer string to the length asked for, so
-- client 10000 would have read NAV-ZA-1000, collided with the client already
-- holding that number, and the trigger would have saved their profile with no
-- number at all (found in review of PR #641).
--
-- The sequence is padded to four digits and left whole beyond that:
-- 0001 … 9999, 10000, 10001 …
--
-- Every number issued so far is below 10000, so none changes. The column is
-- generated; PostgreSQL 17 rewrites it in place, and its unique constraint
-- stays.
-- ============================================================================

alter table public.client_numbers
  alter column client_number set expression as (
    'NAV-' || country_code || '-'
      || case when seq < 10000 then lpad(seq::text, 4, '0') else seq::text end
  );
