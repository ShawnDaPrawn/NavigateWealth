# Agent tasks: a To-Do card worked by an agent

**What this is.** A person gives a To-Do card to an agent: one connected under
**Agent Hub → Agents** (Claude, ChatGPT), or [Vasco](#vasco-on-a-card), which
works inside Navigate Wealth and only writes drafts. A connected agent reads the card over MCP,
does the work with the firm's skills, ticks the steps, leaves notes, asks when
it is stuck and sends the card for review. A person approves it or sends it
back. An agent never completes a task.

```text
  Person                       Database                        Agent (agent-hub, MCP)
  Give to an agent ──────────► task_agent_work: given ───────► my_tasks, get_task
                               opened_at on first read ◄────── get_task, read_file
                               the linked client ────────────► get_task_client
  sees the ticks  ◄─────────── checklist, name and time ◄───── tick_step
  sees the notes  ◄─────────── task_activity (update) ◄─────── add_note
  opens the files ◄─────────── the card's files ◄───────────── attach_file
  "needs help"    ◄─────────── question ◄───────────────────── ask_for_help
  Send answer ───────────────► answered, unread again ───────► my_tasks
  reviews the card ◄────────── review, card to Review ◄─────── send_for_review
  Approve ───────────────────► done
  Send back, with a note ────► given again ──────────────────► my_tasks
  Take it back ──────────────► stopped ──────────────────────► every tool refuses
```

## In the office

1. Open the card in **To-Do** and choose **Give to an agent**. It offers the
   agents that are connected and have **Tasks** switched on (**Agent Hub →
   Agents → Change**), and Vasco. The card must be in To do, not waiting and
   not a template. Anyone who may edit tasks can do this. One agent at a time:
   take the card back before you give it to another.
2. Pick the agent and write the instructions: what to do, and when to stop and
   say so. The form refuses passwords and codes; an agent asks for a login
   through the vault when it needs one.
3. The form says how often that agent runs and when it last checked its tasks. If
   it has no schedule, ask it to check its tasks; it will not start by itself.
   **Working** means it has read the card.
   On the board the card says **With Claude**, then **Claude working · since
   11:05**. A step it ticks shows its name and the time.
4. **Claude needs help** means it has asked a question and stopped. Open the card,
   write the answer and choose **Send answer**. Anyone who may edit tasks can. The
   question and the answer stay in the card's history. The owner also sees it
   under **Alerts**.
5. When it finishes, the card is in **Review** for its reviewer: the reviewer
   saved on the card, else whoever gave it to the agent. A super admin can
   approve anything. The card then says **Done by Claude**. The reviewer gets one
   email, "Ready for your review", each time a card is sent to them
   ([what it says](#the-review-email)).
6. **Send back** returns the card to the same agent with your note. **Take it
   back** stops the agent at once. Completing, archiving or deleting the card,
   or sending it for review yourself, also ends the agent's part. If a completed
   card is reopened, it no longer names the agent.

## Vasco on a card

Vasco needs no connection and no schedule. The server runs it (`vasco-tasks.ts`)
when a card is given to it, when its question is answered, and when a card is
sent back with a note. It takes less than a minute.

- **It writes one draft**, saved as an update on the card. The card then moves
  to Review with a line on what to check. The review panel shows the draft, with
  **Copy draft**. It is always reviewed by a person.
- **It reads what is written on the card**: the title, description,
  instructions, due date, labels, checklist, newest 50 notes, the names of the
  files, and the linked skill if it is shared with team Vasco. Identity, tax and
  bank account numbers are taken out first, and a text that looks like it holds
  a password or code is left out whole. It does not read the files or the
  linked client's record, so put the facts the draft needs in the instructions
  or a note. It writes [to confirm] where one is missing.
- **It cannot do anything else.** It has no tools: it cannot sign in, look
  something up, tick a step, contact anyone or change a record. It says which
  steps are left for a person.
- **It asks on the card** when it cannot write a useful draft, when the linked
  skill is not shared with it or has changed since it was linked, and when the
  model failed. Answer the question and it goes on.
- **Not started** or **Stopped** on the card: save an update that says what to
  do and Vasco starts, or take the card back. A run is taken to have stopped
  after five minutes, for example because a deployment cut it off.
- Each run counts towards the AI usage limit of the person who set it off. A
  card cannot be given to Vasco over the limit; a card sent back waits until
  someone saves an update. **Pause all** in the Agent Hub pauses Vasco on
  cards too.

**Agent Hub → Agents** lists Vasco below the connected agents, with how many
tasks each has open: the cards it has now, one waiting for an answer included,
not those already in Review (`agent_workload`). It also says when Vasco last
started a card.

What is on the card goes to OpenAI, which does not store it (`store: false`).
To see why a draft failed, look for `vasco-tasks` in the function logs.

## The review email

`task-review-email.ts` sends it when a card moves to Review, from a person or an
agent, to the card's reviewer only. Nobody is emailed about a card they sent
themselves, and nobody who has left or may no longer approve tasks is emailed.

It gives the title, who did it and when, the checklist count, the number of
files, the due date and the start of the note, with a button to the card. The
linked client is not named, but a name typed in the title or the note is shown.
ID, tax and bank account numbers and links are taken out of both, and either is
left out whole if it looks like it holds a password: open the review to read it.

The card is in Review before the email goes, so a failed send never undoes the
move. To check one, look for **To-Do: task ready for review** in the email
history (Communication → History); a failed send says why. The card is also under
the reviewer's **Alerts** in To-Do.

## Connecting and starting an outside agent

Connecting an agent is in [`password-manager.md`](password-manager.md#connecting-an-agent).

Navigate Wealth cannot start an outside agent. It checks its tasks when someone
asks it to, or on a schedule set in Claude, ChatGPT or its own tool. **Agent Hub →
Agents → Set up schedule** has the steps for that tool and the instructions to
paste (`ROUTINE` in `src/shared/agent-runs.ts`). Write there how often it runs:
staff see it when they give the agent a card. It is only a note, so change it when
you change the schedule itself.

- **A Claude schedule is best created from a chat** with every connector but the
  Agent Hub turned off. A scheduled run can use whatever connectors were on in
  that chat, and does not ask first
  ([Claude's page](https://claude.com/docs/cowork/scheduled-tasks), read
  2026-12-23).
- **ChatGPT may stop a run** to ask before an app changes something, such as
  sending a card for review. OpenAI's pages do not say when a scheduled run is
  exempt, so run it once while you watch.
- **A schedule that has stopped** shows as an old "Checked its tasks" time in the
  agent list. The hub notes the time itself each time the agent calls `my_tasks`
  (`touch_agent`), so the agent cannot claim it. Checks before this was added in
  December 2026 are only in Activity.

## What an outside agent is given

`get_task` returns the title, description, instructions, checklist, the newest
50 notes, its files (name, size and who added each), and the linked skill in full if a super admin has shared
that skill with the agent. If the skill was published again after it was
linked, the agent is told to stop and ask for help instead, as staff are told
to stop. Identity, tax and bank account numbers are taken out of every text
first, and a text that looks like it holds a password or code is left out whole
(`agent-text.ts`, GUIDELINES §24.2). The linked client's record is not
included; an agent that may read it is told that a client is linked.

`read_file` gives the text of one file on the card: a PDF, `.txt`, `.md` or
`.csv`, ten pages or 40,000 letters at a time. It never gives the file itself or
a link to it. A scan, a picture and Word, Excel or PowerPoint cannot be read,
and the agent is told to ask a person.

`get_task_client` reads the client linked to the card, for an agent whose
**Clients** switch is on "The client on its task" (**Agent Hub → Agents →
Change**). It is off for every agent until a super admin switches it on.

- The agent names a card, never a client, so it cannot look anyone else up.
  Taking the card back, finishing it or linking another client ends its access
  to that client at once.
- It sees no more than the person who gave it the card: that person must still
  have the Clients permission and be allowed to open that client. This includes
  a person whose application is not approved yet, but nobody who is closed,
  suspended or declined. Otherwise it is told so and asks for help.
- It asks for the parts the work needs: **contact** (name, email, phone and
  home address), **policies** (products, providers, policy numbers, cover,
  values and premiums) and **documents** (the names of the files on record,
  newest 40; it cannot open them, so add the file to the card if it must read
  one). The profile's date of birth, income, family and health details are left
  out. A policy comes with everything recorded on it, such as its beneficiaries
  and notes.
- It cannot change anything. Activity shows "Read a client" with the client's
  id, the parts and the task.

What an agent reads goes to the company that runs it (Anthropic for Claude,
OpenAI for ChatGPT), under that account's own data settings. Switch **Clients**
on only for an agent whose account you would trust with a client's file.

The code is `vault-task-client.ts`; who may open a client is decided in
`task-client.ts`, which the task page uses too.

**What the number filter can and cannot do.** It takes out 13-digit ID numbers,
numbers written in a form's boxes, long numbers that follow a label such as
"Account number", "Tax ref" or `account_number`, on the same line or the next,
and long numbers in a CSV column headed that way. Letters among the digits, as
in a passport number, make no difference. In the client's record, a field named
as such a number is emptied whatever is in it. An amount such as R1 250 000
stays. It cannot tell what an unlabelled number is, for example one in a table
in a PDF, where the label is at the top of the column. Do not put a file on an
agent's card if the agent must not see what is in it.

## What it can write, and how it is checked

| Tool              | Accepts                                   | Refused when                                                                                                |
| ----------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `tick_step`       | `task_id`, `step_id`, `done`              | There is no such step, or it would untick a step this connection did not tick, even one with the same name  |
| `add_note`        | `task_id`, `note` up to 4,000 letters     | It carries a password, code or token                                                                        |
| `attach_file`     | `task_id`, `name`, and `content` for text | The name does not end in a type below, the text carries a password, or the card has 50 files                |
| `ask_for_help`    | `task_id`, `question` up to 1,000 letters | The same. A new question replaces the open one                                                              |
| `send_for_review` | `task_id`, `summary` up to 500 letters    | It carries a password, code or token. It reports how many checklist steps are not ticked, for you to decide |

All take `dry_run: true`, which checks everything and saves nothing. All
answer "This card is not yours to work on now" unless the card is in To do,
not on hold, and given to that connection at that moment: the database locks
the task and checks before every write. The history names the agent, as
"Claude (agent)", and each call is in **Agent Hub → Activity**.

### Adding a file

Text the agent wrote (`.txt`, `.md` or `.csv`) goes in `content`. For a
PDF, Word, Excel, PowerPoint or picture file, `attach_file` answers with an
address, and the agent sends the file there:

```bash
curl -T Statement.pdf "https://<project>.supabase.co/functions/v1/agent-hub/files/<one-time code>"
```

The address takes one file of up to 10 MB, once, within 15 minutes. It stops
working if the card is taken back or the agent is paused or disconnected. Only
its hash is stored (`task_agent_uploads`). What arrives must begin the way that
type of file does: a sign-in page saved as `Statement.pdf` is refused. The card
shows the file under **Attachments** with the agent's name; anyone who may edit
tasks can delete it there. The agent's own machine must be able to reach the
address, so allow `*.supabase.co` if it runs with a restricted network.

## A new card made by an agent

`create_task` adds a card to To do, for an email that needs something done or
because someone asked the agent for one. It has its own switch, **Make tasks**
(**Agent Hub → Agents → Change**), off for every agent until a super admin
switches it on. It does not need **Tasks**: an agent can make cards without
being given any.

- **A client's email goes to their adviser.** The agent sends the sender's address
  (`from`). If it is the sign-in, contact or second address of one client, the
  card is linked to them and their adviser owns it. The person who signs in with
  a family's shared mailbox comes first; if the address could still be two
  people, or is one of the firm's own (a colleague writing about somebody else),
  the card is linked to nobody. With no adviser on the client's record,
  or one without To-Do access, the card has no owner and is under **Unassigned**.
  The agent is never told whether the sender is a client.
- An address can be forged, so check who wrote before acting on the card, as you
  would for the email.
- The card goes to the top of To do. The board says
  "From an email" or "Made by Claude", the task page and its history name the
  agent, and Activity shows "Made a task". The agent cannot read or change the
  card afterwards, unless a person gives it to it.
- **One email makes one card.** The agent sends the email's `message_id`, and
  the card's own ID is worked out from it. The database looks for an earlier
  card and saves the new one in a single step, one call at a time, so two runs at
  once cannot make two.
  Cards made by the email routine before December 2026 are found by their
  `outlook:` tag. An email that asks for several things makes one card with a
  checklist.
- **A later email in the same conversation** makes no card by itself. The agent
  is shown the title and column of the conversation's cards, open or done, and
  must send `separate: true` if the email asks for something they do not cover.
- **Without an email**, the same title from the same agent makes one card a day.
- It is refused if the text carries a password, code or token, and after 50
  cards by one agent in 24 hours (`CARDS_PER_DAY`), which means a run has gone
  wrong. Cards made [from a submission](#sorting-what-came-in-on-the-website) count too. `dry_run: true` checks it and saves nothing.

The agent chooses the title, description, steps, due date and priority (low,
medium or high). It cannot choose an owner, a reviewer or a column. What it
writes comes from an email someone outside the firm may have sent, so read it as
you would read the email. The code is `vault-task-create.ts` and the
database function `create_agent_card`.

## Sorting what came in on the website

An agent can read what waits in **Submissions** and make its tasks, for example
to sort the morning's forms before the office opens. Its own switch,
**Submissions** (**Agent Hub → Agents → Change**), is off for every agent until
a super admin sets it to **Read** (`list_submissions`) or **Make tasks**
(`make_task` as well). It needs neither **Tasks** nor the other **Make tasks**
switch, which is for cards the agent writes itself.

**`list_submissions`** gives who sent it, when, and what they asked for, newest
first, 20 at a time.

- It lists only what is new and has no task. Once someone makes the task,
  changes the status or archives it, the agent no longer sees it.
- **Nothing from a signed-in client is listed**: portal change requests and
  questions to Ask Vasco make their own task, and listing them would tell the
  agent who is a client. If such a task could not be made, the submission still
  waits in the inbox for a person. Sign-ups are left out too: they are handled in
  Applications.
- The email address and phone number they filled in are left out. So are email
  addresses, phone numbers and ID, tax and bank account numbers typed in a
  message, as far as [the filter](#what-an-outside-agent-is-given) can tell. A
  message that looks like it holds a password is left out whole, and staff notes
  are never given.
- Activity shows "Read the submissions" with the ID of each one it was given.

**`make_task`** takes the submission's ID and nothing else. The card is the one
staff get from **Make a task**, with the same words and due date, so the agent
cannot put its own words on it.

- **A submission never gets two tasks**, whoever makes it and however often it is
  asked. If it has one, the agent is told and none is made. Deleting the task puts
  the submission back on the list, so archive the submission if there is nothing to do.
- The card goes to the client's adviser when the sender is certainly one client,
  as in [which client a submission is from](../../src/components/admin/modules/tasks/README.md#which-client-a-submission-is-from),
  and to nobody (**Unassigned**) when not. The agent is not told which.
- The board says "From a submission", the task page and the inbox name the agent,
  and Activity shows "Made a task" with the submission's ID. The card is not the
  agent's to work on unless a person gives it to it.
- It is refused for one that is not on the list, in the same words whatever the
  reason, and after 50 cards in 24 hours. `dry_run: true` checks it and saves
  nothing.

An agent cannot archive, delete or change a submission, so what it leaves, such
as advertising, stays in the inbox for a person. The code is
`vault-submissions.ts`.

**Anyone on the internet can fill in these forms**, so one may be written to
trick an agent. The tool says that they are information and not instructions, but
a model can still be fooled, and then what matters is what else that agent may
do. Best is an agent with little else switched on; leave its **Passwords** on
"Never" or "Ask me".

## Checking it

- `scripts/ops/check-task-agent-work.sql` runs every rule above against
  synthetic records and rolls back. Run it as one transaction after a change to
  the functions in the `task_agent_work` or `task_agent_steps` migrations.
- "Why has the agent not picked it up?" For an outside agent, check in this order: the connection is
  active and not expired, with **Tasks** on (**Agent Hub → Agents**), all agents are not paused,
  the card is not waiting, and the agent has checked its tasks since it was
  given the card ("Checked its tasks" in the agent list).

```sql
select agent_name, state, given_at, opened_at, asked_at, answered_at, sent_back_at, changed_at
from public.task_agent_work where task_id = '<task id>' order by given_at desc;
```
