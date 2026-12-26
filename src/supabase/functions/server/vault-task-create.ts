/**
 * `create_task`: an agent puts a new card in To do, for an email or because
 * someone asked it to. Its own switch (Agent Hub → Agents → Change → Make tasks)
 * turns it on, and it gives the agent nothing else: the card is not the agent's
 * to work on until a person gives it the card.
 *
 * One email makes one card. The card's ID comes from the email's, and the
 * database looks and saves in one step (`create_agent_card`), so two runs at the
 * same moment cannot make two. Cards the older email routine made are found by
 * their tag.
 *
 * When the sender is a client, the card is linked to them and goes to their
 * adviser. The agent is not told: it could otherwise ask who is on the book.
 */
import { SITE_ORIGIN } from '../../../utils/siteOrigin.ts';
import { cardText } from './agent-text.ts';
import { linkNewTask } from './repositories/task-activity.ts';
import { createAgentCard } from './repositories/task-agents.ts';
import type { StoredConnection } from './repositories/vault-store.ts';
import { stableUuid } from './stable-uuid.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { adviserOwner, unassigned } from './task-assignments.ts';
import { clientByEmail } from './task-client.ts';
import type { KvTask } from './tasks-types.ts';
import { checked, event, TaskToolError } from './vault-task-tools.ts';

const log = createModuleLogger('vault-task-create');

/** More in 24 hours, with either tool, is a run gone wrong: the busiest day so far had 14. */
export const CARDS_PER_DAY = 50;

export const dayIsFull = () =>
  new TaskToolError(
    `You have made ${CARDS_PER_DAY} cards in the last 24 hours, which is the most allowed. Stop, and tell the person you work for.`,
  );

export interface CreateTaskArgs {
  title: string;
  description?: string;
  due?: string;
  priority: 'low' | 'medium' | 'high';
  steps: string[];
  email?: { message_id: string; conversation_id?: string; from?: string };
  separate: boolean;
  dry_run: boolean;
}

/** South Africa is UTC+2 all year. */
const officeDay = (at: Date) => new Date(at.getTime() + 2 * 3_600_000).toISOString().slice(0, 10);

const COLUMN: Record<string, string> = {
  awaiting_approval: 'in review',
  completed: 'completed',
  archived: 'archived',
};
export const columnName = (status: string) => COLUMN[status] ?? 'to do';

/** What an agent is told of a card it made, once Activity has it. */
export async function cardMade(conn: StoredConnection, id: string, from = '') {
  await event(conn, 'Made a task', 'task ' + id + from);
  return {
    created: true,
    link: `${SITE_ORIGIN}/admin?module=tasks&task=${id}`,
    next: 'The card is in To do for the office. It is not yours to work on unless a person gives it to you.',
  };
}

/**
 * The client who sent the email, and their adviser if that person uses To-Do.
 * A card with neither is still a card: a failure here never stops it.
 */
async function senderOf(address: string | undefined) {
  const nobody = { clientId: null, owner: null };
  if (!address) return nobody;
  try {
    const client = await clientByEmail(address);
    if (!client) return nobody;
    return { clientId: client.id, owner: await adviserOwner(client.id) };
  } catch (error) {
    log.warn('Could not look up who sent an email', {
      error: error instanceof Error ? error.message : String(error),
    });
    return nobody;
  }
}

export async function createTask(conn: StoredConnection, args: CreateTaskArgs) {
  const { title, description, steps, email } = args;
  for (const text of [title, description ?? '', ...steps]) checked(text);

  const now = new Date();
  const at = now.toISOString();
  const id = await stableUuid(
    'create_task:' +
      (email
        ? 'email:' + email.message_id
        : [conn.id, officeDay(now), title.toLowerCase().replace(/\s+/g, ' ')].join(':')),
  );
  const { clientId, owner } = await senderOf(args.dry_run ? undefined : email?.from);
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
    assignee_id: owner?.id ?? null,
    assignee_initials: owner?.initials ?? null,
    tags: [],
    category: null,
    created_by: conn.id,
    source: email
      ? { kind: 'email', ref: email.message_id, thread: email.conversation_id, agent: conn.name }
      : { kind: 'agent', agent: conn.name },
    created_at: at,
    updated_at: at,
    completed_at: null,
    // The database puts it first in To do, where the office sees it.
    sort_order: 0,
  };
  const { made, why, cards } = await createAgentCard(
    conn.id,
    task,
    steps.map((text) => ({ id: crypto.randomUUID(), text, completed: false })),
    { separate: args.separate, limit: CARDS_PER_DAY, dryRun: args.dry_run },
  );
  if (made) {
    if (clientId) await linkNewTask(id, at, conn.id, clientId);
    return cardMade(conn, id);
  }
  if (why === 'checked') return { created: false, checked: true };
  if (why === 'limit') throw dayIsFull();
  let next = 'You already made this card today, so none was made. Leave it.';
  if (why === 'conversation')
    next =
      'An earlier email in this conversation already has a card, so none was made. If this email asks for something that card does not cover, call create_task again with separate set to true. If not, leave it.';
  else if (email) next = 'This email already has a card, so none was made. Leave it.';
  return {
    created: false,
    already: (cards ?? []).map((card) => ({
      title: cardText(card.title ?? ''),
      status: columnName(card.status),
      created: card.created,
    })),
    next,
  };
}
