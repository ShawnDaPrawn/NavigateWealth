# Agent Hub (module `password-manager`)

Where outside AI agents connect to Navigate Wealth, what each one may reach,
and the skills they and staff follow. Super admins only. How to use it is in
[`docs/runbooks/password-manager.md`](../../../../../docs/runbooks/password-manager.md).

## Why the address says `password-manager`

The module was the Password Manager until 21 December 2026. The rename is on
the screen only: the module key, the URL (`?module=password-manager`), the
permission entry and the query keys keep the old name, so existing links,
bookmarks and the consent redirect (`layout/pendingConsent.ts`) still work.

## Tabs

`pages.ts` keeps the tab and the open page in the address.

| Tab      | What it holds                                               | Data                                  |
| -------- | ----------------------------------------------------------- | ------------------------------------- |
| Agents   | MCP connections, Vasco, and each one's open tasks (default) | `/password-vault/connections`         |
| Skills   | One list: procedures and sign-in skills                     | see below                             |
| Logins   | Saved sign-ins, grouped by service                          | `/password-vault`, `/services`        |
| Tools    | What agents can do here, and who has each switch on         | `src/shared/agent-hub-tools.ts`       |
| Activity | Password requests waiting for a person, and the log         | `/password-vault/approvals`, `events` |

## What an agent may do

`src/shared/agent-hub-tools.ts` lists every tool with its area, whether it
reads, writes or asks a person, and the switch that turns it on. The MCP
server filters by it (`toolsFor` in `password-vault-mcp-tools.ts`), and so do
the Tools tab and the labels in the agent list, so the screen and the server
agree. The switches are fields on the connection: `tasks`, `makesTasks`, `clients`,
`submissions`, `writesSkills` and `passwords`. `clients` needs `tasks`, so the dialog hides it
while tasks are off and saves it as off. A new tool gets a line there and a switch that starts off.

## How an agent runs

`AgentRunsDialog.tsx` has the steps to give an agent a schedule in its own tool,
the instructions to paste there and the `runs` note staff see on a card. The
wording shared with To-Do is in `src/shared/agent-runs.ts`; its test checks that
the instructions name only tools that exist. The steps were checked against
Claude's and OpenAI's help pages in December 2026: look again if either tool's
screen no longer matches. `tasksCheckedAt` comes from the server only.

## Skills: one list from two stores

The list (`SkillsTab.tsx`) merges two kinds, which keep their own storage and
editors because their rules differ:

- **Procedures** are the operating manual: versioned revisions with draft,
  published and suspended states, read by staff, team Vasco and chosen
  agents. They live in `operating_manual_revisions` behind the
  `operating-manual` function. The hub reads them all from
  `GET /operating-manual/library` (at most 500) and opens one at
  `?procedure=<id>` (`ProcedurePage.tsx`, `ProcedureEditor.tsx`). Past 500,
  the search box also sends its words to `/library?q=`, so a procedure left
  out of the list can still be found. They were under To-Do → Skills; an old
  link there forwards a super admin here.
- **Sign-in skills** explain how to work with one system's logins. They live
  in the vault store (`pvault-skill:` keys) and open at `?skill=<id>`
  (`SkillEditor.tsx`).
- **Suggested sign-in skills** are what agents sent with `suggest_skill` (or
  the older `save_skill`). They wait in the vault store (`pvault-suggestion:`
  keys, `vault-suggestions.ts`), come first in the list under "Waiting for
  you", and open at `?suggestion=<id>` (`SuggestionReview` in
  `SkillEditor.tsx`), where a super admin edits, publishes or discards one.
  No agent reads a suggestion; publishing writes the skill and removes it.
- **Suggested procedures** are what agents sent with `suggest_procedure`: a
  change to a procedure shared with them, or a new one. They wait in the
  vault store too (`pvault-procedure-suggestion:` keys,
  `vault-procedure-suggestions.ts`) and open at `?procedureSuggestion=<id>`
  (`ProcedureSuggestionReview.tsx`): the agent's text in the procedure
  editor, over the procedure's own sharing. Publishing or saving a draft goes
  through the operating manual's `POST /operating-manual/skills` as usual;
  then `POST /password-vault/procedure-suggestions/:id/settled` removes the
  suggestion the reviewer worked from (a newer one from the agent stays).
  Both sides check the text with `manual-fields.ts`.

Both review pages keep the revision the reviewer opened
(`useOpenedSuggestion` in `openedSuggestion.ts`). When the minute's refresh
brings newer text from the agent, the page says so and offers it, rather than
replacing what the reviewer is editing. Publishing or discarding acts on the
opened revision, which the server refuses once it is out of date.

`skillRows.ts` turns them all into rows of one shape. It decides "who can use
it" with the same rules the server applies:

- A published procedure reaches staff, Vasco if shared, and the chosen live
  agents whose connection reaches its system (`operating_manual_search`).
- While a newer draft waits, Vasco and agents still read the published
  version, so the row uses that version's sharing (`live` on the library
  record), not the draft's.
- A sign-in skill reaches the live agents whose services include its system,
  unless its logins are hidden from AI (`vault-policy.ts`).

Outside agents read the same list over MCP, served by the `agent-hub` function
(`src/supabase/functions/agent-hub`): `search_skills` and `get_skill`
(`vault-skill-library.ts` on the server, tool definitions in
`password-vault-mcp-tools.ts`). Each kind keeps the rule above, so the MCP
shows an agent what this list says it can use and nothing more. A login's own
skill needs that login visible; a skill its whole system shares needs one of
the system's logins visible.

The procedure reader, `ManualInstructions`, lives in
`src/components/admin/components/` because To-Do shows it too, on a task.
Procedure queries are never kept in the browser's saved cache.
