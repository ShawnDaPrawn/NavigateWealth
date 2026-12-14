/**
 * ****************************************************************************
 * TASKS ROUTES
 * ****************************************************************************
 *
 * VERSION: 2.0.0
 *
 * Full CRUD + query endpoints for task management.
 * Uses KV Store for persistence (no Postgres table required).
 *
 * KV key pattern: task:{uuid}
 *
 * ****************************************************************************
 */

import { Hono } from 'npm:hono';
import { createModuleLogger } from './stderr-logger.ts';
import { asyncHandler } from './error.middleware.ts';
import { requireAdmin } from './auth-mw.ts';
import { requireTaskPermission as can } from './task-permission.ts';
import { updateTimes } from './repositories/task-activity.ts';
import { getTaskDirectory } from './task-directory.ts';
import { assignmentChange, unassigned } from './task-assignments.ts';
import { noApproval, noWait, transition } from './task-transitions.ts';
import * as kv from './kv_store.tsx';
import { tasks, type StoredTask } from './repositories/tasks-repository.ts';
import { taskChecklists } from './repositories/task-checklist-repository.ts';
import { taskComments } from './repositories/task-comments-repository.ts';
import { isWaiting, type KvTask, type RawKvTask } from './tasks-types.ts';
import { normaliseTask } from './task-normalisation.ts';
import {
  CreateTaskSchema,
  UpdateTaskSchema,
  MoveTaskSchema,
  ReorderTasksSchema,
  UnarchiveTaskSchema,
} from './tasks-validation.ts';
import { formatZodError } from './shared-validation-utils.ts';

const app = new Hono();
const log = createModuleLogger('tasks');

// All task routes require admin authentication (§12.2)
app.use('*', requireAdmin);

// ============================================================================
// HELPERS
// ============================================================================

function nextStamp(current: StoredTask) {
  const previous = Date.parse(String(current.updated_at ?? current.updatedAt)) || 0;
  return new Date(Math.max(Date.now(), previous + 1)).toISOString();
}

// Every whole-row write must preserve concurrent assignment and completion updates.
async function saveIfUnchanged(
  id: string,
  current: StoredTask,
  next: StoredTask,
  actor: string,
): Promise<boolean> {
  // Bind the verified editor to this version only. Never attribute a later
  // automated change to a previous staff member.
  next = { ...next, _nw_actor: { id: actor, at: next.updated_at } };
  if (typeof current.updated_at === 'string')
    return tasks.putIf(id, next, 'updated_at', current.updated_at);
  if (typeof current.updatedAt === 'string') {
    delete next.updatedAt;
    return tasks.putIf(id, next, 'updatedAt', current.updatedAt);
  }
  if (typeof current.status === 'string') return tasks.putIf(id, next, 'status', current.status);
  // Older rows with neither field are normalised on their first edit.
  await tasks.put(id, next);
  return true;
}

// ============================================================================
// HEALTH / ROOT
// ============================================================================

app.get('/', (c) => c.json({ service: 'tasks', status: 'active', version: '2.0.0' }));

// ============================================================================
// GET /tasks/all — Fetch all tasks
// ============================================================================

