import { Hono } from 'npm:hono';
import { z } from 'npm:zod@4.6.5';
import { createModuleLogger } from './stderr-logger.ts';
import { asyncHandler } from './error.middleware.ts';
import { requireAdmin } from './auth-mw.ts';
import { taskComments } from './repositories/task-comments-repository.ts';
import { formatZodError } from './shared-validation-utils.ts';

const AddCommentSchema = z.object({
  comment: z.object({
    text: z.string().min(1, 'Comment text is required').max(5000),
    authorId: z.string().optional(),
    authorName: z.string().max(200).optional(),
    authorInitials: z.string().max(5).optional(),
  }),
});

const app = new Hono();
const log = createModuleLogger('task-comments');

// All task-comments routes require admin authentication (§12.2)
app.use('*', requireAdmin);

// Get comments for a task
app.get(
  '/:taskId',
  asyncHandler(async (c) => {
    const taskId = c.req.param('taskId')!;

    if (!taskId) {
      return c.json({ success: false, error: 'Task ID is required' }, 400);
    }

    try {
      const comments = await taskComments.newestFirst(taskId);
      return c.json({ success: true, comments });
    } catch (error) {
      log.error(`Failed to fetch comments for task ${taskId}`, error);
      return c.json({ success: false, error: 'Failed to fetch comments' }, 500);
    }
  }),
);

// Add a comment to a task
app.post(
  '/:taskId',
  asyncHandler(async (c) => {
    const taskId = c.req.param('taskId')!;

    if (!taskId) {
      return c.json({ success: false, error: 'Task ID is required' }, 400);
    }

    const body = await c.req.json();
    const parsed = AddCommentSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
        400,
      );
    }

    try {
      const newComment = {
        ...parsed.data.comment,
        id: crypto.randomUUID(),
        taskId,
        createdAt: new Date().toISOString(),
      };

      await taskComments.append(newComment);
      return c.json({ success: true, comment: newComment });
    } catch (error) {
      log.error(`Failed to add comment for task ${taskId}`, error);
      return c.json({ success: false, error: 'Failed to add comment' }, 500);
    }
  }),
);

// Delete a comment
app.delete(
  '/:taskId/:commentId',
  asyncHandler(async (c) => {
    const taskId = c.req.param('taskId')!;
    const commentId = c.req.param('commentId')!;

    if (!taskId || !commentId) {
      return c.json({ success: false, error: 'Task ID and Comment ID are required' }, 400);
    }

    try {
      await taskComments.removeComment(taskId, commentId);
      return c.json({ success: true });
    } catch (error) {
      log.error(`Failed to delete comment ${commentId} for task ${taskId}`, error);
      return c.json({ success: false, error: 'Failed to delete comment' }, 500);
    }
  }),
);

export default app;
