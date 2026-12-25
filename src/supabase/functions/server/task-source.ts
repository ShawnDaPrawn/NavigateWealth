/**
 * Where a task came from: the card's "From" line.
 *
 * Each path that creates a task records its source. Neither create nor PATCH
 * accepts one, so a person cannot change it. Tasks saved before the source was
 * recorded still say where they came from through their author and tags.
 */

export const taskSourceKinds = [
  'manual',
  'copy',
  'note',
  'ask_vasco',
  'compliance',
  'issue',
  'email',
  'agent',
  'submission',
] as const;
export type TaskSourceKind = (typeof taskSourceKinds)[number];

export interface TaskSource {
  kind: TaskSourceKind;
  /** The ID of the record the task came from, where it has one. */
  ref?: string;
  /** The conversation an email belongs to. Stored to find its other cards, never sent to a screen. */
  thread?: string;
  /** The connected agent that made the task, by the name it had then. */
  agent?: string;
}

// The automatic authors. Pinned against each module's own constant in tests.
const AUTHORS: Record<string, { kind: TaskSourceKind; name: string }> = {
  'ask-vasco': { kind: 'ask_vasco', name: 'Ask Vasco' },
  'compliance-automation': { kind: 'compliance', name: 'Compliance alerts' },
  'issue-manager-automation': { kind: 'issue', name: 'Issue manager' },
  submissions: { kind: 'submission', name: 'Submissions' },
};

/** The name task history shows for an automatic author. */
export const automaticAuthor = (id: string) =>
  Object.hasOwn(AUTHORS, id) ? AUTHORS[id].name : undefined;

const isKind = (value: unknown): value is TaskSourceKind =>
  taskSourceKinds.some((kind) => kind === value);

export function taskSource(raw: Record<string, unknown>): TaskSource {
  const stored = raw.source as Partial<TaskSource> | null | undefined;
  if (stored && typeof stored === 'object' && isKind(stored.kind)) {
    const text = (field: 'ref' | 'agent') =>
      typeof stored[field] === 'string' && stored[field] ? { [field]: stored[field] } : {};
    return { kind: stored.kind, ...text('ref'), ...text('agent') };
  }
  const author = String(raw.created_by ?? raw.createdBy ?? '');
  if (Object.hasOwn(AUTHORS, author)) return { kind: AUTHORS[author].kind };
  const tags = Array.isArray(raw.tags) ? raw.tags : [];
  // The email routine writes tasks with no author and an "email" tag.
  if (tags.includes('email') && !author) return { kind: 'email' };
  if (tags.includes('from-note')) return { kind: 'note' };
  return { kind: 'manual' };
}