app.get(
  '/all',
  can('view'),
  asyncHandler(async (c) => {
    log.info('Fetching all tasks from KV store');

    try {
      const allRaw = await kv.getByPrefix('task:');

      if (!Array.isArray(allRaw)) {
        return c.json([]);
      }

      const tasks = allRaw
        .filter((t: RawKvTask) => t && typeof t === 'object' && t.id && t.title)
        .map(normaliseTask)
        .sort((a: KvTask, b: KvTask) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

      // An update does not revoke an agent's saved task revision.
      try {
        const latest = await updateTimes(tasks.map((t: KvTask) => t.id));
        for (const task of tasks) {
          const marker = latest.get(task.id);
          if (marker && marker.created === task.created_at) task.last_update_at = marker.at;
        }
      } catch {
        log.warn('Task activity timestamps unavailable');
      }
      log.info(`Returning ${tasks.length} tasks`);
      return c.json(tasks);
    } catch (error) {
      log.error('Failed to fetch all tasks', error);
      return c.json({ error: 'Failed to fetch tasks' }, 500);
    }
  }),
);

// ============================================================================
// GET /tasks/stats — Task statistics
// ============================================================================

const emptyStats = {
  total: 0,
  new: 0,
  in_progress: 0,
  completed: 0,
  archived: 0,
  waiting_client: 0,
  waiting_provider: 0,
  blocked: 0,
  awaiting_approval: 0,
};
app.get(
  '/stats',
  can('view'),
  asyncHandler(async (c) => {
    try {
      const allRaw = await kv.getByPrefix('task:');
      const tasks = Array.isArray(allRaw)
        ? allRaw.filter((t: RawKvTask) => t && typeof t === 'object' && t.id)
        : [];

      const stats = { ...emptyStats };

      for (const task of tasks) {
        if (task.status !== 'archived') stats.total++;
        if (task.status === 'new') stats.new++;
        if (task.status === 'in_progress') stats.in_progress++;
        if (task.status === 'completed') stats.completed++;
        if (task.status === 'archived') stats.archived++;
        const status: unknown = task.status;
        if (isWaiting(status)) stats[status]++;
      }

      return c.json(stats);
    } catch (error) {
      log.error('Failed to compute task stats', error);
      return c.json(emptyStats);
    }
  }),
);

// ============================================================================
// GET /tasks/due-today — Dashboard widget
// ============================================================================

app.get(
  '/due-today',
  can('view'),
  asyncHandler(async (c) => {
    log.info('Fetching pending tasks from KV store');

    try {
      const allTasksRaw = await kv.getByPrefix('task:');

      if (!Array.isArray(allTasksRaw)) {
        return c.json({ success: true, data: [], count: 0 });
      }

      const tasksDueToday = allTasksRaw
        .filter((task: RawKvTask) => {
          if (!task || typeof task !== 'object') return false;
          if (task.status === 'completed' || task.status === 'archived') return false;
          return true;
        })
        .map(normaliseTask)
        .sort((a: KvTask, b: KvTask) => {
          const dA = a.due_date ? new Date(a.due_date).getTime() : Number.MAX_SAFE_INTEGER;
          const dB = b.due_date ? new Date(b.due_date).getTime() : Number.MAX_SAFE_INTEGER;
          if (dA !== dB) return dA - dB;
          const po: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
          return (po[b.priority] || 0) - (po[a.priority] || 0);
        })
        .slice(0, 10);

      return c.json({ success: true, data: tasksDueToday, count: tasksDueToday.length });
    } catch (error) {
      log.error('Failed to fetch tasks due today', error);
      return c.json({ success: false, error: 'Failed to fetch tasks', data: [], count: 0 }, 200);
    }
  }),
);

// ============================================================================
// GET /tasks/by-date — Tasks in date range
// ============================================================================

app.get(
  '/by-date',
  can('view'),
  asyncHandler(async (c) => {
    const startStr = c.req.query('start');
    const endStr = c.req.query('end');

    if (!startStr || !endStr) {
      return c.json(
        { success: false, error: 'start and end query parameters are required', data: [] },
        400,
      );
    }

    try {
      const startDate = new Date(startStr);
      const endDate = new Date(endStr);
      if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
        return c.json({ success: false, error: 'Invalid date parameters', data: [] }, 400);
      }
      startDate.setHours(0, 0, 0, 0);
      endDate.setHours(23, 59, 59, 999);

      const allRaw = await kv.getByPrefix('task:');
      if (!Array.isArray(allRaw)) {
        return c.json({ success: true, data: [], count: 0 });
      }

      const tasksInRange = allRaw
        .filter((t: RawKvTask) => {
          if (!t || typeof t !== 'object' || t.status === 'archived') return false;
          const dd = t.due_date || t.dueDate;
          if (!dd) return false;
          const d = new Date(dd);
          return !isNaN(d.getTime()) && d >= startDate && d <= endDate;
        })
        .map(normaliseTask)
        .sort(
          (a: KvTask, b: KvTask) =>
            new Date(a.due_date!).getTime() - new Date(b.due_date!).getTime(),
        );

      return c.json({ success: true, data: tasksInRange, count: tasksInRange.length });
    } catch (error) {
      log.error('Failed to fetch tasks by date', error);
      return c.json(
        { success: false, error: 'Failed to fetch tasks by date', data: [], count: 0 },
        200,
      );
    }
  }),
);

