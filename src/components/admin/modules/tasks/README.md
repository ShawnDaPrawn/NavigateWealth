# Tasks

Keep the board, archive and task page on the same task ID. An issue that
recurs can reopen an archived task. Deleting one has different consequences.

## People and workload

Choose one owner, up to 20 collaborators and one reviewer from Personnel.
A collaborator is never also the owner or the reviewer, but the reviewer may
own the task. Only active staff with To-Do access appear.
A change in Personnel never silently removes someone from an existing task.
Unassigned includes older tasks identified only by initials. A new task, a
copy and a task made from a note belong to the person who made it, who is also
its reviewer as the one who assigned it. Choose someone else, or Unassigned,
before creating it. Someone without To-Do access who makes one leaves it
unassigned. A copy keeps no collaborators or reviewer. Ask Vasco and
compliance tasks go to the client's adviser and the approvers; a client with
no adviser leaves the Ask Vasco task unassigned. A card an agent makes from a client's
email goes to that adviser too, if they have To-Do access. The server records who
assigned each role and rejects a stale edit. Reopen a task after a conflict to
see the saved version.

## Where a task came from

The line under a task's title says who made it, from what and when, such as
"Created by Alex Brown from a note on 18 Dec 2026". Each path that creates a
task records its [source](../../../../supabase/functions/server/task-source.ts):
manual, a copy, a note, a submission, Ask Vasco, a compliance alert, the issue manager, or a
[connected agent](../../../../../docs/runbooks/agent-tasks.md#a-new-card-made-by-an-agent),
with the agent's name and the email it made the task from.
Nobody can set or change it through the API. History names the automatic
authors (Submissions, Ask Vasco, Compliance alerts, Issue manager). The email routine writes tasks
straight into storage without one, so they, and every task saved before the
source was recorded, are read from their author and tags.

My tasks includes any of the three roles. Delegated by me shows work whose
current owner was assigned by you to someone else. Workload counts open
tasks by owner. These are views of the shared staff board. They do not grant
or restrict access. The To-Do module permissions control access.

The open board checks for changes every minute while visible. Task alerts
run inside To-Do. They do not send emails or change the central digest.

## A task made from a submission

**Make a task** on a submission makes one card, given to whoever pressed it and
linked to [the client it is from](#which-client-a-submission-is-from). A change request from the client portal and an Ask
Vasco hand-off from the website make their own card, given to the client's
adviser, or left unassigned when there is none or they have no To-Do access.
A new sign-up has no button: it is handled in Applications. An agent switched on
for it [can make the card too](../../../../../docs/runbooks/agent-tasks.md#sorting-what-came-in-on-the-website);
that one goes to the client's adviser or is left unassigned.

The card holds what they sent, because that is all an agent sees. Email
addresses and phone numbers stay on the submission, which the card links to.

[The task decides](../../../../supabase/functions/server/submission-tasks.ts)
where its submission is, and nothing is copied back:

| Task                     | Submission | The client reads |
| ------------------------ | ---------- | ---------------- |
| Not started              | New        | Received         |
| Started, waiting, Review | Pending    | In progress      |
| Completed                | Completed  | Done             |
| Archived unfinished      | Archived   | Closed           |

While it has a task, a submission's status cannot be set by hand. If the task
is deleted, the submission waits for one again.

The [Submissions list](../submissions/submissionInbox.ts) shows this in three
views. **Open** is new and pending, starting with those that have no task.
**Handled** is completed and archived. **All** adds sign-ups, which are in no
other view, no figure and not in the menu's count. Each row says whose turn it
is: the reviewer in Review, else the agent that has the card, else its owner. A
submission that needs no task can be marked handled, or archived, from its menu.

[Its own page](../submissions/components/SubmissionPage.tsx) adds what is on the
card: the title, due date, checklist count and history, read from To-Do by
[useTaskGlance](./hooks/useTaskGlance.ts), so only for staff who may open To-Do.
Everything else about the task comes with the submission.

"Ask my adviser to look at this", in the client portal, makes its card first and
then a submission that follows it, so Submissions lists everything that came in.
Vasco's answer stays on the card and in the client's record.

## Which client a submission is from

The first of these that applies
([submission-client.ts](../../../../supabase/functions/server/submission-client.ts)):

1. They were signed in, so it is known.
2. It has a card: the card's client is the submission's, and is changed there.
3. Someone in the office linked a client, or said it is none of them.
4. What they typed matches one client's record
   ([client-match.ts](../../../../supabase/functions/server/client-match.ts)).

A match links a client only when one client has that email address, or one client
has both the phone number and the name. When several share the address, the name
decides. Anything less is offered as a client it may be, up to five, and links
nobody until someone presses **Link**. The firm's own addresses match nobody.

[The list](../../../../supabase/functions/server/submission-inbox.ts) follows the
same order for every submission at once, and a test holds the two to one answer.

The page says what matched, who the client's adviser is, and that the sender was
not signed in: anyone can type a client's address into a form. Reading it needs
the Clients permission.
Changing it needs To-Do edit rights as well, the same as on a card.

## Board reads

After the staff access check, the [task routes](../../../../supabase/functions/server/tasks-routes.ts)
use the same counted pages as the digest. The board still returns the full
list of titled tasks, including archived records and assignment details.
Statistics read only IDs and statuses. They include tasks with an ID even
when the title is missing. The total excludes archived tasks.

The dashboard's `/due-today` list holds every open task due today, by priority,
then the latest overdue ones up to ten in all. A day is a day in Johannesburg,
and `count` is today's tasks only. Calendar requests send the selected local
day as both `start` and `end`. Completed tasks can appear there. Archived
tasks cannot.

A failed page returns an error. Retry the read before relying on the totals.
Create, duplicate and restore check positions in the destination column only.
A failed read or unsafe position stops the write. Two concurrent additions
can share a position and retain key order on the board. A refresh picks up
inserts above the last key or behind the cursor.

Run `npm test -- tasks-board-pages.contract.test.ts` to check a board larger
than the database response limit, access denials and interrupted reads.

## Overdue digest

The [digest route](../../../../supabase/functions/server/tasks-digest-routes.ts)
uses the existing scheduled or administrator access check. One central email
includes every titled task with an ID and a due date before today in Johannesburg,
including unassigned and waiting tasks. Completed and archived work is omitted.
A legacy `dueDate` is used when `due_date` is absent.

The [reader](../../../../supabase/functions/server/repositories/task-pages.ts)
takes a count and last key in one request. It reads seven fields plus the key
in ascending pages of at most 200, stopping at that last key. A shorter database
page does not end the read early. An error, repeated key or count mismatch
stops the send. Inserts above the boundary or behind the cursor wait for the
next run. Concurrent edits or replacements that preserve the count can still
appear across pages. The final email grows with the number of overdue tasks.

The [delivery record](../../../../supabase/functions/server/repositories/task-digest-repository.ts)
reserves one attempt after the email is ready. A failed page or rendering error
can be retried before that point. Only a confirmed provider response updates
`tasks_digest:last_sent`. An explicit repeat can replace a confirmed send.
A pending attempt blocks automatic and forced retries for the same business day.

If a run returns `delivery_unconfirmed`, check the authenticated
`GET /tasks-digest/status` response. Match `pendingAttemptId` to the email
history batch `tasks_digest:<attempt ID>` and check provider acceptance.
A missing receipt cannot prove that a message failed. Avoid another send
until the outcome is known. A new Johannesburg day can run independently.
Before reverting, reconcile any pending send because the previous route
only checked the last successful receipt.

Run the contract tests with a simulated transport and mail provider.

```sh
npm test -- src/supabase/functions/server/__tests__/tasks-digest.contract.test.ts
```

## Client links

A task made from a client's note, or from a client's Ask Vasco request, is
linked to that client when it is made, and a copy keeps the client of the task
it copies. If the link fails the task is still
made, and the failure is logged. Otherwise, save the task, then choose
**Link client**. Search by name or client number. Anyone on the client list can
be linked, also before their application is approved, except someone who is
closed, suspended or declined.
Open the linked name in a new tab to keep any task draft. On a client record,
the Notes tab lists the 50 most recently linked, non-archived tasks. Select a
task to return to its full page.

Staff need access to both To-Do and Client Management and permission to view
the specific client. Changing a link also requires To-Do edit access. The
task must be open, outside review and not a template. Confirm replacements
and removals. If another editor changed the link, check the refreshed record
before retrying. Neither action deletes a client or a task.

[The server](../../../../supabase/functions/server/task-client-routes.ts)
checks the current client record on every lookup and before saving a link.
The task history records the change without a client name or number.
The board names the linked client on each card, through `/board-clients`, only
for staff with the same access; the card links to the client and shows nothing
else from the profile. It names up to 500 linked tasks, newest link first, and
reads again when a task is added or removed, when you change a link, and every
minute while the board is open, so a link someone else changed shows too. The operating
manual and agent briefs do not gain access to the linked profile. Keep
sensitive details out of shared task titles and updates.

## Updates and history

Only staff with To-Do view access can read [task activity](../../../../supabase/functions/server/task-comments-routes.ts).
Staff with edit access can post updates of 1 to 5,000 characters after saving the task.
The server verifies the author. The database supplies the timestamp and appends each
update separately, without changing the task version used by agent runs.
A new update also resurfaces the task in personal alerts.

The database records creation, status, assignment, follow-up and detail changes from
rollout onwards. A single save can change several fields. The history describes what
changed without copying task contents or client identifiers into the event text.
The staff editor is recorded for that version only. Automatic changes may have no
named staff member. There is no edit or delete action for posted updates.

Older comments stay in the original array at `task_comments:<taskId>`. They are
read alongside the new entries and marked as unverified. New activity uses both
the task ID and its creation time, so reusing an ID does not inherit that history.
Run `scripts/ops/check-task-activity.sql` as one transaction to verify permissions,
attribution and isolation. It rolls back all test rows.

## Checklists

The [admin routes](../../../../supabase/functions/server/tasks-checklist-routes.ts)
and [issue automation](../../../../supabase/functions/server/quality-issues-automation.ts)
use the same [checklist repository](../../../../supabase/functions/server/repositories/task-checklist-repository.ts).
The key is `task_checklist:<taskId>`. A missing row returns an empty
array. Saving replaces the entire array in display order. The admin screen
sends the list it was showing (`base`): if a colleague or an agent has changed
it since, nothing is saved, the route answers 409 and the screen reads the list
again. The check and the save are one database call (`save_task_checklist`),
which also records who ticked each step and when (`done_by`, `done_at`, and an
agent's connection in `done_by_id`). A request cannot set those. Agents tick steps with `tick_step`
([agent tasks](../../../../../docs/runbooks/agent-tasks.md)). Issue automation
and a new task's first steps are written directly. A failed read or write returns
an error to the route and must never be presented as a successful save.

The admin route accepts up to 100 entries. Each has a non-empty ID and 1 to
500 characters of text. Completion defaults to false. Pass through additional
fields on existing items when changing order or toggling a checkbox.

Issue Manager creates steps with IDs derived from the task ID and step number.
Refreshing a linked automated task regenerates its checklist, including
resetting completion. Do not rely on manual edits surviving that refresh.
The task write and checklist write are separate. A failed checklist write
propagates to the automation caller after the task has already been written.
The [automation tests](../../../../supabase/functions/server/__tests__/quality-issues-automation.test.ts)
cover creation and refresh.

The board read adds `checklist_progress` (ticked and total steps) to each task
that is not archived and has steps, never the steps themselves. It reads the
checklists in batches of 200 keys. If they cannot be read the board loads
without counts. Ticking a step updates the card's count without reading the
board again.

## When a task is deleted

The [task route](../../../../supabase/functions/server/tasks-routes.ts)
removes the task first. If this fails, both related records are left alone.
After success it attempts checklist and legacy comment cleanup independently.
A cleanup failure produces a warning and can leave that related record
behind. The deletion still returns success. Archiving retains both records.
The append-only activity ledger survives deletion. Its entries are no longer
available through the task page.

The [route tests](../../../../supabase/functions/server/__tests__/task-details-routes.contract.test.ts)
cover access, list order, task isolation and each failure path.

## Editing a task

[TaskPage](components/TaskPage.tsx) keeps the form and draft ID stable while
the same task is selected. A different task gets a fresh editor. The board
checks create permission before opening a draft. Editing a saved task needs
edit permission. The server still enforces admin access independently.

[Comments](hooks/useTaskComments.ts) and [checklists](hooks/useTaskChecklist.ts)
use separate per-task queries through the [task API](api.ts). Both opt out
of browser persistence. Do not enable writes over a failed or incomplete
load. Retry first. Draft steps stay in the form until creation. The server
inserts the new task and any steps together. A duplicate key writes neither
row. Saved checklists still require edit access. A failed update keeps the draft. A
failed checklist save restores the last confirmed order and completion.

[Files](hooks/useTaskAttachments.ts) are listed in `task_attachments:<taskId>`
and kept in a private storage bucket
([server](../../../../supabase/functions/server/task-files.ts)). Adding and
deleting are one database call each (`add_task_file`, `remove_task_file`), so
two files added at the same moment are both kept. `uploadedBy` says who added a
file; the database writes an agent's name itself. Links are made when the list
is read and work for a day. Deleting needs edit access.

Read `userName` as a fallback on older records. Keep detail actions on non-submit buttons
so a comment or attachment change cannot submit the whole task form.
The [page tests](components/__tests__/TaskPage.test.tsx) exercise these
boundaries, including a task switch during a slow read and a pending save.

## Start and resume

Start opens the work area from the board or a saved task. The To-Do edit
permission is checked on the server. The start operation locks the current
task and checks its creation and update timestamps before moving it into
progress. Opening a started card resumes the work without writing.
Neither action performs a procedure or delegates it to an agent.

After a release, run `scripts/ops/check-start-task-work.sql` in one transaction.
It exercises stale cards, repeated starts and closed tasks with
disposable rows and rolls back.

## The board

The board has three columns: To do, Review and Completed. The stored statuses
did not change. To do holds a task that is not started (`new`), started
(`in_progress`) or waiting (`waiting_client`, `waiting_provider`, `blocked`);
the card says which. Review holds `awaiting_approval`. The columns are named
in [taskReview.ts](taskReview.ts).

Drag a card within its column to reorder it. Drag it from To do to Review to
send it for review, or from Completed back to To do to reopen it. A card in
Review opens instead of moving: it is approved or sent back there. Nothing
moves straight to Completed. Dragging is off while a filter picks cards, such
as Overdue or a waiting state, because a partial column cannot be reordered.

A card shows, top to bottom: where it stands (the priority and any waiting
state in To do; who is to review it in Review; who approved it, and when, in
Completed), the title, the linked client and where the task came from (such as
"From an email, 7 Dec", from [taskOrigin.ts](taskOrigin.ts)), then the owner's
initials, the due date and how late it is, the checklist count and the next
step. In Review and Completed the line also says who did the work. The
description stays on the task page.

While an agent has the card, the first line says so instead: "With Claude",
"Claude working · since 11:05" or "Claude needs help", and the card has no Start
or Send for review button (the menu keeps the second). A waiting card shows
what it waits for. On the open card, the full checklist starts open, so the
agent's ticks can be seen. The board read adds this as `agent`, from
`board_task_agents()`, and loads without it if that read fails.

## Waiting

Use Set follow-up on a saved open task in To do. Keep the original deadline
and choose a follow-up day in Johannesburg. A blocked task also needs a
reason. Follow-ups due includes today and earlier. Ask Vasco can list due
follow-ups for the team or for staff in any of the three roles. Waiting does
not send a message to the client or provider.

## Review

Every task reaches Completed through Review. Send for review asks what was
done; the note is kept on the task (`waiting_reason`, up to 500 characters)
and stays after approval. The reviewer is the saved one, else whoever assigned
the task, else the person sending it: self-assigned work is self-approved.
The server chooses, in [task-transitions.ts](../../../../supabase/functions/server/task-transitions.ts),
and the dialog shows its choice. The reviewer is emailed, unless they sent it
themselves ([the review email](../../../../../docs/runbooks/agent-tasks.md#the-review-email)).

The reviewer, or any super admin, approves it or sends it back. Sending back
needs a note of what still needs doing, saved as an update on the task, and
returns the task to To do as started. Anyone else with edit access can take
it back to To do, including if the reviewer has left. Approval waits until
the page has no unsaved edits. This is an internal task decision. It cannot
authorise a client transaction.

One task skips Review: a compliance alert closes itself once its item is dealt
with in Compliance, where that decision is recorded.

Reopening a completed task clears its approval, the note and its completion
time. A task archived straight from Completed can be restored straight to
Completed; any other archived task returns to To do. Restoring it to To do,
or archiving unfinished work, clears the completion time, so a task once
completed cannot return to Completed later without a new review. Only the
server records a completion time.

## Give a card to an agent

[TaskAgent](components/TaskAgent.tsx) gives an open card to one agent, a
connected one or Vasco, shows how far it is and takes it back. It says how often each agent runs and when
it last checked its tasks, from `task_agent_card()`. Vasco has a fixed id
(`VASCO_AGENT_ID`) and no schedule: the server starts it when the card is given,
answered or sent back with a note, and its draft arrives as an update. The owner of the task stays
its owner: the agent's part is its own row (`task_agent_work`), and database
triggers keep it in step with the card, whichever screen changes it. What the
agent can read and write, and how to check it, is in the
[agent tasks runbook](../../../../../docs/runbooks/agent-tasks.md).

## Renewals

To-Do has no Renewals tab. The owner took it out on 2026-12-20: policy
anniversaries are on the Calendar. The tasks the scan made stay on the board,
tagged `renewal` and linked to their client. Its markers
(`renewal-alert:<policyId>:<YYYY-MM-DD>`) are left in the KV store and nothing
reads them. Product management's old `docai=renewals` link opens the Calendar.
