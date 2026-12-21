/** A task's three roles as the task page edits them, and what changed. */
import type { Task } from '../types';
import type { Roles } from './TaskAssignments';

/** A new task starts with its creator as owner, when they can hold tasks. */
export function assignments(task?: Task | null, self?: string | null): Roles {
  if (!task) return { assignee_id: self ?? null, collaborator_ids: [], reviewer_id: null };
  return {
    // Undefined preserves an initials-only record. Null explicitly clears it.
    assignee_id: task?.assignee_id ?? (task?.assignee_initials ? undefined : null),
    collaborator_ids: task?.collaborator_ids ?? [],
    reviewer_id: task?.reviewer_id ?? null,
  };
}

export type AssignmentEdit = { base: Roles; value: Roles };

export function roleChanges(base: Roles, value: Roles) {
  const sameTeam =
    base.collaborator_ids.length === value.collaborator_ids.length &&
    base.collaborator_ids.every((id) => value.collaborator_ids.includes(id));
  return {
    ...(value.assignee_id !== base.assignee_id && { assignee_id: value.assignee_id }),
    ...(value.reviewer_id !== base.reviewer_id && { reviewer_id: value.reviewer_id }),
    ...(!sameTeam && { collaborator_ids: value.collaborator_ids }),
  };
}
