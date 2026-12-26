/**
 * A submission and the task that handles it.
 *
 * One submission makes at most one task. From then on the task decides where the
 * submission is: nothing is copied back, so whatever moves the card (a person, an
 * agent, an approval, a deletion) moves the submission with it, and the client
 * reads the same status in the portal.
 *
 * Change requests from the portal and hand-offs from Ask Vasco on the website
 * make their own task. Everything else waits for someone to press Make a task, or
 * for an agent switched on for it (`vault-submissions.ts`).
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
import { submissionClientId } from './submission-client.ts';
import { taskText } from './submission-task-text.ts';
import { submissionsService } from './submissions-service.ts';
import { adviserOwner, assignmentChange, defaultOwner, unassigned } from './task-assignments.ts';
import { automaticAuthor, taskSource } from './task-source.ts';
import type { KvTask } from './tasks-types.ts';

const log = createModuleLogger('submission-tasks');

/** `created_by` on a task a submission made by itself. */
export const SUBMISSION_TASK_AUTHOR = 'submissions';

/** Working days to reply. Ask Vasco tells the visitor someone will be in touch within a day. */
const DAYS_TO_REPLY = 2;
const DAYS_TO_REPLY_HAND_OFF = 1;

/** Every key of a read goes into its address, so a long list is read in parts. */
const READ_AT_ONCE = 100;

/** Where a submission's task is, and who has it. People are IDs: `submission-inbox.ts` names them. */
export interface FollowedTask {
  id: string;
  status: string;
  madeAt?: string;
  /** Left out for a task that made itself. */
  madeBy?: string;
  /** The agent that made it, by the name it had then. */
  madeByAgent?: string;
  ownerId?: string;
  reviewerId?: string;
  completedAt?: string;
}

/** Who makes a task: a member of staff, or an outside agent with the name it is connected under. */
export interface TaskMaker {
  id: string;
  agent?: string;
}

/** A submission as staff see it: its task, instead of the ID it is stored with. */
export interface FollowedSubmission extends Omit<Submission, 'taskId' | 'clientId'> {
  task?: FollowedTask;
}

/** A sign-up is stored with the submissions, but it is handled in Applications. */
export const isSignUp = ({ type }: Pick<Submission, 'type'>) => type === 'client_signup';

/**
 * Where the task has got the submission. A task archived before it was finished
 * closes the submission without completing it.
 */
function statusFrom(task: StoredTask): SubmissionStatus {
  if (task.status === 'completed') return 'completed';
  if (task.status === 'archived') return task.completed_at ? 'completed' : 'archived';
  return task.status === 'new' ? 'new' : 'pending';
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

function followed(id: string, task: StoredTask): FollowedTask {
  const maker = text(task.created_by);
  return {
    id,
    status: task.status ?? '',
    madeAt: text(task.created_at),
    madeBy: maker && automaticAuthor(maker) ? undefined : maker,
    madeByAgent: taskSource(task).agent,
    ownerId: text(task.assignee_id),
    reviewerId: text(task.reviewer_id),
    completedAt: text(task.completed_at),
  };
}

/** The tasks these submissions have, by ID. One that was deleted is not here. */
export async function tasksOf(rows: Submission[]): Promise<Map<string, StoredTask>> {
  const ids = [...new Set(rows.flatMap(({ taskId }) => taskId ?? []))];
  const found = new Map<string, StoredTask>();
  for (let i = 0; i < ids.length; i += READ_AT_ONCE) {
    for (const task of await tasks.getMany(ids.slice(i, i + READ_AT_ONCE)))
      if (task?.id) found.set(task.id, task);
  }
  return found;
}

/** A task that was deleted leaves its submission as it was before, waiting for one. */
export async function followTasks(rows: Submission[]): Promise<FollowedSubmission[]> {
  const found = await tasksOf(rows);
  return rows.map(({ taskId, clientId: _chosen, ...row }) => {
    const task = taskId ? found.get(taskId) : undefined;
    if (!task) return row;
    return { ...row, status: statusFrom(task), task: followed(taskId!, task) };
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

/**
 * A member of staff who makes the task has it. One that made itself, or that an
 * agent made, goes to the client's adviser.
 */
async function ownerOf(maker: TaskMaker | undefined, clientId: string | null, at: string) {
  if (maker && !maker.agent) {
    const { id } = maker;
    const change = await assignmentChange({ assignee_id: await defaultOwner(id) }, id, at);
    return 'fields' in change ? change.fields : unassigned;
  }
  const adviser = clientId && (await orNull('adviser', () => adviserOwner(clientId)));
  if (!adviser) return unassigned;
  return { ...unassigned, assignee_id: adviser.id, assignee_initials: adviser.initials };
}

/** The task for a submission, not saved yet, and who it is about. Its ID comes from the submission's. */
export async function newTask(submission: Submission, maker?: TaskMaker) {
  const id = await stableUuid('submission:' + submission.id);
  const now = new Date();
  const at = now.toISOString();
  const handOff = submission.sourceChannel === 'ask_vasco';
  const clientId = await orNull('client', () => submissionClientId(submission));
  const author = maker?.id ?? SUBMISSION_TASK_AUTHOR;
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
    source: {
      kind: 'submission',
      ref: submission.id,
      ...(maker?.agent && { agent: maker.agent }),
    },
    created_at: at,
    updated_at: at,
    completed_at: null,
    // Near the top of To do, where the office sees it.
    sort_order: 0,
  };
  return { task, author, clientId };
}

/**
 * Make the submission's task, or find the one it has: two people pressing at
 * once share one. `save` says whether it saved the card, or found one with its ID.
 */
export async function makeTask(
  submission: Submission,
  maker?: TaskMaker,
  save = (task: KvTask) => tasks.putIfAbsent(task.id, { ...task }),
): Promise<{ id: string; made: boolean }> {
  if (submission.taskId && (await tasks.get(submission.taskId)))
    return { id: submission.taskId, made: false };
  const { task, author, clientId } = await newTask(submission, maker);
  const { id, created_at: at } = task;
  const made = await save(task);
  // From this save on, the client is changed on the task. One that was chosen
  // before it is in the row, so always save, even when the ID is the same.
  const saved = await submissionsService.update(submission.id, { taskId: id }, maker?.id);
  const linkTo = saved.clientId === undefined ? clientId : await submissionClientId(saved);
  if (made && linkTo) await linkNewTask(id, at, author, linkTo);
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
