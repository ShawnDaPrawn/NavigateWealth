/**
 * `create_task`: an agent puts a new card in To do, for an email or because
 * someone asked it to. Its own switch (Agent Hub → Agents → Change → Make tasks)
 * turns it on, and it gives the agent nothing else: the card is not the agent's
 * to work on until a person gives it the card.
 *
 * One email makes one card. The card's ID comes from the email's, so two runs
 * at the same moment cannot make two, and cards the older email routine made
 * are found by their tag (`check_new_card`).
 */
import { SITE_ORIGIN } from '../../../utils/siteOrigin.ts';
import { cardText } from './agent-text.ts';
import { checkNewCard } from './repositories/task-agents.ts';
import { insertTaskWithSteps, tasks } from './repositories/tasks-repository.ts';
import type { StoredConnection } from './repositories/vault-store.ts';
import { sha256Hex } from './sha256.ts';
import { unassigned } from './task-assignments.ts';
import type { KvTask } from './tasks-types.ts';
import { checked, event, TaskToolError } from './vault-task-tools.ts';

/** More in 24 hours is a run gone wrong: the busiest day so far had 14. */
export const CARDS_PER_DAY = 50;

export interface CreateTaskArgs {
  title: string;
  description?: string;
  due?: string;
  priority: 'low' | 'medium' | 'high';
  steps: string[];
  email?: { message_id: string; conversation_id?: string };
  separate: boolean;
  dry_run: boolean;
}

/** The same words always give the same ID, in the shape of any other task's. */
async function idFor(words: string) {
  const hex = await sha256Hex('create_task:' + words);
  const variant = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '5' + hex.slice(13, 16),
    variant + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-');
}

/** South Africa is UTC+2 all year. */
const officeDay = (at: Date) => new Date(at.getTime() + 2 * 3_600_000).toISOString().slice(0, 10);

const COLUMN: Record<string, string> = {
  awaiting_approval: 'in review',
  completed: 'completed',
  archived: 'archived',
};
const shown = ({
  title,
  status,
  created,
}: {
  title?: unknown;
  status?: unknown;
  created?: unknown;
}) => ({
  title: cardText(String(title ?? '')),
  status: COLUMN[String(status)] ?? 'to do',
  created,
});

export async function createTask(conn: StoredConnection, args: CreateTaskArgs) {
  const { title, description, steps, email } = args;
  for (const text of [title, description ?? '', ...steps]) checked(text);

  const now = new Date();
  const id = await idFor(
    email
      ? 'email:' + email.message_id
      : [conn.id, officeDay(now), title.toLowerCase().replace(/\s+/g, ' ')].join(':'),
  );
  const [before, made] = await Promise.all([
    tasks.get(id),
    checkNewCard(conn.id, email?.message_id ?? null, email?.conversation_id ?? null),
  ]);
  const again = (cards: ReturnType<typeof shown>[]) => ({
    created: false,
    already: cards,
    next: email
      ? 'This email already has a card, so none was made. Leave it.'
      : 'You already made this card today, so none was made. Leave it.',
  });
  const same = made.cards.filter((card) => card.same);
  if (same.length) return again(same.map(shown));
  if (before) return again([shown({ ...before, created: before.created_at })]);
  if (made.cards.length && !args.separate)
    return {
      created: false,
      already: made.cards.map(shown),
      next: 'An earlier email in this conversation already has a card, so none was made. If this email asks for something that card does not cover, call create_task again with separate set to true. If not, leave it.',
    };
  if (made.today >= CARDS_PER_DAY)
    throw new TaskToolError(
      `You have made ${made.today} cards in the last 24 hours, which is the most allowed. Stop, and tell the person you work for.`,
    );
  if (args.dry_run) return { created: false, checked: true };

  const at = now.toISOString();
  const task: KvTask = {
    id,
    title,
    description: description || null,
    status: 'new',
    priority: args.priority,
    reminder_frequency: null,
    last_reminder_sent: null,
    is_template: false,
    due_date: args.due ?? null,
    ...unassigned,
    tags: [],
    category: null,
    created_by: conn.id,
    source: email
      ? { kind: 'email', ref: email.message_id, thread: email.conversation_id, agent: conn.name }
      : { kind: 'agent', agent: conn.name },
    created_at: at,
    updated_at: at,
    completed_at: null,
    // First in To do, where the office sees it.
    sort_order: made.top - 1,
  };
  const row = { ...task };
  const created = steps.length
    ? await insertTaskWithSteps(
        row,
        steps.map((text) => ({ id: crypto.randomUUID(), text, completed: false })),
      )
    : await tasks.putIfAbsent(id, row);
  // Another run of the same work got there first.
  if (!created) return again([shown({ title, status: 'new', created: at })]);
  await event(conn, 'Made a task', 'task ' + id);
  return {
    created: true,
    link: `${SITE_ORIGIN}/admin?module=tasks&task=${id}`,
    next: 'The card is in To do for the office. It is not yours to work on unless a person gives it to you.',
  };
}
