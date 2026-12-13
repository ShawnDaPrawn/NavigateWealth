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

// Each task has one array. Keep its insertion order on writes and preserve
// extra fields on older entries. Only the list endpoint sorts by date.
const rows = createKvRepository<StoredTaskComment[]>('task_comments:');

async function read(taskId: string): Promise<StoredTaskComment[]> {
  return (await rows.get(taskId)) ?? [];
}

export const taskComments = {
  async newestFirst(taskId: string): Promise<StoredTaskComment[]> {
    const comments = await read(taskId);
    return [...comments].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  async append(comment: StoredTaskComment): Promise<void> {
    const current = await read(comment.taskId);
    await rows.put(comment.taskId, [...current, comment]);
  },

  async removeComment(taskId: string, commentId: string): Promise<void> {
    const current = await read(taskId);
    await rows.put(
      taskId,
      current.filter((comment) => comment.id !== commentId),
    );
  },

  removeForTask: rows.remove,
};
