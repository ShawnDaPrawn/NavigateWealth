# Fund library

The fund library is the list of funds that clients' policies can hold. Each
fund carries figures from its latest fact sheet:

- its asset mix: equity, bonds, property, cash and other;
- the share it holds offshore;
- its annual cost (the TIC, or the TER where no TIC is published);
- its returns after fees over one, three, five and ten years and since
  inception;
- the date of that fact sheet, and the link where its manager publishes it.

It also says what tells the fund from any other: its ISIN, the share class
that ISIN names, the currency it is priced in and when it started.

A fund's figures are kept once, here. A policy only records which funds it
holds and how much sits in each. The schedule then works out each policy's
look-through asset mix and weighted annual cost from this library, and the
same again across a group of policies.

Admins keep the library in **Product management → Fund library**.

## What is built

| Part           | Where                                                                        |
| -------------- | ---------------------------------------------------------------------------- |
| Table          | `public.funds`, migration `20261213210118_fund_library.sql`                  |
| Policy counts  | `fund_policy_counts()`, migration `20261213235035_fund_policy_counts.sql`    |
| Link, returns  | migration `20261216154010_fund_returns.sql` (portal redesign, slice 6a)      |
| Identity       | migration `20261226143806_fund_identity.sql` (Our Funds page, slice 1)       |
| Shared model   | `src/shared/funds/fund.ts`: types, `parseFundInput`, `isFactSheetStale`      |
| ISIN, currency | `src/shared/funds/identity.ts`: `isIsin`, `isOffshoreFund`                   |
| Edge Function  | `funds`: `src/supabase/functions/funds`, entry in `supabase/functions/funds` |
| Browser client | `src/utils/funds/fundsApi.ts`                                                |
| Screen         | `src/components/admin/modules/product-management/fund-library/`              |

The work comes in slices of the policy redesign. Slice 4a built the library.
Slice 4b-1 puts funds on a policy, and slice 4b-2 adds them up across a group
of policies and counts the policies that hold each fund (both below).

## Funds on a policy

A product structure can hold a field of type `fund_table` ("Funds" in the
field-type list). The retirement, voluntary investment and employee benefit
retirement structures carry one by default. Its value is stored on the policy
as:

```json
{
  "asAt": "2026-11-30",
  "holdings": [
    { "fundId": "<funds.id>", "name": "Balanced Fund", "value": 840000, "contribution": 60 }
  ]
}
```

- `fundId` is null for a fund typed in that is not in the library yet. Its
  name is kept, and it counts towards the value but not the asset mix.
- `contribution` is the share of new contributions in percent. The form warns
  when the shares do not add up to 100 but still saves.
- The model and its maths live in `src/shared/funds/holdings.ts`, shared by
  the browser and the Edge Function. `lookThrough` weights each fund's mix,
  offshore share and cost by value. Funds without a mix are left out and the
  rest re-weighted, and `coverage` says how much of the value that covers.

| Part                      | Where                                                      |
| ------------------------- | ---------------------------------------------------------- |
| Picker in the policy form | `src/components/admin/profile-sections/FundTableInput.tsx` |
| Funds band on a schedule  | `src/components/admin/profile-sections/PolicyFunds.tsx`    |
| Library lookup            | `src/components/admin/profile-sections/useFundLookup.ts`   |
| Plain-text value          | `src/shared/policyFieldText.ts`, used by every formatter   |
| Spreadsheet import        | `integrations-field-utils.ts` reads the exported JSON back |

The band's asset mix and cost come from the library as it stands today, not
as it stood when the policy was saved, so refreshing a fact sheet updates
every schedule that holds the fund.

## Across policies

- **"Where this money is invested"** sits under a group's summary once two
  or more of its active policies hold funds
  (`profile-sections/PolicyGroupFunds.tsx`). `combineHoldings` adds up the
  same fund across the policies, matched by library id, or by name for a fund
  typed in. The block shows each fund's share of the money, the weighted
  annual cost and the asset mix of all of it. Archived policies are left out.
