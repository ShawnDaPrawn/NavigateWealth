import { createKvRepository } from './kv-repository.ts';

export interface StoredTaskComment {
  id: string;
  taskId: string;
  createdAt: string;
  text: string;
  authorId?: string;
  authorName?: string;
  authorInitials?: string;
}

// Only whole-task deletion removes the legacy array. New updates go to task activity.
const rows = createKvRepository<StoredTaskComment[]>('task_comments:');

export const taskComments = {
  async read(taskId: string): Promise<StoredTaskComment[]> {
    return (await rows.get(taskId)) ?? [];
  },
  removeForTask: rows.remove,
};
