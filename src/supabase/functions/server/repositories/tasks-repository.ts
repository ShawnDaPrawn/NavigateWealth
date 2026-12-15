/** Typed access to the task board, projected digest rows and dashboard metrics. */
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import { taskChecklistKey, type StoredChecklistItem } from './task-checklist-repository.ts';
import { isWaiting } from '../tasks-types.ts';
import { TASK_NAMESPACE, taskRows } from './task-pages.ts';
import { createKvRepository } from './kv-repository.ts';
export { TASK_NAMESPACE, digestCandidates } from './task-pages.ts';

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

// A single insert creates both rows or neither. An existing task or checklist
// must never be replaced by a caller who only has create permission.
export async function insertTaskWithSteps(
  task: StoredTask & { id: string },
  checklist: StoredChecklistItem[],
) {
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const { error } = await db.from('kv_store_91ed8379').insert([
    { key: tasks.key(task.id), value: task },
    { key: taskChecklistKey(task.id), value: checklist },
  ]);
  if (error?.code === '23505') return false;
  if (error) throw new Error('Failed to create task and checklist');
  return true;
}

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
 * Legacy reporting and Vasco consumers still depend on this read.
 * The board uses the bounded cursor paths below.
 */
export async function listAllTasks(reason: string): Promise<StoredTask[]> {
  const rows = await tasks.listAll(reason);
  return rows.filter(isTask).map(withNormalisedDueDate);
}

// The board returns original records, including assignment and audit fields.
// Statistics and ordering deliberately project only the fields they need.
export const boardRows = () => taskRows({ kind: 'board' });

export async function taskCounts() {
  const counts = {
    total: 0,
    new: 0,
    in_progress: 0,
    completed: 0,
    archived: 0,
    waiting_client: 0,
    waiting_provider: 0,
    blocked: 0,
    awaiting_approval: 0,
  };
  for await (const row of taskRows({ kind: 'stats' })) {
    if (!isTask(row)) continue;
    const status = row.status;
    if (status !== 'archived') counts.total++;
    if (
      status === 'new' ||
      status === 'in_progress' ||
      status === 'completed' ||
      status === 'archived' ||
      isWaiting(status)
    ) {
      counts[status]++;
    }
  }
  return counts;
}

// A position is a sort hint, not a unique ID. Concurrent creates can still
// select the same position. The board preserves key order on ties.
export async function nextTaskOrder(status: string) {
  let max = -1;
  for await (const row of taskRows({ kind: 'order', status })) {
    const order = Number(row.sort_order ?? row.sortOrder ?? 0);
    if (!Number.isSafeInteger(order) || order >= Number.MAX_SAFE_INTEGER)
      throw new Error('Invalid task position');
    max = Math.max(max, order);
  }
  return max + 1;
}