- **The library's "Policies" column** counts the active policies that hold
  each fund. `fund_policy_counts()` reads every client's policies in the KV
  table and counts each policy once per fund. Funds typed in without a
  library id are not counted. The function runs for the service role only.
  The screen reads it from `GET /funds/library/usage`, separately from the
  list, so the library still lists if the count fails.

## Reading a fact sheet

In a fund's form, **Read from fact sheet** reads the sheet at the fund's
saved link and fills in the asset mix, offshore share, annual cost, returns
and date. Nothing is saved until the admin checks the figures and saves, the
same as typing them.

1. **Fetch.** `funds/fact-sheet-reader.ts` downloads the sheet with the
   knowledge links' checked download (`fetchLinkedBytes` in
   `server/kb-link-fetcher.ts`): the address and every redirect are checked,
   private hosts are refused, and there is a timeout and a 5 MB cap. A PDF
   over 3 MB is not taken for a fact sheet.
2. **Read.** A PDF goes to the model as the file; a web page as its text.
   The model fills a strict JSON schema (`FACT_SHEET_SCHEMA` in
   `src/shared/funds/factSheet.ts`) with numbers, null where the sheet does
   not say. Where the library knows the fund's ISIN or class, the request
   names it, so a sheet that lists several classes is read for the right one.
   A sheet is public and names no client, so nothing personal
   reaches the model (GUIDELINES §24.2). The model is the server's primary
   model, or the one `OPENAI_FUND_FACT_SHEET_MODEL` names.
3. **Check.** `checkReading` refuses the reading, with the reasons, when:
   - the sheet does not name the fund, or names another (both names must have the
     same telling words: "Coronation Balanced Plus" is not "Coronation Balanced
     Defensive". Wording about the class's currency, such as "USD Hedged", is
     passed over when the ISINs match);
   - its date cannot be read, is after today, or is not newer than the
     library's;
   - its ISIN is not the fund's, or it is priced in another currency: the
     figures are another share class's or another fund's;
   - its figures break the library's own rules, such as percentages in
     range (but see the asset mix and the cost, below).

   The fund's name, manager, category, currency and link stay as the library
   has them. Its ISIN, class and inception date are filled in where the
   library has none; an ISIN that fails its check digit is left out. So is a
   start date the returns are older than: a 5-year return on a class two years
   old is the fund's, and so is the return since inception beside it. A date
   inside a month, usually the day the sheet was published, is taken with a
   note to check it.

### Sheets that are only linked

A site may let a visitor open a sheet but not let a program read it.
`funds/link-only.ts` is asked before every request, redirects included, by the
form's button and by the refresh:

- **The site's `robots.txt`** covers the file. Allan Gray's keeps the sheets it
  holds for Coronation, Ninety One, Satrix and some thirty other managers from
  automated readers, and Marriott's keeps its own. The rules are fetched once an hour for each site; a site
  without them sets none.
- **The site's terms forbid copying** (`TERMS_FORBID_COPYING`): FundRock's
  (www.bcis.co.za), which hosts the sheets of every "FR" fund; Momentum
  Wealth's (wealth.momentum.co.za), which hosts one for most funds on its
  platform at an address with no month in it; Discovery's (www.discovery.co.za),
  which hosts its own and some other managers' under the fund's JSE code or
  ISIN; and Old Mutual's (www.oldmutualinvest.com), which allows copying for
  personal use only. No rule against linking to a sheet, which copies nothing,
  was found in any of them on 2026-12-28. Momentum's and Discovery's files are
  not all current or filed under the right fund, so open one before linking it.

The fund keeps its link for visitors, takes no figures from it, and shows "Link
only" in the library. Where the manager's own site publishes the same sheet,
link that one instead and its figures are read. A dated link of this kind is
moved on by the link check (below) only where the manager lists its sheets.