app.get(
  '/people',
  can('view'),
  asyncHandler(async (c) => {
    return c.json(await getTaskDirectory(c.get('userId')));
  }),
);

// ============================================================================
// GET /tasks/:id — Get single task
// ============================================================================

app.get(
  '/:id',
  can('view'),
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!id) return c.json({ error: 'Missing id' }, 400);
    try {
      const task = await tasks.get(id);
      if (!task) {
        return c.json({ error: 'Task not found' }, 404);
      }
      return c.json(normaliseTask(task as RawKvTask));
    } catch (error) {
      log.error(`Failed to fetch task ${id}`, error);
      return c.json({ error: 'Failed to fetch task' }, 500);
    }
  }),
);

// ============================================================================
// POST /tasks — Create task
// ============================================================================

app.post(
  '/',
  can('create'),
  asyncHandler(async (c) => {
    try {
      // A body that is not JSON at all is a CLIENT error, not a server fault.
      // `c.req.json()` throws on malformed input, and the catch at the bottom of
      // this handler turned that into a 500 — so a truncated request or a bad
      // Content-Type was reported as "Failed to create task", recorded as an
      // unexpected 500 in the runtime-issue pipeline, and counted against the
      // backend error rate. Surfaced by tasks-routes.contract.test.ts.
      const body = await c.req.json().catch(() => null);
      if (body === null || typeof body !== 'object') {
        return c.json({ error: 'Validation failed', message: 'Request body must be JSON' }, 400);
      }

      const parsed = CreateTaskSchema.safeParse(body);
      if (!parsed.success) {
        return c.json({ error: 'Validation failed', ...formatZodError(parsed.error) }, 400);
      }

      const input = parsed.data;
      const now = new Date().toISOString();
      const id = input.id || crypto.randomUUID();
      const status = input.status;
      const actor = c.get('userId');
      const assignment = await assignmentChange(input, actor, now);
      if ('error' in assignment) return c.json({ error: assignment.error }, assignment.status);

      // Compute next sort_order for the target status column
      let nextSort = 0;
      try {
        const allRaw = await kv.getByPrefix('task:');
        if (Array.isArray(allRaw)) {
          const maxSort = allRaw
            .filter((t: RawKvTask) => t && t.status === status)
            .reduce(
              (max: number, t: RawKvTask) =>
                Math.max(max, (t.sort_order ?? t.sortOrder ?? 0) as number),
              -1,
            );
          nextSort = maxSort + 1;
        }
      } catch (err) {
        // Best-effort fallback to default sort order — log the KV failure
        // instead of swallowing it silently.
        log.warn('Failed to compute next sort_order; using default', { error: String(err) });
      }

      const task = {
        id,
        title: input.title.trim(),
        description: input.description ?? null,
        status,
        priority: input.priority,
        reminder_frequency: input.reminder_frequency ?? null,
        last_reminder_sent: null,
        is_template: input.is_template,
        due_date: input.due_date ?? null,
        ...assignment.fields,
        tags: input.tags,
        category: input.category ?? null,
        created_by: actor,
        created_at: now,
        updated_at: now,
        completed_at: null,
        sort_order: nextSort,
      };

      if (!(await tasks.putIfAbsent(id, task)))
        return c.json({ error: 'This task already exists.' }, 409);
      log.info(`Created task ${id}`);
      return c.json(task, 201);
    } catch (error) {
      log.error('Failed to create task', error);
      return c.json({ error: 'Failed to create task' }, 500);
    }
  }),
);

