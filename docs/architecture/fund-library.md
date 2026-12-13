# Fund library

The fund library is the list of funds that clients' policies can hold. Each
fund carries figures from its latest fact sheet:

- its asset mix: equity, bonds, property, cash and other;
- the share it holds offshore;
- its annual cost (the TIC, or the TER where no TIC is published);
- the date of that fact sheet.

A fund's figures are kept once, here. A policy only records which funds it
holds and how much sits in each. The schedule then works out each policy's
look-through asset mix and weighted annual cost from this library, and the
same again across a group of policies.

Admins keep the library in **Product management → Fund library**.

## What is built

| Part           | Where                                                                        |
| -------------- | ---------------------------------------------------------------------------- |
| Table          | `public.funds`, migration `20261213210118_fund_library.sql`                  |
| Shared model   | `src/shared/funds/fund.ts`: types, `parseFundInput`, `isFactSheetStale`      |
| Edge Function  | `funds`: `src/supabase/functions/funds`, entry in `supabase/functions/funds` |
| Browser client | `src/utils/funds/fundsApi.ts`                                                |
| Screen         | `src/components/admin/modules/product-management/fund-library/`              |

The work comes in slices of the policy redesign. Slice 4a built the library.
Slice 4b-1 puts funds on a policy (below). Slice 4b-2 is still to come: the
group block "Where this money is invested" and the library's "Policies"
column.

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
| `POST /funds/library`              | Admins (`requireAdmin`)                                       |
| `PUT /funds/library/:id`           | Admins; `archived: true` archives, `false` brings back        |

Reads are open to any signed-in user because a policy's funds are shown
wherever the policy is shown.

The list returns at most 300 funds by name. It sets `truncated` when the
library holds more. The screen reads the whole list once and searches it in
the browser.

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
- **A fact sheet older than six months is out of date.** The screen marks it
  "out of date" and counts such funds in the toolbar.

## Still to come

- **Slice 4b-2:** "Where this money is invested" across a group of policies.
- **Slice 7:** filling and refreshing the library from statements and portal
  runs, and the Inbox's "funds found but not in the library". Until then,
  admins type the figures in from the fact sheet.
- The design's "Policies" column, showing how many policies hold each fund,
  arrives with slice 4b-2.