## The monthly refresh

pg_cron job `fund-fact-sheet-refresh` (migration
`20261226191413_fund_refresh_scale`) calls `POST /funds/jobs/refresh-fact-sheets`
every ten minutes from 01:03 to 06:53 UTC with the Vault cron token (`requireCronAuth`).
Each call
(`funds/fact-sheet-refresh.ts`) reads at most twelve funds that are due, four at once:
not archived, with a link, a sheet dated before a month ago or none, and not
looked at in the last three days, the longest-unlooked first. So each fund is
read about once a month, soon after its manager publishes the new sheet. A call
has 150 seconds, so once 45 have passed it starts no further fund; those stay
due for the next call. The owner expects over 2,000 funds, which takes five
nights.

A sheet not replaced yet is looked for every three days. `funds.sheet_hash` is
the file read last, so the same file is not sent to the model again; an admin's
change to the fund clears it, since that may be what the reading was held for.

Some managers publish each month's sheet as a new file with the month in its
name or folder (`AGBF - 2026-11.pdf`), and the old link keeps serving the old sheet.
For such a link the refresh first tries the later months' names, newest first
(`funds/dated-link.ts`). Figures found that way carry their new link, which
becomes the fund's when the owner approves them. So do figures read from
`funds.newer_sheet_url`, the address the link check found (below).

Each fund is read and checked as in the form. Nothing it reads is saved to
the fund: the owner decided in December 2026 that new figures go live only
when they approve them. So each look comes to one of these:

| result      | when                                                                                     | what changes                          |
| ----------- | ---------------------------------------------------------------------------------------- | ------------------------------------- |
| `waiting`   | the sheet is newer and `checkReading` passes                                             | its figures wait for approval (below) |
| `current`   | the sheet at the link is not newer than the library's, or the owner kept the old figures | nothing; looked for in 3 days         |
| `held`      | a check fails: another fund's sheet, another share class, another currency               | nothing; an admin reads it            |
| `failed`    | the sheet could not be fetched or read, or its figures could not be put up               | nothing; tried again in 3 days        |
| `link_only` | the site does not let programs read the sheet (above)                                    | nothing; asked again after a month    |
| `updated`   | the owner approved the figures                                                           | the figures are the fund's            |

Asset classes that do not add up to 100%, or lie outside 0 to 100%, do not hold
a sheet back, and neither does an annual cost outside 0 to 10% (Orbis pays
performance fees back, so its cost can fall below nothing). The other figures
go up for approval with the library's own mix or cost kept, and the draft says
so, so it is approved on its own.

`funds.sheet_seen_date` is the newest sheet already read, approved or not, so
a sheet is not read again while its figures wait or after they were turned
down. Giving a fund a new link clears it.

Every look is recorded on the fund (`fact_sheet_checked_at`,
`fact_sheet_check`, `fact_sheet_check_note`), so the job proves it worked by
what it wrote (GUIDELINES §21.6). The library shows the result under each
fact sheet, amber for `held` and `failed`, counts those in the toolbar
("1 to check"), and the fund's form gives the note.

To see it work:

```sql
select name, fact_sheet_date, fact_sheet_checked_at, fact_sheet_check, fact_sheet_check_note
  from public.funds where fact_sheet_checked_at is not null
  order by fact_sheet_checked_at desc limit 10;
```

## Keeping the links current

pg_cron job `fund-link-refresh` (migration `20261228132805_fund_link_refresh`)
calls `POST /funds/jobs/refresh-links` every ten minutes from 22:03 to 22:53
UTC with the Vault cron token. Each call (`funds/link-refresh.ts`) looks at 60
links that were not looked at for a week. It uses no model and opens no sheet:

1. **The manager's list.** Allan Gray, Prescient, M&G and Camissa give each
   month's sheet a new address and link the newest on a public page
   (`funds/sheet-lists.ts`). A sheet is matched by its file name without the
   date, and moved only when exactly one is listed under that name. To add a
   manager, add its file host and its list pages there.
