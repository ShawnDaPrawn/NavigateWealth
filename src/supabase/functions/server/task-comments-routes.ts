import { Hono } from 'npm:hono';
import { z } from 'npm:zod@4.6.7';
import { createModuleLogger } from './stderr-logger.ts';
import { asyncHandler } from './error.middleware.ts';
import { requireAdmin } from './auth-mw.ts';
import { requireTaskPermission } from './task-permission.ts';
import { getTaskDirectory } from './task-directory.ts';
import { tasks } from './repositories/tasks-repository.ts';
import { taskComments } from './repositories/task-comments-repository.ts';
import { listActivity, postUpdate } from './repositories/task-activity.ts';
import { automaticAuthor, taskSource } from './task-source.ts';
import { body, validateBody } from './validate.ts';
import { wakeVasco } from './vasco-tasks.ts';

const AddCommentSchema = z.object({
  expectedCreatedAt: z.string().trim().min(1).max(80),
  comment: z.object({
    text: z.string().trim().min(1, 'Comment text is required').max(5000),
  }),
});

const app = new Hono();
const log = createModuleLogger('task-comments');
app.use('*', requireAdmin);

app.get(
  '/:taskId',
  requireTaskPermission('view'),
  asyncHandler(async (c) => {
    const taskId = c.req.param('taskId')!;
    try {
      const task = await tasks.get(taskId);
      if (task?.id !== taskId) return c.json({ success: false, error: 'Task not found' }, 404);

      // Use the stored creation time to distinguish tasks whose IDs were reused.
      const created = task.created_at ?? task.createdAt;
      const [legacy, activity] = await Promise.all([
        taskComments.read(taskId),
        typeof created === 'string' && created ? listActivity(taskId, created) : [],
      ]);
      const comments = [...activity, ...legacy].sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
      );
      if (comments.some((row) => row.authorId && !row.authorName)) {
        const { people } = await getTaskDirectory(c.get('userId'));
        const names = new Map(people.map(({ id, name }) => [id, name]));
        const { agent } = taskSource(task);
        if (agent && typeof task.created_by === 'string')
          names.set(task.created_by, `${agent} (agent)`);
        for (const row of comments) {
          if (row.authorId && !row.authorName)
            row.authorName = names.get(row.authorId) ?? automaticAuthor(row.authorId);
        }
      }
      return c.json({ success: true, comments });
    } catch (error) {
      log.error(`Failed to fetch comments for task ${taskId}`, error);
      return c.json({ success: false, error: 'Failed to fetch comments' }, 500);
    }
  }),
);

app.post(
  '/:taskId',
  requireTaskPermission('edit'),
  validateBody(AddCommentSchema),
  asyncHandler(async (c) => {
    const taskId = c.req.param('taskId')!;
    const actor = c.get('userId');
    const { expectedCreatedAt, comment } = body(c, AddCommentSchema);
    try {
      const { people } = await getTaskDirectory(actor);
      const author = people.find((person) => person.id === actor)?.name ?? 'Staff member';
      const saved = await postUpdate(taskId, expectedCreatedAt, actor, author, comment.text);
      if (!saved) {
        return c.json(
          { success: false, error: 'The task changed. Refresh it before posting.' },
          409,
        );
      }
      // A card sent back to Vasco is only worth working on once the note is there.
      await wakeVasco(c, taskId);
      return c.json({ success: true, comment: saved });
    } catch (error) {
      log.error(`Failed to add comment for task ${taskId}`, error);
      return c.json({ success: false, error: 'Failed to add comment' }, 500);
    }
  }),
);

export default app;
