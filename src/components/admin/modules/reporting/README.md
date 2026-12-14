# Reporting

The [reporting routes](../../../../supabase/functions/server/reporting-routes.ts)
check admin access before a service can read the book. The [dashboard service](../../../../supabase/functions/server/reporting-service-dashboard.ts)
also supplies the team practice overview in Ask Vasco. Keep that entry point
behind its existing role checks. Never put profile fields in logs.

## Profile counts

The [profile reporting repository](../../../../supabase/functions/server/repositories/reporting-profiles-repository.ts)
uses the same key interval as the existing store. The underscore in
`user_profile:` is literal. A single person may have several profile records.

- `GET /reporting/dashboard` counts every record in that interval. Recent
  includes the instant 30 days ago. The first nonempty value of `createdAt`
  and `created_at` determines the date. A missing date contributes only to
  the denominator. This measures dated records, so it cannot establish how
  many unique clients joined.
- `GET /reporting/clients` uses the same denominator. A missing or empty
  account type goes into personal. Keep first appearance in key order.
- `GET /reporting/clients/personal-list` uses the separate personal-info
  spreadsheet export. Saved reports depend on the exact column headings in
  [report sources](reportSources.ts). The legacy personal list, retention and
  calendar growth methods have no HTTP routes.

The database returns exact counts. A page length cannot establish a total.
The dashboard requests only the two date fields for timestamps outside the
fixed-width UTC format. Never compare offsets as text. A missing count, a
failed query or a partial set of legacy dates must fail the report. The
caller can retry. Never substitute zero or expose database error details.

The request limits are 1,000 nonstandard dates, 32 non-personal types with
up to 128 characters per label, and 64 occupied periods per date field in
legacy growth reports. Exceeding a limit raises an error. If the book reaches
one of these limits, review a database summary before raising it.

The legacy personal list has a key cursor. Continue strictly after the last
returned key. Its array-only adapter rejects an incomplete result. The
spreadsheet export is independent and still needs its own pagination review.

## Verification

Run `npm test -- reporting-profiles.contract reporting-dashboard-tasks`.
Compare empty, one-row, 1,000-row and larger fixtures with known totals.
Check the last key on one page and the first on the next. Include a separate
facet, a neighbouring prefix, missing dates, an offset timestamp and both
date spellings on one record. Verify that a client is denied before a
profile query runs and a database failure returns an error. Retry as an admin
and compare the dashboard and demographics denominators.
