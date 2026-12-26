import { Hono } from 'npm:hono';
import { saToday } from '../../../shared/compliance/calendar.ts';
import { boardRows, isTask } from './repositories/tasks-repository.ts';
import { taskDueDay } from './task-normalisation.ts';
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

// Older callers expect an array of original records, including camelCase fields.
async function tasksOn(day: string, includeCompleted: boolean) {
  const results = [];
  for await (const row of boardRows()) {
    const task = row.id ? row : row.value;
    if (!isTask(task) || task.status === 'archived' || taskDueDay(task) !== day) continue;
    if (!includeCompleted && task.status === 'completed') continue;
    const { _nw_actor: _actor, ...record } = task;
    results.push(record);
  }
  return results;
}

app.get(
  '/due-today',
  requireTaskPermission('view'),
  asyncHandler(async (c) => c.json(await tasksOn(saToday(), false))),
);

app.get(
  '/by-date',
  requireTaskPermission('view'),
  asyncHandler(async (c) => {
    const day = DateQuerySchema.parse(c.req.query('date') ?? '');
    return c.json(await tasksOn(day, true));
  }),
);

export default app;