// ============================================================================
// PATCH /tasks/:id — Update task
// ============================================================================

app.patch(
  '/:id',
  can('edit'),
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!id) return c.json({ error: 'Missing id' }, 400);
    try {
      const existing = await tasks.get(id);
      if (!existing) {
        return c.json({ error: 'Task not found' }, 404);
      }

      // Same reason as POST / above: `c.req.json()` throws on a malformed body
      // and the catch at the bottom turned that into a 500, so a truncated
      // request or a bad Content-Type was reported as a server fault and
      // counted against the backend error rate. A body that is not JSON is a
      // CLIENT error.
      const body = await c.req.json().catch(() => null);
      if (body === null || typeof body !== 'object') {
        return c.json({ error: 'Validation failed', message: 'Request body must be JSON' }, 400);
      }

      const parsed = UpdateTaskSchema.safeParse(body);
      if (!parsed.success) {
        return c.json({ error: 'Validation failed', ...formatZodError(parsed.error) }, 400);
      }

      const now = nextStamp(existing);
      const current = normaliseTask(existing as RawKvTask);
      const { assignee_id, collaborator_ids, reviewer_id, expected_updated_at, ...changes } =
        parsed.data;
      if (expected_updated_at && !existing.updated_at && !existing.updatedAt) {
        return c.json({ error: 'Save this legacy task before scheduling or assigning it.' }, 409);
      }
      const result = await transition(current, parsed.data, c.get('userId'), now);
      if ('error' in result) return c.json({ error: result.error }, result.status);
      const assignment = await assignmentChange(
        { assignee_id, collaborator_ids, reviewer_id, expected_updated_at },
        c.get('userId'),
        now,
        current,
      );
      if ('error' in assignment) return c.json({ error: assignment.error }, assignment.status);
      // Clearing an owner must not revive a legacy camelCase value.
      delete current.assigneeId;
      delete current.assigneeInitials;
      delete current.completedAt;
      const updated = {
        ...current,
        ...changes,
        ...result.fields,
        ...assignment.fields,
        id, // prevent ID override
        updated_at: now,
      };

      if (!(await saveIfUnchanged(id, existing, updated, c.get('userId')))) {
        return c.json({ error: 'The task changed. Refresh it before saving.' }, 409);
      }
      log.info(`Updated task ${id}`);
      return c.json(normaliseTask(updated as unknown as RawKvTask));
    } catch (error) {
      log.error(`Failed to update task ${id}`, error);
      return c.json({ error: 'Failed to update task' }, 500);
    }
  }),
);

// ============================================================================
// DELETE /tasks/:id — Delete task
// ============================================================================

app.delete(
  '/:id',
  can('delete'),
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!id) return c.json({ error: 'Missing id' }, 400);
    try {
      // Do not delete a newly requested approval between a status read and a write.
      const removed = await tasks.removeManyUnless([id], {
        field: 'status',
        equals: 'awaiting_approval',
      });
      if (!removed.length) {
        if (!(await tasks.get(id))) return c.json({ success: true });
        return c.json({ error: 'Withdraw approval before deleting this task.' }, 409);
      }
      // Also clean up related data
      try {
        await taskChecklists.removeForTask(id);
      } catch (err) {
        log.warn(`Best-effort cleanup of task_checklist:${id} failed`, { error: String(err) });
      }
      try {
        await taskComments.removeForTask(id);
      } catch (err) {
        log.warn(`Best-effort cleanup of task_comments:${id} failed`, { error: String(err) });
      }

      log.info(`Deleted task ${id}`);
      return c.json({ success: true });
    } catch (error) {
      log.error(`Failed to delete task ${id}`, error);
      return c.json({ error: 'Failed to delete task' }, 500);
    }
  }),
);

// ============================================================================
// POST /tasks/:id/move — Move task to new status
// ============================================================================

