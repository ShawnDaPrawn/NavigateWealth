import { getTaskDirectory } from './task-directory.ts';
import { isWaiting, type KvTask } from './tasks-types.ts';
import type { TaskUpdate } from './tasks-validation.ts';

export const noApproval = { approved_at: null, approved_by: null };
export const noWait = { follow_up_date: null, waiting_reason: null };
const approval = 'awaiting_approval';

// Only PATCH has an expected version and the information needed to schedule a wait.
// A metadata-only edit must not re-request approval or require a new follow-up date.
export async function transition(
  task: KvTask,
  input: TaskUpdate,
  actor: string,
  now: string,
): Promise<{ fields: Partial<KvTask> } | { error: string; status: 400 | 403 | 409 }> {
  const next = input.status ?? task.status;
  const entering = next !== task.status;
  const schedule = input.follow_up_date !== undefined || input.waiting_reason !== undefined;
  if (!isWaiting(task.status) && !isWaiting(next)) {
    if (schedule)
      return { status: 400, error: 'Choose a waiting status before setting a follow-up.' };
    const revised =
      task.approved_by &&
      Object.keys(input).some(
        (key) =>
          !['expected_updated_at', 'sort_order', 'status'].includes(key) &&
          JSON.stringify(input[key as keyof TaskUpdate]) !==
            JSON.stringify(task[key as keyof KvTask]),
      );
    return {
      fields: revised || (entering && (next === 'new' || next === 'in_progress')) ? noApproval : {},
    };
  }
  if (
    task.is_template ||
    input.is_template ||
    task.status === 'completed' ||
    task.status === 'archived'
  ) {
    return { status: 400, error: 'Follow-ups require an open task.' };
  }
  const reviewer = task.reviewer_id;
  if (
    (task.status === approval || next === approval) &&
    input.reviewer_id !== undefined &&
    input.reviewer_id !== reviewer
  ) {
    return { status: 400, error: 'Choose and save the reviewer before requesting approval.' };
  }
  if (input.completed_at) return { status: 400, error: 'Completion is recorded by the server.' };
  if (!entering && !schedule) return { fields: {} };
  if (task.updated_at !== input.expected_updated_at) {
    return { status: 409, error: 'Refresh this task before changing its follow-up.' };
  }
  if (next === 'in_progress') return { fields: { ...noWait, completed_at: null } };
  const deciding = task.status === approval && next === 'completed';
  if (deciding) {
    if (reviewer !== actor)
      return { status: 403, error: 'Only the saved reviewer can approve this task.' };
    if (Object.keys(input).some((key) => key !== 'status' && key !== 'expected_updated_at')) {
      return { status: 400, error: 'Save edits separately before approving the task.' };
    }
  }
  if (deciding || (entering && next === approval)) {
    if (!reviewer || (!deciding && actor === reviewer)) {
      return { status: 400, error: 'Save a different reviewer before requesting approval.' };
    }
    const { people } = await getTaskDirectory(actor);
    if (!people.some((person) => person.id === reviewer && person.canReview !== false)) {
      return { status: 403, error: 'This reviewer cannot approve tasks.' };
    }
    if (deciding)
      return { fields: { ...noWait, completed_at: now, approved_by: actor, approved_at: now } };
  }
  if (!isWaiting(next) || (task.status === approval && entering)) {
    return { status: 400, error: 'Resume the task before changing its status.' };
  }
  const day =
    input.follow_up_date === undefined && !entering ? task.follow_up_date : input.follow_up_date;
  const reason =
    input.waiting_reason === undefined && !entering ? task.waiting_reason : input.waiting_reason;
  // SAST is UTC+2 year-round. Compare calendar dates, independent of host locale.
  const today = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (!day || day < today) {
    return { status: 400, error: 'Choose today or a later follow-up date.' };
  }
  if (next === 'blocked' && !reason)
    return { status: 400, error: 'Explain what is blocking this task.' };
  return {
    fields: {
      ...noApproval,
      completed_at: null,
      follow_up_date: day,
      waiting_reason: reason || null,
    },
  };
}
