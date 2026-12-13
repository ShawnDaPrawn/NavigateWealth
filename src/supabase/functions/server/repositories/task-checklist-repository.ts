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
};
