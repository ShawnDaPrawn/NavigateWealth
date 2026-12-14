/** Typed access to the task board, projected digest rows and dashboard metrics. */
import { TASK_NAMESPACE } from './task-pages.ts';
export { TASK_NAMESPACE, digestCandidates } from './task-pages.ts';
import { createKvRepository } from './kv-repository.ts';

/**
 * The subset of a task this layer promises. Deliberately narrow: callers that
 * need the full record read it through `tasks` below and keep their own type.
 */
export interface StoredTask {
  id?: string;
  status?: string;
  due_date?: string | null;
  [key: string]: unknown;
}

export const tasks = createKvRepository<StoredTask>(TASK_NAMESPACE);

/**
 * True when a stored row is a task rather than debris.
 *
 * Matches `GET /tasks/stats` exactly — `t && typeof t === 'object' && t.id` —
 * so a count taken here and a count taken there can never disagree about the
 * denominator. `/tasks/all` additionally requires a `title`; that is a display
 * concern, and counting a titleless task as absent would understate the total.
 */
export function isTask(row: unknown): row is StoredTask {
  return !!row && typeof row === 'object' && !!(row as StoredTask).id;
}

/**
 * Normalise the one field that has two spellings in stored data.
 *
 * Task readers fall back `due_date ?? dueDate`, because rows
 * written before the snake_case convention are still in the store. A reader
 * that skips this does not see fewer fields — it sees fewer *due dates*, which
 * silently drops those tasks out of every date-based metric.
 */
export function withNormalisedDueDate(row: StoredTask): StoredTask {
  return {
    ...row,
    due_date: (row.due_date ?? (row as Record<string, unknown>).dueDate ?? null) as string | null,
  };
}

/**
 * Every task in the store, filtered and normalised.
 *
 * `listAll` rather than `list` on purpose, and the reason is passed through to
 * the repository's log line: dashboard metrics are counts over the whole set,
 * so a page of 100 would not answer the question. There are 33 rows today.
 * When that stops being true, the fix is an aggregate, not a bigger page.
 */
export async function listAllTasks(reason: string): Promise<StoredTask[]> {
  const rows = await tasks.listAll(reason);
  return rows.filter(isTask).map(withNormalisedDueDate);
}