app.post(
  '/:id/move',
  can('edit'),
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!id) return c.json({ error: 'Missing id' }, 400);
    try {
      const existing = await tasks.get(id);
      if (!existing) {
        return c.json({ error: 'Task not found' }, 404);
      }
      if (isWaiting(existing.status)) return c.json({ error: 'Resume this task first.' }, 409);

      const body = await c.req.json().catch(() => null);
      if (body === null || typeof body !== 'object') {
        return c.json({ error: 'Validation failed', message: 'Request body must be JSON' }, 400);
      }

      const parsed = MoveTaskSchema.safeParse(body);
      if (!parsed.success) {
        return c.json({ error: 'Validation failed', ...formatZodError(parsed.error) }, 400);
      }

      const { status, sort_order } = parsed.data;
      const now = nextStamp(existing);

      const updates = {
        ...normaliseTask(existing as RawKvTask),
        ...((status === 'new' || status === 'in_progress') && noApproval),
        status,
        sort_order,
        updated_at: now,
      };

      if (status === 'completed') {
        updates.completed_at = now;
      } else {
        updates.completed_at = null;
      }

      if (!(await saveIfUnchanged(id, existing, updates, c.get('userId')))) {
        return c.json({ error: 'The task changed. Refresh it before saving.' }, 409);
      }
      log.info(`Moved task ${id} to ${status}`);
      return c.json(normaliseTask(updates as unknown as RawKvTask));
    } catch (error) {
      log.error(`Failed to move task ${id}`, error);
      return c.json({ error: 'Failed to move task' }, 500);
    }
  }),
);

// ============================================================================
// POST /tasks/reorder — Batch reorder tasks
// ============================================================================

app.post(
  '/reorder',
  can('edit'),
  asyncHandler(async (c) => {
    try {
      const body = await c.req.json().catch(() => null);
      if (body === null || typeof body !== 'object') {
        return c.json({ error: 'Validation failed', message: 'Request body must be JSON' }, 400);
      }

      const parsed = ReorderTasksSchema.safeParse((body as { updates?: unknown }).updates ?? body);
      if (!parsed.success) {
        return c.json({ error: 'Validation failed', ...formatZodError(parsed.error) }, 400);
      }

      const updates = parsed.data;

      for (const u of updates) {
        const existing = await tasks.get(u.id);
        if (existing) {
          // Skip cards that left the column during the reorder, just like deleted cards.
          await saveIfUnchanged(
            u.id,
            existing,
            {
              ...normaliseTask(existing as RawKvTask),
              sort_order: u.sort_order,
              updated_at: nextStamp(existing),
            },
            c.get('userId'),
          );
        }
      }

      log.info(`Reordered ${updates.length} tasks`);
      return c.json({ success: true });
    } catch (error) {
      log.error('Failed to reorder tasks', error);
      return c.json({ error: 'Failed to reorder tasks' }, 500);
    }
  }),
);

// ============================================================================
// POST /tasks/:id/duplicate — Duplicate a task
// ============================================================================

app.post(
  '/:id/duplicate',
  can('create'),
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!id) return c.json({ error: 'Missing id' }, 400);
    try {
      const original = await tasks.get(id);
      if (!original) {
        return c.json({ error: 'Task not found' }, 404);
      }

      const norm = normaliseTask(original as RawKvTask);
      if (isWaiting(norm.status)) norm.status = 'new';
      delete norm.completedAt;
      const now = new Date().toISOString();
      const newId = crypto.randomUUID();

      // Get next sort_order
      let nextSort = 0;
      try {
        const allRaw = await kv.getByPrefix('task:');
        if (Array.isArray(allRaw)) {
          const maxSort = allRaw
            .filter((t: RawKvTask) => t && t.status === norm.status)
            .reduce(
              (max: number, t: RawKvTask) =>
                Math.max(max, (t.sort_order ?? t.sortOrder ?? 0) as number),
              -1,
            );
          nextSort = maxSort + 1;
        }
      } catch (err) {
        // Best-effort fallback to default sort order — log the KV failure
        // instead of swallowing it silently.
        log.warn('Failed to compute next sort_order; using default', { error: String(err) });
      }

      delete norm.assigneeId;
      delete norm.assigneeInitials;
      delete norm.createdBy;
      delete norm._nw_actor;
      const duplicate = {
        ...norm,
        ...unassigned,
        ...noWait,
        ...noApproval,
        created_by: c.get('userId'),
        id: newId,
        title: `${norm.title} (Copy)`,
        created_at: now,
        updated_at: now,
        completed_at: null,
        sort_order: nextSort,
      };

      if (!(await tasks.putIfAbsent(newId, duplicate)))
        return c.json({ error: 'This task already exists.' }, 409);
      log.info(`Duplicated task ${id} → ${newId}`);
      return c.json(normaliseTask(duplicate as unknown as RawKvTask), 201);
    } catch (error) {
      log.error(`Failed to duplicate task ${id}`, error);
      return c.json({ error: 'Failed to duplicate task' }, 500);
    }
  }),
);

