/**
 * The Agent Hub's task tools: a card a person gave this agent in To-Do.
 *
 * An agent reaches only cards given to it, only while a person has not taken
 * them back, and no tool completes one: `send_for_review` moves the card to
 * Review, where a person approves it or sends it back
 * (docs/runbooks/agent-tasks.md). Each call is in Agent Hub → Activity.
 */
import type { StoredConnection } from './repositories/vault-store.ts';
import {
  addAgentNote,
  agentTasks,
  openCard,
  sendCard,
  taskAgentView,
} from './repositories/task-agents.ts';
import { tasks } from './repositories/tasks-repository.ts';
import { carriesSecret, withoutNumbers } from './agent-text.ts';
import { getTaskDirectory } from './task-directory.ts';
import { recordEvent } from './vault-events.ts';
import { getSkill, SkillChangedError, SkillLookupError } from './vault-skill-library.ts';

export class TaskToolError extends Error {}

const GONE =
  'This card is not yours to work on now. It may have been taken back, put on hold or finished. Stop, and check my_tasks.';

const event = (conn: StoredConnection, action: string, detail: string) =>
  recordEvent({
    actorKind: 'connection',
    actorId: conn.id,
    actorName: conn.name,
    credentialId: null,
    credentialName: null,
    action,
    detail,
    outcome: 'ok',
  });

/** `my_tasks`: the cards waiting for this agent, oldest first. */
export async function myTasks(conn: StoredConnection) {
  const cards = await agentTasks(conn.id);
  return {
    tasks: cards.map(({ opened, sent_back_at, ...card }) => ({
      ...card,
      title: withoutNumbers(card.title),
      state: opened ? 'started' : sent_back_at ? 'sent back, read the newest note' : 'new',
    })),
  };
}

/** The card's linked skill in full, when a super admin has shared it with this agent. */
async function linkedSkill(
  conn: StoredConnection,
  { id, version }: { id: string; version: number },
) {
  try {
    return await getSkill(conn, id, version);
  } catch (error) {
    if (error instanceof SkillChangedError)
      return 'The skill linked to this card has changed since it was linked, so the card may be out of date. Stop: send the card for review and say that a person must check it against the current skill and link that.';
    if (!(error instanceof SkillLookupError)) throw error;
    return 'A skill is linked to this card, but it is not shared with you. Look for another with search_skills. If none fits, say so and stop.';
  }
}

/** `get_task`: the whole card. */
export async function getTask(conn: StoredConnection, taskId: string) {
  const card = await openCard(conn.id, taskId);
  if (!card) throw new TaskToolError(GONE);
  const { people } = await getTaskDirectory(card.givenBy);
  await event(conn, 'Read a task', 'task ' + taskId);
  return {
    id: card.task.id,
    title: withoutNumbers(card.task.title),
    description: withoutNumbers(card.task.description ?? ''),
    instructions: withoutNumbers(card.instructions),
    given_by: people.find((person) => person.id === card.givenBy)?.name ?? 'A member of staff',
    given_at: card.givenAt,
    ...(card.sentBackAt ? { sent_back_at: card.sentBackAt } : {}),
    priority: card.task.priority,
    due: card.task.due,
    labels: card.task.tags.map(withoutNumbers),
    checklist: card.checklist.map((step) => ({ ...step, text: withoutNumbers(step.text) })),
    notes: card.notes.map((note) => ({ ...note, text: withoutNumbers(note.text) })),
    files: card.files.map((file) => ({ ...file, name: withoutNumbers(file.name) })),
    skill: card.skill ? await linkedSkill(conn, card.skill) : null,
  };
}

/** Text an agent puts on a card stays there for staff, so it may hold no secret. */
function checked(text: string) {
  if (carriesSecret(text))
    throw new TaskToolError('Leave out passwords, codes and tokens, then send it again.');
  return text;
}

export async function addNote(
  conn: StoredConnection,
  { task_id, note, dry_run }: { task_id: string; note: string; dry_run: boolean },
) {
  if (!(await addAgentNote(conn.id, task_id, checked(note), dry_run)))
    throw new TaskToolError(GONE);
  if (dry_run) return { saved: false, note };
  await event(conn, 'Added a note to a task', 'task ' + task_id);
  return { saved: true };
}

/** The saved reviewer, else whoever gave the card, if they may approve tasks. */
async function reviewerFor(taskId: string, givenBy: string) {
  const saved = (await tasks.get(taskId))?.reviewer_id;
  const { people } = await getTaskDirectory(givenBy);
  const reviews = (id: unknown) =>
    people.find((person) => person.id === id && person.canReview !== false);
  return reviews(saved) ?? reviews(givenBy) ?? null;
}

export async function sendForReview(
  conn: StoredConnection,
  { task_id, summary, dry_run }: { task_id: string; summary: string; dry_run: boolean },
) {
  checked(summary);
  const work = (await taskAgentView(task_id))?.work;
  if (work?.agentId !== conn.id) throw new TaskToolError(GONE);
  const reviewer = await reviewerFor(task_id, work.givenBy);
  const result = await sendCard(conn.id, task_id, summary, reviewer?.id ?? null, dry_run);
  if (!result) throw new TaskToolError(GONE);
  if (!dry_run) await event(conn, 'Sent a task for review', 'task ' + task_id);
  return {
    sent: result.sent,
    reviewer: reviewer?.name ?? 'whoever gave you the card',
    steps_not_ticked: result.unticked,
  };
}
