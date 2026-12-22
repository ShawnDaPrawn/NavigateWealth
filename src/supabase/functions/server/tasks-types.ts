/**
 * Task Domain Types (Server-Side)
 *
 * KV-persisted entity shape for tasks stored as `task:{uuid}`.
 *
 * @module tasks-types
 */

import type { BoardAgent } from '../../../shared/task-agents.ts';
import type { TaskSource } from './task-source.ts';

// ---------------------------------------------------------------------------
// Core Task Entity
// ---------------------------------------------------------------------------

export const waitingStatuses = [
  'waiting_client',
  'waiting_provider',
  'blocked',
  'awaiting_approval',
] as const;
export type WaitingStatus = (typeof waitingStatuses)[number];
export type TaskStatus = 'new' | 'in_progress' | 'completed' | 'archived' | WaitingStatus;
export const isWaiting = (status: unknown): status is WaitingStatus =>
  waitingStatuses.some((value) => status === value);
export type TaskPriority = 'critical' | 'high' | 'medium' | 'low';

export interface TaskAssignmentEvent {
  at: string;
  by: string;
  by_name: string;
  from: string | null;
  to: string | null;
  collaborator_ids: string[];
  reviewer_id: string | null;
}

export interface KvTask {
  id: string;
  title: string;
  description?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date?: string | null;
  follow_up_date?: string | null;
  waiting_reason?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  is_template?: boolean;
  assignee_initials?: string | null;
  assignee_id?: string | null;
  collaborator_ids?: string[];
  reviewer_id?: string | null;
  assigned_by?: string | null;
  assignment_history?: TaskAssignmentEvent[];
  created_by?: string;
  /** Recorded by the server when the task is created. */
  source?: TaskSource;
  created_at: string;
  updated_at: string;
  last_update_at?: string;
  /** Added by the board read: how many checklist steps are ticked. */
  checklist_progress?: { done: number; total: number };
  /** The agent the card is with, or that did it. The board read adds it. */
  agent?: BoardAgent;
  _nw_actor?: { id: string; at: string };
  completed_at?: string | null;
  sort_order: number;
  reminder_frequency?: string | null;
  last_reminder_sent?: string | null;
  tags?: string[];
  category?: string | null;
  // Legacy camelCase fields that may exist in KV
  dueDate?: string | null;
  isTemplate?: boolean;
  assigneeInitials?: string | null;
  assigneeId?: string | null;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  completedAt?: string | null;
  sortOrder?: number;
  reminderFrequency?: string | null;
  lastReminderSent?: string | null;
}

/**
 * A raw KV entry before normalisation — may have camelCase or snake_case
 * fields depending on when it was created. Always run through normaliseTask()
 * before returning to the frontend.
 */
export type RawKvTask = Record<string, unknown> & {
  id?: string;
  title?: string;
  status?: string;
  sort_order?: number;
  sortOrder?: number;
  due_date?: string;
  dueDate?: string;
  priority?: string;
};
