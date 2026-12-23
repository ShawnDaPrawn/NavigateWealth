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
import clientRoutes from './task-client-routes.ts';
import { currentLink, linkNewTask, updateTimes } from './repositories/task-activity.ts';
import { getTaskDirectory } from './task-directory.ts';
import { assignmentChange, defaultOwner, unassigned } from './task-assignments.ts';
import { emailReviewer } from './task-review-email.ts';
import { noApproval, noWait, transition } from './task-transitions.ts';
import {
  tasks,
  insertTaskWithSteps,
  boardRows,
  taskCounts,
  nextTaskOrder,
  type StoredTask,
} from './repositories/tasks-repository.ts';
import { taskChecklists } from './repositories/task-checklist-repository.ts';
import { boardAgents } from './repositories/task-agents.ts';
import { taskComments } from './repositories/task-comments-repository.ts';
import { isWaiting, type KvTask, type RawKvTask } from './tasks-types.ts';
import { saToday } from '../../../shared/compliance/calendar.ts';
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
app.route('/', clientRoutes);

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
      const tasks: KvTask[] = [];
      for await (const row of boardRows()) {
        if (row.id && row.title) tasks.push(normaliseTask(row));
      }
      tasks.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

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
      // A card shows how far its checklist has got. The board still loads without it.
      try {
        const open = tasks.filter((t) => t.status !== 'archived').map((t) => t.id);
        const progress = await taskChecklists.progress(open);
        for (const task of tasks) {
          const counts = progress.get(task.id);
          if (counts) task.checklist_progress = counts;
        }
      } catch {
        log.warn('Task checklist counts unavailable');
      }
      // And which agent has it. A card made again under the same id is not the agent's.
      try {
        const agents = await boardAgents();
        for (const task of tasks) {
          const held = agents.get(task.id);
          if (held?.created === task.created_at)
            task.agent = { name: held.name, state: held.state, since: held.since };
        }
      } catch {
        log.warn('Task agents unavailable');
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

app.get(
  '/stats',
  can('view'),
  asyncHandler(async (c) => {
    try {
      return c.json(await taskCounts());
    } catch (error) {
      log.error('Failed to compute task stats', error);
      return c.json({ error: 'Failed to compute task stats' }, 500);
    }
  }),
);

// ============================================================================
// GET /tasks/due-today — Dashboard widget
// ============================================================================

const weight = { critical: 4, high: 3, medium: 2, low: 1 };
function byDueDateAndPriority(a: KvTask, b: KvTask) {
  const first = a.due_date ? Date.parse(a.due_date) : Number.MAX_SAFE_INTEGER;
  const second = b.due_date ? Date.parse(b.due_date) : Number.MAX_SAFE_INTEGER;
  if (first !== second) return first - second;
  return (weight[b.priority] || 0) - (weight[a.priority] || 0);
}

app.get(
  '/due-today',
  can('view'),
  asyncHandler(async (c) => {
    log.info('Fetching pending tasks from KV store');

    try {
      // Keep the legacy upcoming preview for existing callers. The dashboard
      // needs every open deadline on the Johannesburg day before slicing its cards.
      const today = c.req.query('scope') === 'today' ? saToday() : null;
      const tasksDueToday: KvTask[] = [];
      for await (const row of boardRows()) {
        if (row.status === 'completed' || row.status === 'archived') continue;
        const task = normaliseTask(row);
        if (today) {
          const due = Date.parse(task.due_date ?? '');
          if (!Number.isFinite(due) || saToday(new Date(due)) !== today || task.is_template)
            continue;
        }
        tasksDueToday.push(task);
        if (!today) {
          tasksDueToday.sort(byDueDateAndPriority);
          if (tasksDueToday.length > 10) tasksDueToday.pop();
        }
      }
      if (today) tasksDueToday.sort(byDueDateAndPriority);

      return c.json({ success: true, data: tasksDueToday, count: tasksDueToday.length });
    } catch (error) {
      log.error('Failed to fetch tasks due today', error);
      return c.json({ success: false, error: 'Failed to fetch tasks', data: [], count: 0 }, 500);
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

      const tasksInRange: KvTask[] = [];
      for await (const row of boardRows()) {
        if (row.status === 'archived') continue;
        const due = row.due_date || row.dueDate;
        if (!due) continue;
        const date = new Date(due);
        if (date >= startDate && date <= endDate) tasksInRange.push(normaliseTask(row));
      }
      tasksInRange.sort((a, b) => Date.parse(a.due_date!) - Date.parse(b.due_date!));

      return c.json({ success: true, data: tasksInRange, count: tasksInRange.length });
    } catch (error) {
      log.error('Failed to fetch tasks by date', error);
      return c.json(
        { success: false, error: 'Failed to fetch tasks by date', data: [], count: 0 },
        500,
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
      // A task reaches Completed only by approval in Review.
      if (status === 'completed') return c.json({ error: 'A new task starts in To do.' }, 400);
      const actor = c.get('userId');
      // A new task belongs to its creator unless they chose someone, or nobody.
      const owner =
        input.assignee_id === undefined && !input.is_template
          ? await defaultOwner(actor)
          : input.assignee_id;
      const assignment = await assignmentChange({ ...input, assignee_id: owner }, actor, now);
      if ('error' in assignment) return c.json({ error: assignment.error }, assignment.status);

      // Compute next sort_order for the target status column
      const nextSort = await nextTaskOrder(status);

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
        source: { kind: 'manual' } as const,
        created_at: now,
        updated_at: now,
        completed_at: null,
        sort_order: nextSort,
      };

      const created = input.checklist?.length
        ? await insertTaskWithSteps(task, input.checklist)
        : await tasks.putIfAbsent(id, task);
      if (!created) return c.json({ error: 'This task already exists.' }, 409);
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
      const superAdmin = ['super-admin', 'super_admin'].includes(c.get('userRole'));
      const result = await transition(current, parsed.data, c.get('userId'), now, superAdmin);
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
      // A null due_date must not fall back to the original camelCase deadline.
      delete current.dueDate;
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
      if (updated.status === 'awaiting_approval' && existing.status !== updated.status)
        await emailReviewer(id, { id: c.get('userId') });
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
      // A task reaches Completed only by approval in Review (PATCH).
      if (status === 'completed' && existing.status !== 'completed') {
        return c.json({ error: 'Send this task for review first.' }, 400);
      }
      const now = nextStamp(existing);

      const updates = {
        ...normaliseTask(existing as RawKvTask),
        // Reopening a completed task clears its approval and its review note.
        ...((status === 'new' || status === 'in_progress') && { ...noApproval, ...noWait }),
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
      // A copy starts in To do: it has not been reviewed.
      if (isWaiting(norm.status) || norm.status === 'completed' || norm.status === 'archived')
        norm.status = 'new';
      delete norm.completedAt;
      const now = new Date().toISOString();
      const newId = crypto.randomUUID();

      // Get next sort_order
      const nextSort = await nextTaskOrder(norm.status);

      delete norm.assigneeId;
      delete norm.assigneeInitials;
      delete norm.createdBy;
      delete norm._nw_actor;
      // The person who copies a task owns the copy.
      const actor = c.get('userId');
      const owner = norm.is_template ? null : await defaultOwner(actor);
      const assignment = await assignmentChange({ assignee_id: owner }, actor, now);
      if ('error' in assignment) return c.json({ error: assignment.error }, assignment.status);
      const duplicate = {
        ...norm,
        ...unassigned,
        ...assignment.fields,
        ...noWait,
        ...noApproval,
        created_by: actor,
        source: { kind: 'copy', ref: id } as const,
        id: newId,
        title: `${norm.title} (Copy)`,
        created_at: now,
        updated_at: now,
        completed_at: null,
        sort_order: nextSort,
      };

      if (!(await tasks.putIfAbsent(newId, duplicate)))
        return c.json({ error: 'This task already exists.' }, 409);
      // A copy is about the same client. A template has none.
      const link = norm.is_template ? null : await currentLink(id).catch(() => null);
      if (link?.clientId) await linkNewTask(newId, now, actor, link.clientId);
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
        // Only work archived straight from Completed may be restored to Completed.
        ...(existing.status !== 'completed' && { completed_at: null }),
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
      const current = normaliseTask(existing as RawKvTask);
      // Only a task that was completed before it was archived returns to Completed.
      if (newStatus === 'completed' && !current.completed_at) {
        return c.json({ error: 'Send this task for review first.' }, 400);
      }

      // Get next sort_order
      const nextSort = await nextTaskOrder(newStatus);

      const updated = {
        ...current,
        // Back in To do it is open work: no approval, review note or completion.
        ...(newStatus !== 'completed' && { ...noApproval, ...noWait, completed_at: null }),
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
