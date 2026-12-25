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
  agent: null,
  submission: 'a submission',
};

/** The board card's short form, such as "From an email, 7 Dec". None for a task someone typed in. */
export function fromLabel(task: Pick<Task, 'created_at' | 'source'>): string | null {
  const kind = task.source?.kind ?? 'manual';
  const from = Object.hasOwn(FROM, kind) ? FROM[kind] : null;
  const agent = kind === 'agent' && task.source?.agent;
  if (!from && !agent) return null;
  const created = parseISO(task.created_at ?? '');
  const label = agent ? 'Made by ' + agent : (kind === 'copy' ? 'Copied from ' : 'From ') + from;
  return isValid(created) ? `${label}, ${format(created, 'd MMM')}` : label;
}

/**
 * `name` is the creator's, when they are a member of staff the viewer can see.
 * A task a connected agent made names the agent.
 */
export function originLine(
  task: Pick<Task, 'created_at' | 'source'>,
  name?: string | null,
): string {
  const kind = task.source?.kind ?? 'manual';
  const from = Object.hasOwn(FROM, kind) ? FROM[kind] : null;
  const created = parseISO(task.created_at ?? '');
  const maker = name || task.source?.agent;
  return [
    kind === 'copy' ? 'Copied' : 'Created',
    maker && `by ${maker}`,
    from && `from ${from}`,
    isValid(created) && `on ${format(created, 'd MMM yyyy')}`,
  ]
    .filter(Boolean)
    .join(' ');
}
