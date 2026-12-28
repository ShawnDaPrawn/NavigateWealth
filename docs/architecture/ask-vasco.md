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

Two things to know before changing what the website Vasco says:

- **The code holds a starting text; the published prompt is what runs.** The
  website's house instructions start from `VASCO_SYSTEM_PROMPT` in
  `vasco-service.ts`. Once a prompt is stored, changing the code changes nothing
  on the site. Change the code and publish the same text, so that the version
  history shows it. `replaceUntouchedSeed` records no version, so it suits only a
  prompt nobody has published. The address, the contact details and the answer
  about fees are copies of what the website says, and
  `vasco-service.contract.test.ts` fails when the code's copy differs.
- **A topic filter runs before the prompt.** `isVascoPublicTopicAllowed` in
  `vasco-guardrails.ts` refuses questions that look like general knowledge, and
  the visitor gets a fixed reply that no instruction can change. Until December
  2026 it refused "What are your fees?" and "What is life insurance?". It now
  lets through a question that names money or the firm, speaks of the visitor or
  the firm ("my", "you"), or leans on the last answer ("that", "it"). Chores in
  the same words ("How do I fix a tap?") get through as well. The prompt tells
  Vasco to turn those away, so keep that line when you edit it. Test a new kind
  of question through the route (`vasco-routes.guardrails.test.ts`), not only
  against the prompt.

Access is defined by the tools a place is given (`vasco-tools.ts`), not by the
prompt. The website has `search_knowledge` only; the portal adds
`get_my_record`; the team adds `find_clients`, `get_client_record`,
`get_book_stats`, `find_opportunities`, `list_tasks`, `list_calendar`, `get_practice_overview`,
`get_platform_guide` and `search_operating_manual`.

Only team Vasco searches [published procedures](../runbooks/password-manager.md#publish-a-procedure-for-staff-and-selected-agents).
The tool reads the current release shared with Vasco directly from Postgres on
each call. It returns complete procedures with their versions or a request to
narrow the search. It never loads Password Manager records. The client surface
retains its own tools even when opened by a staff member.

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

## Links under an answer

An answer links the published articles it names by title, in the order it names
them, and no others. `articlesNamedIn` in `vasco-surfaces.ts` compares the
finished answer with the title of every indexed article, so one that Vasco found
itself or named earlier in the conversation counts too.

The library search hands over its closest passages even when none is close, so a
match does not mean an article helps. Until December 2026 every match was linked,
and "What are your fees?" offered an article about university bills. The brief
tells Vasco that naming an article is what links it, and to end by naming the one
or two on the subject of the question, even if the answer is complete without
them. Asked only for the ones that "would help", it left out a fitting article in
5 of 18 live answers. Keep the brief and the matching together: without that line
Vasco names few articles, and the links go with them.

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

## Asking the adviser

Vasco explains and a person advises, so each answer in the client portal has a
button under it: "Ask my adviser to look at this". It is the one place Ask
Vasco writes anything, and it writes because a client pressed a button. No tool
reaches it, so the model cannot send a request on its own; its brief tells it
the button exists and that it must never claim to have contacted anyone.

`POST /ai-advisor/adviser-requests` (`vasco-adviser-request.ts`) turns one
press into:

- a task on the To-Do board (high priority, due in two working days, tagged
  `ask-vasco`), with the client's question, Vasco's answer and the client's
  note, assigned to the client's adviser when one is assigned and active;
- an email to that adviser, or to the practice mailbox when nobody is
  assigned, with replies going to the client.

Rules to keep when changing it:

- The client is the signed-in user. The request names a chat and an answer,
  never a client.
- The answer quoted is the server's stored copy. The browser sends the answer
  only so the server can find it, and words that are not in the stored chat
  are refused. A client cannot put words in Vasco's mouth on an adviser's desk.
- The email carries the client's name, question and note. Vasco's answer has
  their figures in it and stays in the task and the client's record, which
  check who is reading.
- The same answer raises one task however often it is sent, and a client can
  send five in a day (`src/shared/vasco-adviser-request.ts`). Both hold when
  requests arrive together, from two tabs or a double tap, because each is one
  conditional write and not a read followed by a write: the request's key names
  the answer (`ai_advisor:{clientId}:adviser_request:{sessionId}:{digest}`) and
  is inserted only if absent, and the day's count is a small ledger
  (`…:adviser_request_ledger`) replaced only if nobody else has replaced it
  since. Do not turn either back into "list, check, then write".
- A failed email does not fail the request. The task is the record.

The portal marks answers already sent by a fingerprint of the answer text
(`answerDigest`), read from `GET /ai-advisor/adviser-requests`, so an answer
sent last week still reads as sent. The button is not shown in the copy of the
conversation staff open from a client's profile.

## The wire format

Every place streams server-sent events to the browser, read by
`useVascoStream`: `status` (what Vasco is looking up), `chunk` (answer text),
`done` (session, citations) and `error`.
