import type { Task, TaskPerson } from './types';

export const TASK_VIEWS = [
  { value: 'all', label: 'All tasks' },
  { value: 'mine', label: 'My tasks' },
  { value: 'delegated', label: 'Delegated by me' },
  { value: 'unassigned', label: 'Unassigned' },
];

export function tasksForScope(tasks: Task[], scope: string, selfId?: string) {
  switch (scope) {
    case 'all':
      return tasks;
    case 'mine':
      return selfId
        ? tasks.filter(
            (t) =>
              t.assignee_id === selfId ||
              t.reviewer_id === selfId ||
              t.collaborator_ids?.includes(selfId),
          )
        : [];
    case 'delegated':
      return selfId
        ? tasks.filter((t) => t.assigned_by === selfId && t.assignee_id && t.assignee_id !== selfId)
        : [];
    case 'unassigned':
      return tasks.filter((t) => !t.assignee_id);
    default:
      return tasks.filter((t) => t.assignee_id && scope === 'owner-' + t.assignee_id);
  }
}

// Open work is counted once against the responsible owner. Include staff with
// zero open tasks and keep departed owners' work reachable for reassignment.
export function getOwnerWorkload(tasks: Task[], people: TaskPerson[] = []) {
  const owners = new Map(people.map(({ id, name }) => [id, { name, open: 0 }]));
  for (const { assignee_id: id, assignee_initials, status } of tasks) {
    if (!id || status === 'archived') continue;
    const owner = owners.get(id) ?? { name: assignee_initials || 'Unavailable owner', open: 0 };
    if (status === 'new' || status === 'in_progress') owner.open++;
    owners.set(id, owner);
  }
  return owners;
}
