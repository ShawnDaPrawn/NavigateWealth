/**
 * A submission and the task that handles it.
 *
 * One submission makes at most one task. From then on the task decides where the
 * submission is: nothing is copied back, so whatever moves the card (a person, an
 * agent, an approval, a deletion) moves the submission with it, and the client
 * reads the same status in the portal.
 *
 * Change requests from the portal and hand-offs from Ask Vasco on the website
 * make their own task. Everything else waits for someone to press Make a task.
 */
import { linkNewTask } from './repositories/task-activity.ts';
import {
  submissionRows,
  type Submission,
  type SubmissionStatus,
} from './repositories/submissions-repository.ts';
import { tasks, type StoredTask } from './repositories/tasks-repository.ts';
import { workingDaysAfter } from './office-time.ts';
import { stableUuid } from './stable-uuid.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { taskText } from './submission-task-text.ts';
import { submissionsService } from './submissions-service.ts';
import { adviserOwner, assignmentChange, defaultOwner, unassigned } from './task-assignments.ts';
import { clientByEmail } from './task-client.ts';
import type { KvTask } from './tasks-types.ts';

const log = createModuleLogger('submission-tasks');

/** `created_by` on a task a submission made by itself. */
export const SUBMISSION_TASK_AUTHOR = 'submissions';

/** Working days to reply. Ask Vasco tells the visitor someone will be in touch within a day. */
const DAYS_TO_REPLY = 2;
const DAYS_TO_REPLY_HAND_OFF = 1;

/** Every key of a read goes into its address, so a long list is read in parts. */
const READ_AT_ONCE = 100;

/** A submission as staff see it: where its task is, instead of the ID it is stored with. */
export interface FollowedSubmission extends Omit<Submission, 'taskId'> {
  task?: { id: string; status: string };
}

/**
 * Where the task has got the submission. A task archived before it was finished
 * closes the submission without completing it.
 */
function statusFrom(task: StoredTask): SubmissionStatus {
  if (task.status === 'completed') return 'completed';
  if (task.status === 'archived') return task.completed_at ? 'completed' : 'archived';
  return task.status === 'new' ? 'new' : 'pending';
}

/** A task that was deleted leaves its submission as it was before, waiting for one. */
export async function followTasks(rows: Submission[]): Promise<FollowedSubmission[]> {
  const ids = [...new Set(rows.flatMap(({ taskId }) => taskId ?? []))];
  const found = new Map<string, StoredTask>();
  for (let i = 0; i < ids.length; i += READ_AT_ONCE) {
    for (const task of await tasks.getMany(ids.slice(i, i + READ_AT_ONCE)))
      if (task?.id) found.set(task.id, task);
  }
  return rows.map(({ taskId, ...row }) => {
    const task = taskId ? found.get(taskId) : undefined;
    if (!task) return row;
    return { ...row, status: statusFrom(task), task: { id: task.id!, status: task.status ?? '' } };
  });
}

/** Every submission, newest first. */
export async function listSubmissions(
  filters: { type?: Submission['type']; status?: SubmissionStatus } = {},
): Promise<FollowedSubmission[]> {
  const rows = (await submissionRows.listAll('Submissions inbox')).filter(
    (row) => row && (!filters.type || row.type === filters.type),
  );
  return (await followTasks(rows))
    .filter(({ status }) => !filters.status || status === filters.status)
    .sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt));
}

export async function openSubmission(id: string): Promise<FollowedSubmission | null> {
  const row = await submissionRows.get(id);
  return row ? (await followTasks([row]))[0] : null;
}

/** A card with no client or no owner is still a card, so a lookup that fails never stops it. */
async function orNull<T>(what: string, find: () => Promise<T | null>): Promise<T | null> {
  try {
    return await find();
  } catch (error) {
    log.warn('A task was made from a submission without its ' + what, {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/** The client: known when they were signed in, else whoever the address belongs to. */
async function clientOf({ sourceChannel, payload, submitterEmail }: Submission) {
  if (sourceChannel === 'client_portal') {
    const id = payload.clientId ?? payload.userId;
    if (typeof id === 'string' && id) return id;
  }
  return submitterEmail ? ((await clientByEmail(submitterEmail))?.id ?? null) : null;
}

/** Whoever makes the task has it. One that makes itself goes to the client's adviser. */
async function ownerOf(maker: string | undefined, clientId: string | null, at: string) {
  if (maker) {
    const change = await assignmentChange({ assignee_id: await defaultOwner(maker) }, maker, at);
    return 'fields' in change ? change.fields : unassigned;
  }
  const adviser = clientId && (await orNull('adviser', () => adviserOwner(clientId)));
  if (!adviser) return unassigned;
  return { ...unassigned, assignee_id: adviser.id, assignee_initials: adviser.initials };
}

/**
 * Make the submission's task, or find the one it has. The task's ID comes from
 * the submission's, so two people pressing at once share one task.
 */
export async function makeTask(
  submission: Submission,
  maker?: string,
): Promise<{ id: string; made: boolean }> {
  if (submission.taskId && (await tasks.get(submission.taskId)))
    return { id: submission.taskId, made: false };
  const id = await stableUuid('submission:' + submission.id);
  const now = new Date();
  const at = now.toISOString();
  const handOff = submission.sourceChannel === 'ask_vasco';
  const clientId = await orNull('client', () => clientOf(submission));
  const author = maker ?? SUBMISSION_TASK_AUTHOR;
  const task: KvTask = {
    id,
    ...taskText(submission),
    status: 'new',
    priority: handOff ? 'high' : 'medium',
    reminder_frequency: null,
    last_reminder_sent: null,
    is_template: false,
    due_date: workingDaysAfter(now, handOff ? DAYS_TO_REPLY_HAND_OFF : DAYS_TO_REPLY),
    ...(await ownerOf(maker, clientId, at)),
    tags: [],
    category: 'client',
    created_by: author,
    source: { kind: 'submission', ref: submission.id },
    created_at: at,
    updated_at: at,
    completed_at: null,
    // Near the top of To do, where the office sees it.
    sort_order: 0,
  };
  const made = await tasks.putIfAbsent(id, { ...task });
  if (submission.taskId !== id)
    await submissionsService.update(submission.id, { taskId: id }, maker);
  if (made && clientId) await linkNewTask(id, at, author, clientId);
  return { id, made };
}

/** For a submission that makes its own task. If that fails it waits like any other. */
export async function makeOwnTask(submission: Submission): Promise<void> {
  try {
    await makeTask(submission);
  } catch (error) {
    log.error('A submission could not make its own task', {
      submissionId: submission.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
