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
spreadsheet uses a different population. It includes each exact
`user_profile:{id}:personal_info` key, even if the account type is missing or
is a business. The ID comes from the key and can contain colons. Neither
`userXprofile:` nor `:personalXinfo` is a valid substitute.

## Spreadsheet reads

The [export reader](../../../../supabase/functions/server/repositories/reporting-export-pages.ts)
selects the fields specified in the repository. It fetches up to 1,000 records
per database request in ascending key order. It compares each remaining
count with the previous count less the rows just read. A short page can
have a successor. A repeated key, missing count, inconsistent count or failed
page must fail the export before a file is produced. Retry from the beginning.

The personal spreadsheet still returns all flattened rows in one HTTP
response. Memory for that response and the workbook grows with the result.
Separate queries cannot guarantee one snapshot during concurrent edits.
The [personal export tests](../../../../supabase/functions/server/__tests__/reporting-personal-export.contract.test.ts)
check the saved column order, empty and multi-page responses, smaller page
caps, access denial and late failures.

## Audit exports

The [audit repository](../../../../supabase/functions/server/repositories/reporting-audits-repository.ts)
pages `security:` records independently of profile pages. It reads the
two status flags, then joins profiles on the complete ID from the key.
A read error is different from a missing entry. Abort the export on an
error and retry from the first page. Never infer an active account from
a query failure.

The [compliance report](../../../../supabase/functions/server/__tests__/reporting-compliance-export.contract.test.ts)
includes every personal-info profile once. Security-only records do not
create rows. Closed takes precedence over suspended. A genuinely missing
security record leaves the profile's status in control. Only the four
individual consent values are selected from application metadata. A check
passes only for a boolean true. Keep the four checks and their order
aligned with the saved spreadsheet headings.

The [lifecycle report](../../../../supabase/functions/server/__tests__/reporting-lifecycle-export.contract.test.ts)
includes the union of profile and security IDs. It does not fetch consent
fields. Each profile consumes its matching security flags. After the final
profile page, any unmatched flags identify security-only accounts. In the
other direction, report a missing security entry only after the security
scan succeeds. Both reads must succeed before returning any rows. Keep the
existing severity order and the distinction between a missing record and
a present record with no flags set.

## Application counts

The [application repository](../../../../supabase/functions/server/repositories/reporting-applications-repository.ts)
counts every key in the literal `application:` interval. This includes any step
records. Onboarding applies its own root and client eligibility checks. Do not
compare the two totals without accounting for those differences.

- The dashboard includes undated records in the total. Only the exact statuses
  `pending` and `approved` contribute to those counters.
- Prefer `created_at` over `createdAt` here. The rolling window starts 30 days
  ago, inclusive. The preceding window starts 60 days ago and ends just before
  that cutoff. Future dates still qualify for the recent count.
- The pipeline summary uses inclusive start and end instants. A date-only end
  means midnight UTC.
- The [spreadsheet](../../../../supabase/functions/server/__tests__/reporting-pipeline-export.contract.test.ts)
  pages the same key interval as the summary. Its ID is everything after
  `application:`, including step suffixes. Resolve the first nonempty
  `created_at`, `createdAt` or `submittedAt` before filtering. Start is
  inclusive. A date-only end includes 23:59:59 in the server time zone
  (UTC on the Edge runtime). Missing submission dates stay in the file with
  a blank date and zero days. A page with no matching dates does not end
  the scan. Any read failure stops the whole export. Retry from the start.
  Without a filter, keep undated records. Group blank statuses under unknown.
- The [shared counts](../../../../supabase/functions/server/repositories/reporting-counts.ts)
  use exact totals, at most 1,000 nonstandard dates and 32 non-default labels
  up to 128 characters each. An incomplete result fails the report.

## Communication history

Dashboard activity counts each `communication_history:` record once, regardless
of recipient count, channel or delivery status. Individual recipient logs and
campaign records live in different key intervals. The
[history counter](../../../../supabase/functions/server/repositories/reporting-communications-repository.ts)
requests only the exact count. It never loads subjects, content or recipients.
An unavailable count fails the report. A successful empty count returns zero.
[Sending and deleting messages](../../../../supabase/functions/server/communication-messaging.ts)
and browsing message history remain separate operations.

## Verification

Run `npm test -- reporting-`.
Compare empty, one-row, 1,000-row and larger fixtures with known totals.
Check the last key on one page and the first on the next. Include a separate
facet, a neighbouring prefix, missing dates, an offset timestamp and both
date spellings on one record. Verify that a client is denied before a
profile query runs and a database failure returns an error. Retry as an admin
and compare the dashboard and demographics denominators.
