import { Hono } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { requireAdmin } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';
import { taskFiles } from './repositories/task-files.ts';
import { getTaskDirectory } from './task-directory.ts';
import { deleteStoredFile, storeTaskFile, taskFileUrl } from './task-files.ts';
import { requireTaskPermission } from './task-permission.ts';
import { TaskIdParamSchema, DateQuerySchema, validateAttachmentFile } from './todo-validation.ts';

const app = new Hono();
const log = createModuleLogger('todo');

// All todo routes require admin authentication (§12.2)
app.use('*', requireAdmin);

// Root handlers
app.get('/', (c) => c.json({ service: 'todo', status: 'active' }));
app.get('', (c) => c.json({ service: 'todo', status: 'active' }));

// Upload Attachment
app.post(
  '/attachments/:taskId',
  asyncHandler(async (c) => {
    const taskId = TaskIdParamSchema.parse(c.req.param('taskId')!);
    const body = await c.req.parseBody();
    const file = body['file'];

    if (!file || !(file instanceof File)) {
      return c.json({ error: 'No file uploaded' }, 400);
    }

    // Validate file (size, type, name) — §12.1
    const fileValidation = validateAttachmentFile(file);
    if (!fileValidation.valid) {
      return c.json({ error: fileValidation.error }, 400);
    }

    const actor = c.get('userId');
    const { people } = await getTaskDirectory(actor);
    let stored;
    try {
      stored = await storeTaskFile(taskId, { name: file.name, type: file.type, body: file });
    } catch (error) {
      log.error('Upload error:', error);
      return c.json({ error: 'Failed to upload file' }, 500);
    }
    const attachment = {
      ...stored,
      uploadedBy: people.find((person) => person.id === actor)?.name ?? 'Staff member',
    };
    await taskFiles.add(taskId, attachment);
    return c.json({
      success: true,
      attachment: { ...attachment, url: await taskFileUrl(attachment.path) },
    });
  }),
);

// Get Attachments, each with a link that works for a day
app.get(
  '/attachments/:taskId',
  asyncHandler(async (c) => {
    const taskId = TaskIdParamSchema.parse(c.req.param('taskId')!);
    const attachments = await Promise.all(
      (await taskFiles.list(taskId)).map(async (file) =>
        file.path ? { ...file, url: (await taskFileUrl(file.path)) || file.url } : file,
      ),
    );
    return c.json({ attachments });
  }),
);

// Delete an attachment
app.delete(
  '/attachments/:taskId/:fileId',
  requireTaskPermission('edit'),
  asyncHandler(async (c) => {
    const taskId = TaskIdParamSchema.parse(c.req.param('taskId')!);
    const file = await taskFiles.remove(taskId, c.req.param('fileId')!);
    if (!file) return c.json({ error: 'This file is not on the task any more.' }, 404);
    // Off the card already. A copy left in storage has no link to open it.
    if (file.path) {
      await deleteStoredFile(file.path).catch((error) =>
        log.error('A deleted attachment is still in storage', error),
      );
    }
    return c.json({ success: true });
  }),
);

// Get tasks due today
app.get(
  '/due-today',
  asyncHandler(async (c) => {
    // Get all tasks from KV store
    const allTasksRaw = await kv.getByPrefix('task:');

    // Parse and filter tasks for today
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const tasksDueToday = (allTasksRaw as Record<string, unknown>[])
      .map((item) => item.value as Record<string, unknown>)
      .filter((task) => {
        if (!task || !task.dueDate) return false;
        const dueDate = new Date(task.dueDate as string);
        dueDate.setHours(0, 0, 0, 0);
        return dueDate.getTime() === today.getTime() && task.status !== 'completed';
      });

    log.info('Fetched tasks due today', { count: tasksDueToday.length });
    return c.json(tasksDueToday);
  }),
);

// Get tasks by date
app.get(
  '/by-date',
  asyncHandler(async (c) => {
    const dateParam = DateQuerySchema.parse(c.req.query('date') ?? '');

    // Get all tasks from KV store
    const allTasksRaw = await kv.getByPrefix('task:');

    // Parse and filter tasks for the specified date
    const targetDate = new Date(dateParam);
    targetDate.setHours(0, 0, 0, 0);

    const tasksByDate = (allTasksRaw as Record<string, unknown>[])
      .map((item) => item.value as Record<string, unknown>)
      .filter((task) => {
        if (!task || !task.dueDate) return false;
        const dueDate = new Date(task.dueDate as string);
        dueDate.setHours(0, 0, 0, 0);
        return dueDate.getTime() === targetDate.getTime();
      });

    log.info('Fetched tasks by date', { date: dateParam, count: tasksByDate.length });
    return c.json(tasksByDate);
  }),
);

export default app;
