# Fund library

The fund library is the list of funds that clients' policies can hold. Each
fund carries figures from its latest fact sheet:

- its asset mix: equity, bonds, property, cash and other;
- the share it holds offshore;
- its annual cost (the TIC, or the TER where no TIC is published);
- its returns after fees over one, three, five and ten years;
- the date of that fact sheet, and the link where its manager publishes it.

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
| Shared model   | `src/shared/funds/fund.ts`: types, `parseFundInput`, `isFactSheetStale`      |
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

| Route                              | Who                                                           |
| ---------------------------------- | ------------------------------------------------------------- |
| `GET /funds/health`                | Anyone (the deploy's liveness probe)                          |
| `GET /funds/library?q=&archived=1` | Any signed-in user (`requireAuth`, with account-state checks) |
| `GET /funds/library?ids=`          | Any signed-in user: up to 100 funds by id, archived included  |
| `GET /funds/library/usage`         | Admins: policies holding each fund, read across all clients   |
| `POST /funds/library`              | Admins (`requireAdmin`)                                       |
| `PUT /funds/library/:id`           | Admins; `archived: true` archives, `false` brings back        |

Reads are open to any signed-in user because a policy's funds are shown
wherever the policy is shown.

The list returns at most 300 funds by name. It sets `truncated` when the
library holds more. The screen reads the whole list once and searches it in
the browser. Past 300, a policy's Funds blocks fetch any fund they hold that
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
- **Archive, never delete.** An archived fund keeps its row, so a policy that
  held it still reads. It drops out of the list, and its name is free again.
- **Returns are after fees, at the fact sheet date**: one year, and a year
  on average over three, five and ten. From -100% to 200%; a larger number is
  taken as a typing mistake. The library's table shows the one-year return,
  the form all four.
- **The fact sheet link is a public https link**: no other scheme, no user
  name or password in it, and a host with a dot. At most 500 characters. The
  table checks the scheme and the length again. The library shows the fact
  sheet's month as a link to it, opening in a new tab.
- **A fact sheet older than six months is out of date.** The screen marks it
  "out of date" and counts such funds in the toolbar.

## Still to come

- **Portal redesign, slice 6b:** a monthly job reads each fund's fact sheet
  from its link and refreshes the figures and returns when its checks pass.
  Until then, admins type them in from the fact sheet.
- **Slice 7:** filling and refreshing the library from statements and portal
  runs, and the Inbox's "funds found but not in the library". Until then,
  admins type the figures in from the fact sheet.
