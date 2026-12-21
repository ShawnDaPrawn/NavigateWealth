/** Who made a task, where it came from and when: the line under the task's title. */
import { format, isValid, parseISO } from 'date-fns';
import type { Task, TaskSourceKind } from './types';

const FROM: Record<TaskSourceKind, string | null> = {
  manual: null,
  copy: 'another task',
  note: 'a note',
  ask_vasco: 'Ask Vasco',
  compliance: 'a compliance alert',
  issue: 'the issue manager',
  email: 'an email',
};

/** The board card's short form, such as "From an email, 7 Dec". None for a task typed in. */
export function fromLabel(task: Pick<Task, 'created_at' | 'source'>): string | null {
  const kind = task.source?.kind ?? 'manual';
  const from = Object.hasOwn(FROM, kind) ? FROM[kind] : null;
  if (!from) return null;
  const created = parseISO(task.created_at ?? '');
  const label = (kind === 'copy' ? 'Copied from ' : 'From ') + from;
  return isValid(created) ? `${label}, ${format(created, 'd MMM')}` : label;
}

/** `name` is the creator's, when they are a member of staff the viewer can see. */
export function originLine(
  task: Pick<Task, 'created_at' | 'source'>,
  name?: string | null,
): string {
  const kind = task.source?.kind ?? 'manual';
  const from = Object.hasOwn(FROM, kind) ? FROM[kind] : null;
  const created = parseISO(task.created_at ?? '');
  return [
    kind === 'copy' ? 'Copied' : 'Created',
    name && `by ${name}`,
    from && `from ${from}`,
    isValid(created) && `on ${format(created, 'd MMM yyyy')}`,
  ]
    .filter(Boolean)
    .join(' ');
}
