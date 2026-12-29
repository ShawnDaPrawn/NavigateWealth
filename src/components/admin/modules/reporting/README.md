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

A spreadsheet reads what it says of a person where the app writes it:

- A name, an email address and the day of the sign-up stand in blocks of their
  own (`personalInformation`, `metadata`) until somebody edits the profile.
  [`resolveClientFullName`](../../../../supabase/functions/server/client-display-name.ts)
  knows every place of a name.
- What somebody asked for and agreed to stands on the application they sent in.
  An approval copies it to the profile. Ticks on an application that nobody has
  sent in yet count for nothing.
- Whether somebody has agreed is answered by
  [`clientConsents`](../../../../shared/compliance/clientConsents.ts) alone. It
  knows the four places, and lets the client's own later answer stand before
  the others, a refusal as much as an agreement.
- A stored code is written in the
  [words of the screens](../../../../shared/client-application/words.ts).

The [tests with real records](../../../../supabase/functions/server/__tests__/reporting-real-records.contract.test.ts)
store their people through the app's own code. When a report reads another
field, add it there: a record made up in a test proves nothing about the shape
of a stored one.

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
security record leaves the profile's status in control. Of a profile's
application metadata, and of an application, only the four individual
consent values are selected. A check passes only for a boolean true or the
client's own "I agree". Keep the four checks and their order aligned with
the saved spreadsheet headings.

The [lifecycle report](../../../../supabase/functions/server/__tests__/reporting-lifecycle-export.contract.test.ts)
includes the union of profile and security IDs. It does not fetch consent
fields. Each profile consumes its matching security flags. After the final
profile page, unmatched flags identify security-only accounts, except those
of a colleague, who has no client profile. The other direction is no fault:
most clients never had a security record, and that says no more than that
nothing was set on their account. Both reads must succeed before returning
any rows. Keep the existing severity order. An action that a row recommends
must be one that the app offers, or that the weekly clean-up really does.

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
  means midnight UTC. Without a filter, keep undated records. Group blank
  statuses under unknown.
- The [spreadsheet](../../../../supabase/functions/server/__tests__/reporting-pipeline-export.contract.test.ts)
  is about fewer records than the summary: the applications that the
  Applications page lists. It leaves out the pages that an older form stored
  under an application's key, applications set aside with a closed account,
  and an entry without a client. An application belongs to the day on which
  it was sent in (`submitted_at`), or on which it began while it has not been.
  The chosen days are South African days, the last one included. One that was
  not sent in has no submission date and no count of days, and one without
  any date stays in the file. A page with no matching dates does not end the
  scan. Any read failure stops the whole export. Retry from the start.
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
