import { createClient } from '../supabase-sdk.ts';
import { KV_BATCH_SIZE } from '../kv-batch.ts';
import { createKvRepository } from './kv-repository.ts';

export interface StoredChecklistItem {
  id: string;
  text: string;
  completed: boolean;
  /** Who ticked it, a person or an agent, and when. Set by the database only. */
  done_by?: string;
  /** The agent's connection. Names can repeat, so this decides whose tick it is. */
  done_by_id?: string;
  done_at?: string;
}

// Automation seeds the initial steps. Further changes belong to the team.
// Preserve extra fields from older clients and distinguish a missing row from a failed read.
const rows = createKvRepository<StoredChecklistItem[]>('task_checklist:');

export const taskChecklistKey = rows.key;

export const taskChecklists = {
  async read(taskId: string): Promise<StoredChecklistItem[]> {
    return (await rows.get(taskId)) ?? [];
  },
  replace: rows.put,
  initialize: rows.putIfAbsent,

  /**
   * A person's save. `base` is the list they were looking at: null comes back,
   * and nothing is saved, when an agent or a colleague has changed it since.
   */
  async save(
    taskId: string,
    items: StoredChecklistItem[],
    base: StoredChecklistItem[] | undefined,
    name: string,
  ): Promise<StoredChecklistItem[] | null> {
    const db = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const { data, error } = await db.rpc('save_task_checklist', {
      p_task: taskId,
      p_items: items,
      p_base: base ?? null,
      p_name: name,
    });
    if (error) throw new Error('Could not save the checklist');
    return data as StoredChecklistItem[] | null;
  },
  removeForTask: rows.remove,

  /**
   * How far each task's checklist has got, for the board's cards. Counts only:
   * the steps stay on the task. Tasks with no steps are absent.
   */
  async progress(taskIds: string[]) {
    const result = new Map<string, { done: number; total: number }>();
    // Every key travels in the request URL, so a read is a bounded batch.
    for (let i = 0; i < taskIds.length; i += KV_BATCH_SIZE) {
      const batch = taskIds.slice(i, i + KV_BATCH_SIZE);
      const lists = await rows.getMany(batch);
      batch.forEach((id, n) => {
        const list = lists[n];
        if (!Array.isArray(list) || list.length === 0) return;
        const done = list.filter((item) => item?.completed === true).length;
        result.set(id, { done, total: list.length });
      });
    }
    return result;
  },
};
