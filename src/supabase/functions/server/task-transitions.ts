import { getTaskDirectory } from './task-directory.ts';
import { isWaiting, type KvTask } from './tasks-types.ts';
import type { TaskUpdate } from './tasks-validation.ts';

export const noApproval = { approved_at: null, approved_by: null };
export const noWait = { follow_up_date: null, waiting_reason: null };
const approval = 'awaiting_approval';

/** SAST is UTC+2 year-round. Compare calendar dates, independent of host locale. */
const today = () => new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);

// Only PATCH has an expected version and the information needed to schedule a wait.
// A metadata-only edit must not re-request approval or require a new follow-up date.
//
// The board's three columns: To do (new, in_progress and the three waiting
// states), Review (awaiting_approval) and Completed. A task reaches Completed
// only from Review, approved by its reviewer or a super admin. Its reviewer is
// the saved one, else whoever assigned it, else whoever sent it for review.
export async function transition(
  task: KvTask,
  input: TaskUpdate,
  actor: string,
  now: string,
  superAdmin = false,
): Promise<{ fields: Partial<KvTask> } | { error: string; status: 400 | 403 | 409 }> {
  const next = input.status ?? task.status;
  const entering = next !== task.status;
  const schedule = input.follow_up_date !== undefined || input.waiting_reason !== undefined;
  // A task archived after it was completed may be restored to Completed.
  const restoring = task.status === 'archived' && !!task.completed_at;
  if (input.completed_at) return { status: 400, error: 'Completion is recorded by the server.' };
  if (entering && next === 'completed' && task.status !== approval && !restoring) {
    return { status: 400, error: 'Send this task for review first.' };
  }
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
    // Reopening a completed task clears its approval, its review note and its
    // completion, so it cannot be restored to Completed without a new review.
    if (entering && (next === 'new' || next === 'in_progress'))
      return { fields: { ...noApproval, ...noWait, completed_at: null } };
    // Only work archived straight from Completed keeps its completion time.
    if (entering && next === 'archived' && task.status !== 'completed')
      return { fields: { ...(revised ? noApproval : {}), completed_at: null } };
    return { fields: revised ? noApproval : {} };
  }
  if (
    task.is_template ||
    input.is_template ||
    task.status === 'completed' ||
    task.status === 'archived'
  ) {
    return { status: 400, error: 'Only an open task can wait or go for review.' };
  }
  const reviewer = task.reviewer_id ?? null;
  if (
    (task.status === approval || next === approval) &&
    input.reviewer_id !== undefined &&
    input.reviewer_id !== reviewer
  ) {
    return { status: 400, error: 'Save the reviewer before sending the task for review.' };
  }
  if (!entering && !schedule) return { fields: {} };
  if (task.updated_at !== input.expected_updated_at) {
    return { status: 409, error: 'Refresh this task before changing its status.' };
  }
  if (next === 'in_progress') return { fields: { ...noWait, completed_at: null } };

  const day =
    input.follow_up_date === undefined && !entering ? task.follow_up_date : input.follow_up_date;
  const reason =
    input.waiting_reason === undefined && !entering ? task.waiting_reason : input.waiting_reason;
  if (day && day < today()) {
    return { status: 400, error: 'Choose today or a later follow-up date.' };
  }

  if (task.status === approval && next === 'completed') {
    if (reviewer !== actor && !superAdmin)
      return { status: 403, error: 'Only the reviewer or a super admin can approve this task.' };
    if (Object.keys(input).some((key) => key !== 'status' && key !== 'expected_updated_at')) {
      return { status: 400, error: 'Save edits separately before approving the task.' };
    }
    if (!superAdmin && !(await reviews(actor, actor))) {
      return { status: 403, error: 'This reviewer cannot approve tasks.' };
    }
    // The note of what was done stays with the completed task.
    return {
      fields: { follow_up_date: null, completed_at: now, approved_by: actor, approved_at: now },
    };
  }

  if (entering && next === approval) {
    let chosen = reviewer;
    if (chosen) {
      if (!(await reviews(chosen, actor)))
        return { status: 403, error: 'This reviewer cannot approve tasks.' };
    } else {
      chosen =
        task.assigned_by && (await reviews(task.assigned_by, actor)) ? task.assigned_by : actor;
    }
    return {
      fields: {
        ...noApproval,
        completed_at: null,
        reviewer_id: chosen,
        follow_up_date: day || null,
        waiting_reason: reason || null,
      },
    };
  }

  // A task in review keeps its reviewer; its note and follow-up can still change.
  if (task.status === approval && next === approval) {
    return { fields: { follow_up_date: day || null, waiting_reason: reason || null } };
  }
  if (!isWaiting(next) || task.status === approval) {
    return { status: 400, error: 'Resume the task before changing its status.' };
  }
  if (!day) return { status: 400, error: 'Choose today or a later follow-up date.' };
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

/** Whether a member of staff may approve tasks, read from the To-Do directory. */
async function reviews(person: string, actor: string) {
  const { people } = await getTaskDirectory(actor);
  return people.some((member) => member.id === person && member.canReview !== false);
}
