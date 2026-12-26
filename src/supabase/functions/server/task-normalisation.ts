import { saToday } from '../../../shared/compliance/calendar.ts';
import type { KvTask, RawKvTask } from './tasks-types.ts';
import { taskSource } from './task-source.ts';

/** Normalise a task coming out of KV so field names match the frontend contract (snake_case). */
export function normaliseTask(raw: RawKvTask): KvTask {
  if (!raw || typeof raw !== 'object') return raw as unknown as KvTask;
  const { _nw_actor: _actor, reminderFrequency, ...r } = raw as Record<string, unknown>;
  return {
    ...(r as unknown as KvTask),
    // Ensure snake_case fields exist (handle legacy camelCase data)
    due_date: (r.due_date ?? r.dueDate ?? null) as string | null | undefined,
    is_template: (r.is_template ?? r.isTemplate ?? false) as boolean,
    assignee_initials: (r.assignee_initials ?? r.assigneeInitials ?? null) as
      string | null | undefined,
    assignee_id: (r.assignee_id ?? r.assigneeId ?? null) as string | null | undefined,
    created_by: (r.created_by ?? r.createdBy ?? '') as string,
    source: taskSource(r),
    created_at: (r.created_at ?? r.createdAt ?? new Date().toISOString()) as string,
    updated_at: (r.updated_at ?? r.updatedAt ?? new Date().toISOString()) as string,
    completed_at: (r.completed_at ?? r.completedAt ?? null) as string | null | undefined,
    sort_order: (r.sort_order ?? r.sortOrder ?? 0) as number,
    // Null explicitly disables a reminder. Do not put the legacy alias back on the next save.
    reminder_frequency: (r.reminder_frequency === undefined
      ? (reminderFrequency ?? null)
      : r.reminder_frequency) as string | null,
    last_reminder_sent: (r.last_reminder_sent ?? r.lastReminderSent ?? null) as
      string | null | undefined,
    tags: (Array.isArray(r.tags) ? r.tags : []) as string[],
    category: (r.category ?? null) as string | null | undefined,
    priority: (r.priority ?? 'medium') as KvTask['priority'],
    status: (r.status ?? 'new') as KvTask['status'],
    description: (r.description ?? null) as string | null | undefined,
  };
}

/** A template has no live deadline. Resolve legacy spellings and instants in the same
 * calendar used for date-only deadlines, independent of the server's timezone. */
export function taskDueDay(task: {
  due_date?: unknown;
  dueDate?: unknown;
  is_template?: unknown;
  isTemplate?: unknown;
}): string | null {
  if (task.is_template ?? task.isTemplate) return null;
  const due = task.due_date ?? task.dueDate;
  if (typeof due !== 'string') return null;
  const time = Date.parse(due);
  return Number.isFinite(time) ? saToday(new Date(time)) : null;
}
