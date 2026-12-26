/**
 * The board's three columns and the review rules.
 *
 * The stored statuses are unchanged: To do holds a task that is new, started
 * or waiting; Review holds `awaiting_approval`; Completed holds `completed`.
 * Who approves mirrors `task-transitions.ts` on the server.
 */
import { VASCO_AGENT_ID } from '../../../../shared/task-agents';
import { STATUS_DISPLAY_LABELS } from './constants';
import type { Task, TaskComment, TaskPerson, TaskStatus } from './types';

export const BOARD_COLUMNS = ['todo', 'review', 'completed'] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

export const COLUMN_LABELS: Record<BoardColumn, string> = {
  todo: 'To do',
  review: 'Review',
  completed: 'Completed',
};

export function isBoardColumn(value: string): value is BoardColumn {
  return (BOARD_COLUMNS as readonly string[]).includes(value);
}

export function columnOf(status: TaskStatus): BoardColumn | null {
  if (status === 'archived') return null;
  if (status === 'awaiting_approval') return 'review';
  if (status === 'completed') return 'completed';
  return 'todo';
}

/** Where a task stands, as the task page reads it: "To do · Started". */
export function statusLine(status: TaskStatus) {
  const column = columnOf(status);
  if (!column) return STATUS_DISPLAY_LABELS[status];
  if (column !== 'todo') return COLUMN_LABELS[column];
  return COLUMN_LABELS.todo + ' · ' + STATUS_DISPLAY_LABELS[status];
}

/** What an agent is doing with a card it has now: "Claude working". */
export function agentLine(agent: Task['agent']): string | undefined {
  if (agent?.state === 'help') return `${agent.name} needs help`;
  if (agent?.state === 'given') return `With ${agent.name}`;
  if (agent?.state === 'working') return `${agent.name} working`;
  return undefined;
}

/**
 * Who approves a task sent for review: its saved reviewer, else whoever
 * assigned it, else the person sending it (self-assigned work self-approves).
 */
export function reviewerFor(
  task: Pick<Task, 'reviewer_id' | 'assigned_by'>,
  selfId: string,
  people: readonly TaskPerson[],
): string {
  if (task.reviewer_id) return task.reviewer_id;
  const assigner = people.find((person) => person.id === task.assigned_by);
  if (assigner && assigner.canReview !== false) return assigner.id;
  return selfId;
}

// PostgreSQL records microseconds. Date.parse alone can put an older status
// and the current review in the same millisecond.
function activityTime(stamp: string) {
  if (typeof stamp !== 'string') return Number.NaN;
  const fraction = stamp.match(/\.(\d+)/)?.[1] ?? '';
  return Date.parse(stamp) * 1000 + Number(fraction.padEnd(6, '0').slice(3, 6));
}

/**
 * send_agent_task records the agent ID on the status event. A connection can
 * have any display name, including Vasco. Only the built-in ID writes a draft
 * in the same transaction, just before agent.since and the status event.
 */
export function reviewEvidence(
  { agent, updated_at }: Pick<Task, 'agent' | 'updated_at'>,
  comments: readonly TaskComment[] | undefined,
): { draft?: string; issue?: 'draft' | 'review' } {
  if (!comments) return { issue: agent ? 'draft' : 'review' };
  const index = comments.findIndex((row) => row.kind === 'status');
  const status = comments[index];
  if (!agent) {
    // A missing board lookup should never turn a Vasco submission into a human one.
    const byVasco = status
      ? status.authorId === VASCO_AGENT_ID
      : comments.some((row) => row.authorId === VASCO_AGENT_ID);
    return byVasco ? { issue: 'draft' } : {};
  }

  const blocked = { issue: 'draft' } as const;
  if (!updated_at || agent.state !== 'review') return blocked;
  const since = activityTime(agent.since);
  if (!Number.isFinite(since)) return blocked;
  if (status) {
    // Reject older history and history that has already moved on to another review.
    if (
      typeof status.authorId !== 'string' ||
      !status.authorId.trim() ||
      !(activityTime(status.createdAt) >= since) ||
      comments.some(
        (row, i) => i > index && row.kind === 'status' && activityTime(row.createdAt) >= since,
      )
    )
      return blocked;
    if (status.authorId !== VASCO_AGENT_ID) return {};
  }

  const draft = status
    ? comments[index + 1]
    : comments.find((row) => row.kind === 'update' && row.authorId === VASCO_AGENT_ID);
  if (draft?.kind !== 'update' || draft.authorId !== VASCO_AGENT_ID || !draft.text.trim())
    return blocked;
  // Without the status event only an exact revision match can identify the draft.
  const matches = status ? activityTime(draft.createdAt) <= since : draft.createdAt === agent.since;
  return matches ? { draft: draft.text } : blocked;
}

/** The reviewer, or any super admin, approves or sends back a task in review. */
export function canDecide(task: Task, selfId: string | undefined, superAdmin: boolean) {
  return (
    task.status === 'awaiting_approval' && (superAdmin || (!!selfId && task.reviewer_id === selfId))
  );
}

/** A task in To do that may go for review: open work, not a template. */
export function canSendForReview(task: Task) {
  return columnOf(task.status) === 'todo' && !task.is_template;
}