2. **The month in the link**, as in the monthly refresh.
3. **Otherwise the site is asked for the file's headers**: whether it is there,
   and when it last changed.

`robots.txt` is obeyed for every address, and a site that answers with a check
for robots is not asked again in that call. A fund with no figures gets the new
link at once, as a sheet not read yet. A fund with figures keeps its link until
the owner approves the new sheet's figures, so that the two always match.

`funds.link_check` is what the look came to: `ok`; `old` (over 120 days old by
the month in its link or the day the file last changed); `broken` (404 or 410);
`unknown` (the site did not say).

```sql
select link_check, count(*), max(link_checked_at) from public.funds
  where archived_at is null group by 1;
```

### Searching for sheets

What code cannot find is left to a monthly scheduled task in Claude ("Fund
fact sheets", on a small model). It works only through the Supabase connection
and web search:

- `fund_sheet_worklist(limit)` gives the funds to search for: a `broken` link
  first, then an `old` one or none, the longest unsearched first. A fund comes
  up once a month at most, so a search that finds nothing is not paid for again.
- `fund_sheet_found(fund, address)` records each search, with the sheet if
  there is one. It follows the same rule as the link check: a fund with figures
  keeps its link until the owner approves.

It never approves figures.

## Approving new figures

**Monthly update**, on the library's toolbar, lists every fund with figures
waiting, each new figure beside the one it replaces. Drafts are rows in
`public.fund_drafts` (migration `20261226145802_fund_drafts.sql`), one open a fund; newer
figures replace those still waiting, and figures from an older sheet do not.

- **Ready**: nothing looks wrong. One button approves them all.
- **To check**: `unattendedProblems` found something odd: a figure the
  library has that the sheet did not give, a cost that moved over 0.5 points,
  a class over 25, or the return since inception over 5. The reason is beside
  each fund, and each is decided by itself: keep the current figures, or use
  the new ones.

Only a super admin can approve or turn down (`requireSuperAdmin`); another
admin sees the page without the buttons. Approving saves the draft's figures
over the fund as it is then (`approvedFund` in `src/shared/funds/draft.ts`),
so an admin's edit to its name, category or fact sheet link while the figures
waited stands.
It is refused, with the reason, when the fund was archived, moved to another
share class, or already has figures as new. The database function
`approve_fund_draft()` (migration `20261226171917`) saves the fund and marks
the draft approved in one step, and only while the draft is still open and the
fund's `updated_at` is unchanged, so figures turned down at the same moment
never go live. Each fund is saved by itself, so one refusal holds up no other.

Who approved what, and when:

```sql
select f.name, d.sheet_date, d.source, d.state, d.decided_at, d.decided_by
  from public.fund_drafts d join public.funds f on f.id = d.fund_id
  order by d.created_at desc limit 20;
```

## Adding figures by hand

Some managers' sheets cannot be read at a link: they are behind a script, or
the link changes each month. **Monthly update → Add figures by hand** gives a
request to paste into Claude or ChatGPT. It lists the funds whose newer sheet
is due and names the columns to answer in (`figuresRequest` in
`src/shared/funds/pasted.ts`), 50 funds to a request, one manager's together,
because a longer list gets lines skipped. The reply is pasted back whole: a sentence or
a code fence around the table is passed over, and commas, tabs and Markdown
tables all read.

Each line is matched to a fund by its ISIN, or by its name where the fund has
none, and passes the same `checkReading` as a sheet the refresh read. Then it
waits for approval like the rest. A line that fails is listed with its line
number and the reason, and the reply stays in the box. A table with no asset
mix keeps the fund's own. A line may bring a new fact sheet link.

## The website

`funds.on_website` says whether the public "Our Funds" page lists a fund. The
page shows the practice's whole range (owner, December 2026): a fund added from
a platform list goes straight on it, and a super admin ticks any other on or
off under **Fund library → Website**. A fund needs only an asset manager
(`websiteGaps` in `src/shared/funds/website.ts`). Its returns, fee and fact sheet date
show once it has an annual cost, a fact sheet link and date, and a return
(`figureGaps`); until then the page gives its name, manager, category and any
fact sheet link. Funds with figures come first, and the figure columns are left
out while no fund has any. Archiving a fund takes it off.

Every figure on the page is one a super admin approved. Another admin can
still rename or archive a fund that is on the website, but a save that changes
its figures, fact sheet, ISIN, share class, start date or currency is refused (`WEBSITE_FIGURES`); they
add the figures under **Monthly update** and a super admin approves them.

The page is `/our-funds` (`src/site/pages/NavigatorFundsPage.tsx`): a table that
turns into a card for each fund below 900px. It is in the Company menu, the
footer and the sitemap, and asks search engines to skip it while it is empty.
Its search title, menu line and share image say "over 1,000 funds": change them
if the range ever falls below that. The home and Investment Management pages
carry a band that opens it (`FundRangeBand`); its claim and counts are
`FUND_RANGE` in `src/config/companyFacts.ts`.

The page reads `GET /funds/website`, which needs no session and returns only
the page's fields (`publicFund`): nothing about policies, checks or who changed
what. Browsers may reuse it for five minutes, so an approval shows within that.

## Platforms

Most funds come from outside asset managers through a product provider's
platform, and platforms overlap. **Fund library → Add a platform list** takes
the Excel or CSV list a platform publishes and compares it with the library
before anything is saved (`src/shared/funds/platforms.ts`):

- **Same ISIN** as a library fund, or as a class linked to one before, on any
  platform: matched without asking.
- **Same name without its class, and the same currency:** the owner says "Same
  fund" or "Separate fund". Same fund links the class, so it is not asked
  again. The library keeps its own ISIN and figures. "(USD)" in a name does not
  tell two funds apart, as the currency is compared by itself; "(USD hedged)"
  does, being another fund's return. The currency stays in the name a new fund is
  saved under, as two funds cannot have one name.
- **Not in the library:** listed once with its classes, class A offered first.
  Only ticked funds are added, with no returns: those come from the fact
  sheet, through the monthly update.
- **No longer on the list:** its row is removed. A website fund left on no
  platform comes off the website. A fund whose line was left out below stays on
  the platform, and a file no fund can be read from is refused.

The file is read in the browser. It needs a fund name and an ISIN column; other
columns are found by their headings. A foreign fund with no currency given is
left out and listed, never guessed. So is a cost that could be a fraction or a
percentage, though its fund is kept. `public.fund_platforms` holds one row for
each share class on each platform. A class the owner did not add is not stored.

## Why a table and a function of its own

Funds are searched, counted and joined to policies, so they live in a table
rather than a KV key (GUIDELINES §21).

The main Edge Function is at its size limit (see `docs/STATUS.md`, "Standing
constraints"). The library therefore runs in a small function of its own,
built the same way as `wills` and `notifications`:

- it uses the shared function shell and imports the main function's sign-in
  checks;
- `src/__tests__/funds-function-graph.test.ts` keeps the two import graphs
  apart;
- the deploy workflow deploys it last and checks it with
  `post-deploy-smoke.mjs --function funds`.

## Who may read and change it

The table is service-role only: RLS is on, there are no policies, and
`anon` and `authenticated` hold no grant. The function decides access:

| Route                                     | Who                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------- |
| `GET /funds/health`                       | Anyone (the deploy's liveness probe)                                      |
| `GET /funds/library?q=&archived=1`        | Any signed-in user (`requireAuth`, with account-state checks)             |
| `GET /funds/library?ids=`                 | Any signed-in user: up to 100 funds by id, archived included              |
| `GET /funds/library/usage`                | Admins: policies holding each fund, read across all clients               |
| `POST /funds/library`                     | Admins (`requireAdmin`)                                                   |
| `PUT /funds/library/:id`                  | Admins; `archived: true` archives, `false` brings back                    |
| `POST /funds/library/:id/read-fact-sheet` | Admins, metered as an AI route (surface `fund-fact-sheet`); saves nothing |
| `GET /funds/website`                      | Anyone, with no session: the public page's funds and fields               |
| `POST /funds/website`                     | Super admins: puts funds on the page or takes them off                    |
| `GET /funds/platforms`                    | Admins: which platforms offer each fund                                   |
| `POST /funds/platforms`                   | Super admins: saves a platform's list                                     |
| `GET /funds/drafts`                       | Admins: figures waiting for approval                                      |
| `POST /funds/drafts/paste`                | Admins: puts pasted figures up for approval                               |
| `POST /funds/drafts/approve`              | Super admins                                                              |
| `POST /funds/drafts/:id/dismiss`          | Super admins                                                              |

Reads are open to any signed-in user because a policy's funds are shown
wherever the policy is shown.

The list returns at most 500 funds by name. It sets `truncated` when the
library holds more, and `offset` asks for the next page. The library's screens
read every page and search in the browser, and draw 100 rows at a time
(`ShowMore.tsx`). Past 500, a policy's Funds blocks fetch any fund they hold that
the list lacks by id (`useFundLookup`, in batches of 100), and the policy form's picker searches
on the server, so a fund beyond the first page is never shown as "Not in the
fund library".

## Rules

- **Asset classes add up to 100%**, within one point either way for rounding
  on fact sheets. A class the fact sheet does not give may be left empty.
- **Percentages are 0 to 100, and the cost 0 to 10.** A cost above 10% is
  taken as a typing mistake. The table repeats these checks, so a write that
  bypasses the function still cannot store them.
- **One live fund per name.** `name_key` is the name in lower case with
  punctuation and spacing collapsed, so "Allan-Gray BALANCED" and "Allan
  Gray Balanced" are the same fund. A clash answers 409 `DUPLICATE_FUND`.
- **One live fund per ISIN.** An ISIN names a share class, not a fund: the
  same fund can be class A on one platform and class C on another, with two
  ISINs and two fees. The library keeps one row per fund, for the class most
  clients hold. The ISIN's check digit is checked, so a mistyped one is
  refused, and a clash answers 409 `DUPLICATE_ISIN`. A fund may have none.
- **Offshore means priced in a foreign currency** (`isOffshoreFund`, the
  owner's rule of December 2026). A rand fund that invests overseas is
  onshore. The `offshore` figure is something else: the share of the fund's
  holdings outside South Africa, shown as "Held offshore" in the form.
- **Archive, never delete.** An archived fund keeps its row, so a policy that
  held it still reads. It drops out of the list, and its name is free again.
- **Returns are after fees, at the fact sheet date**: one year, and a year
  on average over three, five and ten and since `inceptionDate`. From -100% to 200%; a larger number is
  taken as a typing mistake. The library's table shows the one-year return,
  the form all of them.
- **The fact sheet link is a public https link**: no other scheme, no user
  name or password in it, and a host with a dot. At most 500 characters. The
  table checks the scheme and the length again. The library shows the fact
  sheet's month as a link to it, opening in a new tab.
- **A fact sheet older than six months is out of date.** The screen marks it
  "out of date" and counts such funds in the toolbar.

## Still to come

- **Slice 7:** filling and refreshing the library from statements and portal
  runs, and the Inbox's "funds found but not in the library". Until then,
  admins type the figures in from the fact sheet.
- **Figures for the rest of the range.** The first 71 funds have their figures
  waiting for approval. Most funds from the platform lists have no fact sheet
  link yet, and the monthly refresh reads only those that have one.
