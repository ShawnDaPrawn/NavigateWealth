/**
 * The board's three columns and the review rules.
 *
 * The stored statuses are unchanged: To do holds a task that is new, started
 * or waiting; Review holds `awaiting_approval`; Completed holds `completed`.
 * Who approves mirrors `task-transitions.ts` on the server.
 */
import { STATUS_DISPLAY_LABELS } from './constants';
import type { Task, TaskPerson, TaskStatus } from './types';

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
