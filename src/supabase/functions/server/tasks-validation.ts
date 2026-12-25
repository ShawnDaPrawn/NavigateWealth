/**
 * Tasks Validation Schemas
 *
 * Zod schemas for all task mutation endpoints.
 * Read-only GET routes do not require body validation.
 *
 * P1 — Zod validation for tasks-routes.ts
 */

import { z } from 'npm:zod@4.6.7';
import { waitingStatuses } from './tasks-types.ts';
import { TASK_REMINDER_OPTIONS } from '../../../shared/task-reminders.ts';

// ============================================================================
// ENUMS
// ============================================================================

const directStatus = z.enum(['new', 'in_progress', 'completed', 'archived']);
export const TaskStatusSchema = z.enum([...directStatus.options, ...waitingStatuses]);

export const TaskPrioritySchema = z.enum(['low', 'medium', 'high', 'critical']);

// Keep legacy API intervals valid when an older task is resaved.
export const ReminderFrequencySchema = z
  .enum([...TASK_REMINDER_OPTIONS.map(({ value }) => value), 'biweekly', 'monthly'])
  .nullable()
  .optional();

// ============================================================================
// CREATE
// ============================================================================

// The directory is authoritative. Initials, identity and history come from the server.
const staffId = z.string().min(1).max(128);
const assignment = {
  assignee_id: staffId.nullable().optional(),
  collaborator_ids: z.array(staffId).max(20).optional(),
  reviewer_id: staffId.nullable().optional(),
};

const ChecklistItemSchema = z
  .object({
    id: z.string().min(1),
    text: z.string().min(1).max(500),
    completed: z.boolean().default(false),
  })
  .passthrough()
  // The database says who ticked a step (`save_task_checklist`). A request never does.
  .transform(({ done_by: _by, done_by_id: _id, done_at: _at, ...step }) => step);

export const SaveChecklistSchema = z.object({
  checklist: z.array(ChecklistItemSchema).max(100, 'Maximum 100 checklist items'),
  /** The list the person was looking at, so a save never undoes someone else's tick. */
  base: z.array(ChecklistItemSchema).max(100).optional(),
});

export const CreateTaskSchema = z.object({
  checklist: SaveChecklistSchema.shape.checklist.optional(),
  id: z.string().uuid().optional(),
  title: z.string().min(1, 'Title is required').max(500, 'Title is too long'),
  description: z.string().max(5000).nullable().optional(),
  status: directStatus.default('new'),
  priority: TaskPrioritySchema.default('medium'),
  due_date: z.string().nullable().optional(),
  ...assignment,
  tags: z.array(z.string().max(50)).max(20).default([]),
  category: z.string().max(100).nullable().optional(),
  is_template: z.boolean().default(false),
  reminder_frequency: ReminderFrequencySchema,
});

// ============================================================================
// UPDATE
// ============================================================================

export const UpdateTaskSchema = z
  .object({
    title: z.string().min(1, 'Title is required').max(500).optional(),
    description: z.string().max(5000).nullable().optional(),
    status: TaskStatusSchema.optional(),
    follow_up_date: z.iso.date().nullable().optional(),
    waiting_reason: z.string().trim().max(500).nullable().optional(),
    priority: TaskPrioritySchema.optional(),
    due_date: z.string().nullable().optional(),
    ...assignment,
    expected_updated_at: z.string().min(1).max(80).optional(),
    tags: z.array(z.string().max(50)).max(20).optional(),
    category: z.string().max(100).nullable().optional(),
    is_template: z.boolean().optional(),
    reminder_frequency: ReminderFrequencySchema,
    completed_at: z.string().nullable().optional(),
    sort_order: z.number().int().nonnegative().optional(),
  })
  .refine((data) => Object.keys(data).some((field) => field !== 'expected_updated_at'), {
    message: 'At least one field must be provided for update',
  });
export type TaskUpdate = z.infer<typeof UpdateTaskSchema>;

// ============================================================================
// MOVE
// ============================================================================

export const MoveTaskSchema = z.object({
  status: directStatus,
  sort_order: z.number().int().nonnegative().default(0),
});

// ============================================================================
// REORDER
// ============================================================================

export const ReorderTasksSchema = z
  .array(
    z.object({
      id: z.string().min(1),
      sort_order: z.number().int().nonnegative(),
    }),
  )
  .min(1, 'At least one task update is required');

// ============================================================================
// UNARCHIVE
// ============================================================================

export const UnarchiveTaskSchema = z.object({
  status: directStatus.exclude(['archived']).default('new'),
});

// ============================================================================
// DATE RANGE QUERY
// ============================================================================

export const DateRangeQuerySchema = z
  .object({
    start: z.string().min(1, 'start parameter is required'),
    end: z.string().min(1, 'end parameter is required'),
  })
  .refine(
    (data) => {
      const s = new Date(data.start);
      const e = new Date(data.end);
      return !isNaN(s.getTime()) && !isNaN(e.getTime());
    },
    { message: 'Invalid date parameters' },
  );
