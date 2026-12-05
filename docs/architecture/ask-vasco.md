# Ask Vasco

How the assistant is built, for whoever changes it next. Vasco is one engine
that works in three places; the place decides what it may read.

## The three places

| Place         | Who                 | Promise                                                                      | What it may look up                                                                                        |
| ------------- | ------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Website       | Anyone              | Straight answers about financial planning and Navigate Wealth                | The General library                                                                                        |
| Client portal | A signed-in client  | Their whole financial life, one question away, with their adviser behind it  | Their own record; the General and Advanced libraries                                                       |
| Team          | Staff, in the admin | The practice co-pilot: the book, the day and every client, one question away | Any client's record, book figures, tasks, calendar, practice overview, platform guide; all three libraries |

The client-profile "Ask Vasco" tab is the portal Vasco, opened by staff on a
client's behalf. Team access is unchanged from before the rebuild:
`/ai-intelligence/*` is platform admins only.

## The engine

`vasco-engine.ts` talks to the OpenAI Responses API: streaming, strict function
tools, and `store: false`, so OpenAI keeps no conversation. `vasco-surfaces.ts`
builds each turn's instructions from four parts:

1. a fixed brief for the place (what Vasco is, what it may read, the lines it
   does not cross) — code, not editable;
2. the house instructions an admin writes in AI Management › Instructions (tone
   and house rules only);
3. a "right now" snapshot (date, who is asking);
4. passages retrieved from the libraries the place may read.

Access is defined by the tools a place is given (`vasco-tools.ts`), not by the
prompt. The website has `search_knowledge` only; the portal adds
`get_my_record`; the team adds `find_clients`, `get_client_record`,
`get_book_stats`, `find_opportunities`, `list_tasks`, `list_calendar`, `get_practice_overview` and
`get_platform_guide`. Adding a module to the team Vasco means adding a tool.

`vasco-client-record.ts` shapes what a record tool returns. Identity numbers,
tax numbers and bank account details are removed before anything reaches the
model, and the record says so, so Vasco can explain why it cannot quote them.

## Which model answers

Nobody names a model from memory (that is how a non-existent default once took
every AI feature down). Each place has a ranked list of models, newest first;
the engine asks the account which it can serve and takes the first match,
falling back to `OPENAI_FALLBACK_MODEL` for one retry. A place can be pinned
with an Edge Function secret: `OPENAI_VASCO_PUBLIC_MODEL`,
`OPENAI_VASCO_PORTAL_MODEL`, `OPENAI_VASCO_TEAM_MODEL`. AI Management ›
Overview shows the model each place is actually using.

## Libraries

Bespoke material lives in three libraries: **General** (website, portal,
team), **Advanced** (portal, team) and **Team only**. A library is a reading of
the `agentScope` every knowledge entry already had
(`src/shared/vasco-libraries.ts`), so nothing was migrated. Markdown is
uploaded in AI Management › Knowledge › Upload Markdown; one file is one entry,
titled by its front-matter title or first heading. Everything else Vasco knows
comes from the platform's own data through the tools above.

## Book figures

`book-insights-core.ts` and `book-insights-service.ts` compute the practice's
totals and demographic breakdowns once. Reporting › Book insights
(`GET /reporting/book-insights`) and Vasco's `get_book_stats` tool call the
same code, so a number on screen and a number in a conversation agree.

- Assets under management = retirement assets + investment assets. Cover is not
  an asset. Income protection is a monthly benefit, not a lump sum.
- Employee benefits count: group life, disability and income protection go to
  the cover figures, and an employer fund's value to retirement assets (and so
  to assets under management).
- Figures come from live, non-archived policies captured on the platform.
- A person whose profile does not record a demographic is counted in a "Not
  recorded" group rather than dropped.
- The trend is a daily reading of the whole book, recorded the first time the
  figures are read that day. No scheduled job writes it yet, so a day on which
  nobody opens the figures has no point.

## Opportunities

`book-opportunities-core.ts` runs a fixed set of screens over the same book
facts and names the clients behind each: within ten years of retirement with
retirement funds here, life cover below five years of income, no life cover on
record, working with no disability or income protection, no retirement
savings, clients with nothing captured, and applicants not yet approved.
Reporting › Opportunities shows the lists (with a call list to download) and
the team Vasco's `find_opportunities` tool answers "who should I call?" from
them.

Three rules to keep when adding a screen:

- A screen describes a record; it is not a needs analysis. Titles say what is
  on file ("No life cover on record"), never what a client should do. A test
  holds the wording to that.
- A screen answers yes, no, or "cannot say" for each person. People it cannot
  check are counted and shown with the detail that is missing, so a short list
  is never mistaken for a clean book.
- A client with nothing captured is one entry, not one per missing product.

## The wire format

Every place streams server-sent events to the browser, read by
`useVascoStream`: `status` (what Vasco is looking up), `chunk` (answer text),
`done` (session, citations) and `error`.
