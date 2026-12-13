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

The work comes in two slices of the policy redesign. Slice 4a, the library,
is built. Slice 4b is still to come: a `fund_table` field on policies, a fund
picker in the policy form, and the Funds block and "Where this money is
invested" on the schedule.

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

- **Slice 4b:** funds on policies, the look-through mix and the weighted cost.
- **Slice 7:** filling and refreshing the library from statements and portal
  runs, and the Inbox's "funds found but not in the library". Until then,
  admins type the figures in from the fact sheet.
- The design's "Policies" column, showing how many policies hold each fund,
  arrives with slice 4b.
