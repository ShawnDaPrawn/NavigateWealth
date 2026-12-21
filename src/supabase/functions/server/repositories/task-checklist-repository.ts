import { KV_BATCH_SIZE } from '../kv-batch.ts';
import { createKvRepository } from './kv-repository.ts';

export interface StoredChecklistItem {
  id: string;
  text: string;
  completed: boolean;
}

// The board and issue automation both replace the entire ordered list.
// Preserve extra fields from older clients and distinguish a missing row from a failed read.
const rows = createKvRepository<StoredChecklistItem[]>('task_checklist:');

export const taskChecklistKey = rows.key;

export const taskChecklists = {
  async read(taskId: string): Promise<StoredChecklistItem[]> {
    return (await rows.get(taskId)) ?? [];
  },
  replace: rows.put,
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
