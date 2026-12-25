import { recipientFor } from './client-adviser-recipient.ts';
import { getTaskDirectory } from './task-directory.ts';
import type { KvTask } from './tasks-types.ts';

type Roles = Pick<KvTask, 'assignee_id' | 'collaborator_ids' | 'reviewer_id'>;
type Assignment = Roles & Pick<KvTask, 'assigned_by' | 'assignee_initials' | 'assignment_history'>;

export const unassigned = {
  assignee_id: null,
  assignee_initials: null,
  collaborator_ids: [],
  reviewer_id: null,
  assigned_by: null,
  assignment_history: [],
};

/** The owner of a new task that names none: whoever made it, if they can hold tasks. */
export async function defaultOwner(actor: string) {
  const { people } = await getTaskDirectory(actor);
  return people.some((person) => person.id === actor) ? actor : null;
}

/** The client's adviser, when that person can hold tasks. */
export async function adviserOwner(clientId: string) {
  const { id } = await recipientFor(clientId);
  if (!id) return null;
  const { people } = await getTaskDirectory(id);
  return people.find((person) => person.id === id) ?? null;
}

export async function assignmentChange(
  input: Roles & { expected_updated_at?: string },
  actor: string,
  at: string,
  current?: KvTask,
): Promise<{ fields: Assignment } | { status: 400 | 409; error: string }> {
  const from = current?.assignee_id ?? null;
  const to = input.assignee_id === undefined ? from : input.assignee_id;
  const previous = current?.collaborator_ids ?? [];
  const collaborators = input.collaborator_ids ?? previous;
  const reviewer = current?.reviewer_id ?? null;
  const review = input.reviewer_id === undefined ? reviewer : input.reviewer_id;
  const clearInitials = input.assignee_id === null && !!current?.assignee_initials;
  const changed =
    from !== to ||
    clearInitials ||
    review !== reviewer ||
    collaborators.length !== previous.length ||
    collaborators.some((id, i) => id !== previous[i]);
  if (
    current &&
    (changed || input.expected_updated_at !== undefined) &&
    current.updated_at !== input.expected_updated_at
  ) {
    return { status: 409, error: 'The task changed. Refresh it before assigning people.' };
  }
  if (!changed) return { fields: current ? {} : unassigned };

  // The reviewer may also own the task: self-assigned work is self-approved.
  const ids = [...collaborators, ...(to ? [to] : [])];
  if (new Set(ids).size !== ids.length) {
    return { status: 400, error: 'Choose a different person for each role.' };
  }
  const { people } = await getTaskDirectory(actor);
  const staff = new Map(people.map((person) => [person.id, person]));
  // Keep a retired member in an unchanged role, never grant them a new one.
  if (
    (to && from !== to && !staff.has(to)) ||
    (review && review !== reviewer && !staff.has(review)) ||
    collaborators.some((id) => !previous.includes(id) && !staff.has(id))
  ) {
    return { status: 400, error: 'Choose active staff with To-Do access.' };
  }

  if (review && review !== reviewer && staff.get(review)?.canReview === false) {
    return { status: 400, error: 'Choose a reviewer with To-Do edit access.' };
  }
  const roles = { collaborator_ids: collaborators, reviewer_id: review };
  const event = {
    at,
    by: actor,
    by_name: staff.get(actor)?.name ?? 'Staff member',
    from,
    to,
    ...roles,
  };
  return {
    fields: {
      ...roles,
      assignee_id: to,
      assignee_initials:
        from === to && !clearInitials
          ? (current?.assignee_initials ?? null)
          : to
            ? staff.get(to)!.initials
            : null,
      assigned_by:
        from === to && !clearInitials ? (current?.assigned_by ?? null) : to ? actor : null,
      assignment_history: [...(current?.assignment_history ?? []), event],
    },
  };
}
