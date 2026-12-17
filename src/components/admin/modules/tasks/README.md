# Tasks

Keep the board, archive and task page on the same task ID. An issue that
recurs can reopen an archived task. Deleting one has different consequences.

## People and workload

Choose one owner, up to 20 collaborators and one reviewer from Personnel.
Each person has one role per task. Only active staff with To-Do access appear.
A change in Personnel never silently removes someone from an existing task.
Unassigned includes older tasks identified only by initials. Duplicating a
task starts with no assignments. The server records who assigned each role and
rejects a stale edit. Reopen a task after a conflict to see the saved version.

My tasks includes any of the three roles. Delegated by me shows work whose
current owner was assigned by you to someone else. Workload counts open
tasks by owner. These are views of the shared staff board. They do not grant
or restrict access. The To-Do module permissions control access.

The open board checks for changes every minute while visible. Task alerts
run inside To-Do. They do not send emails or change the central digest.

## Board reads

After the staff access check, the [task routes](../../../../supabase/functions/server/tasks-routes.ts)
use the same counted pages as the digest. The board still returns the full
list of titled tasks, including archived records and assignment details.
Statistics read only IDs and statuses. They include tasks with an ID even
when the title is missing. The total excludes archived tasks.

The dashboard's `/due-today` list shows up to ten open tasks by due date and
priority, including future work. Calendar requests send the selected local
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

Save the task, then choose **Link client**. Search by name or client number.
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
The board, operating manual and agent briefs do not gain access to the
linked profile. Keep sensitive details out of shared task titles and updates.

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
array. Saving replaces the entire array in display order. The last successful
write wins, including a save of an empty array. A failed read or write returns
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

Read `userName` as a fallback on older records. Keep detail actions on non-submit buttons
so a comment or attachment change cannot submit the whole task form.
The [page tests](components/__tests__/TaskPage.test.tsx) exercise these
boundaries, including a task switch during a slow read and a pending save.

## Start and resume

Start opens the work area from the board or a saved task. The To-Do edit
permission is checked on the server. The start operation locks the current
task and checks its creation and update timestamps before moving it into
progress. It leaves live delegations alone because agent access is tied
to the saved task timestamp. Resume opens existing work without writing.
Neither action performs a procedure or delegates it to an agent.

After a release, run `scripts/ops/check-start-task-work.sql` in one transaction.
It exercises stale cards, repeated starts, agent work and closed tasks with
disposable rows and rolls back.

## Waiting and review

Use Set follow-up on a saved open task. Keep the original deadline and
choose a follow-up day in Johannesburg. A blocked task also needs a reason.
Follow-ups due includes today and earlier. Ask Vasco can list due follow-ups
for the team or for staff in any of the three roles. Waiting does not send
a message to the client or provider.

Save a different reviewer with To-Do edit access before requesting approval.
Only that reviewer can approve and complete the requested review. An editor
can withdraw a request to resume work, including if the reviewer has left.
This is an internal task decision. It cannot authorise a client transaction.
An assignment alone does not require every task to go through review.

Waiting pauses Start and prevents agent pickup or completion. Resuming does
not renew an old agent's permission. Check the run before delegating again.
The rollback check in `scripts/ops/check-start-task-work.sql` covers all
four waiting states with an existing agent run.

## Renewals

To-Do › Renewals (`?tab=renewals`, `components/RenewalAlertScanner.tsx`) turns
policy anniversaries into tasks. It moved here from Product management's
Document AI tab, whose scan called a route that did not exist; the route is
`POST /tasks/renewal-alerts/scan` (`tasks-renewal-alerts-routes.ts`).

- **What is due.** Every active policy with an inception date, read the same
  way as the calendar's renewals (`collectPolicyRenewals` in
  `integrations-policy-renewals.ts`). Its next anniversary is on or after
  today; 29 February falls on 28 February in other years.
- **Preview, then create** (Guidelines §14.1). A dry run lists the policies
  in the window, soonest first, with the client's name. Creating makes one
  task per policy: "Policy renewal: <provider> <product>", due on the
  anniversary, tagged `renewal`, unassigned, priority by how close it is (a
  week or less critical, two weeks high, a month medium), and linked to the
  client. The title and description leave out the client and the policy
  number (see Client links); a task whose link cannot be made is withdrawn,
  and the next scan makes it again.
- **Never twice.** A marker per policy and anniversary
  (`renewal-alert:<policyId>:<YYYY-MM-DD>`, `renewal-alert-repository.ts`) is
  claimed before the task is written, so a second scan, or two at once, makes
  no second task. Deleting the task does not clear the marker.
- **Who.** The tab and the route need the To-Do create permission and Clients
  access, because the scan lists clients by name. It reads every client's
  policies, so it runs when someone starts it, never on a timer.
