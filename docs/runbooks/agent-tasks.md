# Agent tasks: a To-Do card worked by an agent

**What this is.** A person gives a To-Do card to an agent connected under
**Agent Hub → Agents** (Claude, ChatGPT). The agent reads the card over MCP,
does the work with the firm's skills, ticks the steps, leaves notes, asks when
it is stuck and sends the card for review. A person approves it or sends it
back. An agent never completes a task.

```text
  Person                       Database                        Agent (agent-hub, MCP)
  Give to an agent ──────────► task_agent_work: given ───────► my_tasks, get_task
                               opened_at on first read ◄────── get_task
  sees the ticks  ◄─────────── checklist, name and time ◄───── tick_step
  sees the notes  ◄─────────── task_activity (update) ◄─────── add_note
  "needs help"    ◄─────────── question ◄───────────────────── ask_for_help
  Send answer ───────────────► answered, unread again ───────► my_tasks
  reviews the card ◄────────── review, card to Review ◄─────── send_for_review
  Approve ───────────────────► done
  Send back, with a note ────► given again ──────────────────► my_tasks
  Take it back ──────────────► stopped ──────────────────────► every tool refuses
```

## In the office

1. Open the card in **To-Do** and choose **Give to an agent**. It must be in To
   do, not waiting and not a template. Anyone who may edit tasks can do this.
   One worker at a time: a card Vasco is drafting cannot be given, and Vasco
   cannot be asked while an agent has it.
2. Pick the agent and write the instructions: what to do, and when to stop and
   say so. The form refuses passwords and codes; an agent asks for a login
   through the vault when it needs one.
3. The agent picks the card up on its next run. **Working** means it has read it.
   On the board the card says **With Claude**, then **Claude working · since
   11:05**. A step it ticks shows its name and the time.
4. **Claude needs help** means it has asked a question and stopped. Open the card,
   write the answer and choose **Send answer**. Anyone who may edit tasks can. The
   question and the answer stay in the card's history. The owner also sees it
   under **Alerts**.
5. When it finishes, the card is in **Review** for its reviewer: the reviewer
   saved on the card, else whoever gave it to the agent. A super admin can
   approve anything. The card then says **Done by Claude**.
6. **Send back** returns the card to the same agent with your note. **Take it
   back** stops the agent at once. Completing, archiving or deleting the card,
   or sending it for review yourself, also ends the agent's part. If a completed
   card is reopened, it no longer names the agent.

Connecting an agent is in [`password-manager.md`](password-manager.md#connecting-an-agent).
Nothing starts an agent by itself yet: ask it to check its tasks, or set up a
routine in Claude or a scheduled task in ChatGPT that does.

## What the agent is given

`get_task` returns the title, description, instructions, checklist, the newest
50 notes, file names, and the linked skill in full if a super admin has shared
that skill with the agent. If the skill was published again after it was
linked, the agent is told to stop and ask for help instead, as staff are told
to stop. Identity, tax and bank account numbers are taken out of every text
first (`agent-text.ts`, GUIDELINES §24.2). File contents and the linked
client's record are not included.

## What it can write, and how it is checked

| Tool              | Accepts                                   | Refused when                                                                                                |
| ----------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `tick_step`       | `task_id`, `step_id`, `done`              | There is no such step, or it would untick a step the agent did not tick itself                              |
| `add_note`        | `task_id`, `note` up to 4,000 letters     | It carries a password, code or token                                                                        |
| `ask_for_help`    | `task_id`, `question` up to 1,000 letters | The same. A new question replaces the open one                                                              |
| `send_for_review` | `task_id`, `summary` up to 500 letters    | It carries a password, code or token. It reports how many checklist steps are not ticked, for you to decide |

All take `dry_run: true`, which checks everything and saves nothing. All
answer "This card is not yours to work on now" unless the card is in To do,
not on hold, and given to that connection at that moment: the database locks
the task and checks before every write. The history names the agent, as
"Claude (agent)", and each call is in **Agent Hub → Activity**.

## Checking it

- `scripts/ops/check-task-agent-work.sql` runs every rule above against
  synthetic records and rolls back. Run it as one transaction after a change to
  the functions in the `task_agent_work` or `task_agent_steps` migrations.
- "Why has the agent not picked it up?" Check in this order: the connection is
  active and not expired (**Agent Hub → Agents**), all agents are not paused,
  the card is not waiting, and the agent's routine has run (its last active
  time).

```sql
select agent_name, state, given_at, opened_at, asked_at, answered_at, sent_back_at, changed_at
from public.task_agent_work where task_id = '<task id>' order by given_at desc;
```