// ============================================================================
// POST /tasks/:id/archive — Archive a task
// ============================================================================

app.post(
  '/:id/archive',
  can('edit'),
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!id) return c.json({ error: 'Missing id' }, 400);
    try {
      const existing = await tasks.get(id);
      if (!existing) {
        return c.json({ error: 'Task not found' }, 404);
      }
      if (isWaiting(existing.status)) return c.json({ error: 'Resume this task first.' }, 409);

      const updated = {
        ...normaliseTask(existing as RawKvTask),
        status: 'archived',
        updated_at: nextStamp(existing),
      };

      if (!(await saveIfUnchanged(id, existing, updated, c.get('userId')))) {
        return c.json({ error: 'The task changed. Refresh it before saving.' }, 409);
      }
      log.info(`Archived task ${id}`);
      return c.json(normaliseTask(updated as unknown as RawKvTask));
    } catch (error) {
      log.error(`Failed to archive task ${id}`, error);
      return c.json({ error: 'Failed to archive task' }, 500);
    }
  }),
);

// ============================================================================
// POST /tasks/:id/unarchive — Unarchive a task
// ============================================================================

app.post(
  '/:id/unarchive',
  can('edit'),
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!id) return c.json({ error: 'Missing id' }, 400);
    try {
      const existing = await tasks.get(id);
      if (!existing) {
        return c.json({ error: 'Task not found' }, 404);
      }
      if (isWaiting(existing.status)) return c.json({ error: 'Resume this task first.' }, 409);

      const body = await c.req.json().catch(() => ({}));
      if (isWaiting(body?.status))
        return c.json({ error: 'Set the follow-up after restoring the task.' }, 400);
      const parsed = UnarchiveTaskSchema.safeParse(body);
      const newStatus = parsed.success ? parsed.data.status : 'new';

      // Get next sort_order
      let nextSort = 0;
      try {
        const allRaw = await kv.getByPrefix('task:');
        if (Array.isArray(allRaw)) {
          const maxSort = allRaw
            .filter((t: RawKvTask) => t && t.status === newStatus)
            .reduce(
              (max: number, t: RawKvTask) =>
                Math.max(max, (t.sort_order ?? t.sortOrder ?? 0) as number),
              -1,
            );
          nextSort = maxSort + 1;
        }
      } catch (err) {
        // Best-effort fallback to default sort order — log the KV failure
        // instead of swallowing it silently.
        log.warn('Failed to compute next sort_order; using default', { error: String(err) });
      }

      const updated = {
        ...normaliseTask(existing as RawKvTask),
        ...(newStatus !== 'completed' && noApproval),
        status: newStatus,
        sort_order: nextSort,
        updated_at: nextStamp(existing),
      };

      if (!(await saveIfUnchanged(id, existing, updated, c.get('userId')))) {
        return c.json({ error: 'The task changed. Refresh it before saving.' }, 409);
      }
      log.info(`Unarchived task ${id} to ${newStatus}`);
      return c.json(normaliseTask(updated as unknown as RawKvTask));
    } catch (error) {
      log.error(`Failed to unarchive task ${id}`, error);
      return c.json({ error: 'Failed to unarchive task' }, 500);
    }
  }),
);

export default app;
