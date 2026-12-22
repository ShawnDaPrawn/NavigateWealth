import { Hono } from 'npm:hono';
import { createModuleLogger } from './stderr-logger.ts';
import { asyncHandler } from './error.middleware.ts';
import { requireAdmin } from './auth-mw.ts';
import { requireTaskPermission } from './task-permission.ts';
import { taskChecklists } from './repositories/task-checklist-repository.ts';
import { formatZodError } from './shared-validation-utils.ts';
import { getTaskDirectory } from './task-directory.ts';

import { SaveChecklistSchema } from './tasks-validation.ts';

const app = new Hono();
const log = createModuleLogger('tasks-checklist');

// All task-checklist routes require admin authentication (§12.2)
app.use('*', requireAdmin);

// Get checklist for a task
app.get(
  '/:taskId',
  requireTaskPermission('view'),
  asyncHandler(async (c) => {
    const taskId = c.req.param('taskId')!;

    if (!taskId) {
      return c.json({ success: false, error: 'Task ID is required' }, 400);
    }

    try {
      const checklist = await taskChecklists.read(taskId);

      return c.json({ success: true, checklist });
    } catch (error) {
      log.error(`Failed to fetch checklist for task ${taskId}`, error);
      return c.json({ success: false, error: 'Failed to fetch checklist' }, 500);
    }
  }),
);

// Save checklist for a task
app.post(
  '/:taskId',
  requireTaskPermission('edit'),
  asyncHandler(async (c) => {
    const taskId = c.req.param('taskId')!;

    if (!taskId) {
      return c.json({ success: false, error: 'Task ID is required' }, 400);
    }

    const body = await c.req.json();
    const parsed = SaveChecklistSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
        400,
      );
    }

    try {
      const actor = c.get('userId');
      const { people } = await getTaskDirectory(actor);
      const name = people.find((person) => person.id === actor)?.name ?? 'Staff member';
      const { checklist, base } = parsed.data;
      const saved = await taskChecklists.save(taskId, checklist, base, name);
      if (!saved) {
        return c.json(
          { success: false, error: 'The checklist changed. Check it and try again.' },
          409,
        );
      }

      return c.json({ success: true, checklist: saved });
    } catch (error) {
      log.error(`Failed to save checklist for task ${taskId}`, error);
      return c.json({ success: false, error: 'Failed to save checklist' }, 500);
    }
  }),
);

export default app;
