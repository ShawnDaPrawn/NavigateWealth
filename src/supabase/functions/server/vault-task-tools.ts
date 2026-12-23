/**
 * The Agent Hub's task tools: a card a person gave this agent in To-Do.
 *
 * An agent reaches only cards given to it, only while a person has not taken
 * them back, and no tool completes one: `send_for_review` moves the card to
 * Review, where a person approves it or sends it back
 * (docs/runbooks/agent-tasks.md). Each call is in Agent Hub → Activity.
 */
import { hubSwitches } from '../../../shared/agent-hub-tools.ts';
import type { AgentTask } from '../../../shared/task-agents.ts';
import { touchAgent, type StoredConnection } from './repositories/vault-store.ts';
import {
  addAgentNote,
  agentTasks,
  askHelp,
  cardClient,
  openCard,
  sendCard,
  taskAgentView,
  tickStep,
} from './repositories/task-agents.ts';
import { tasks } from './repositories/tasks-repository.ts';
import { carriesSecret, withoutNumbers } from './agent-text.ts';
import { getTaskDirectory } from './task-directory.ts';
import { emailReviewer } from './task-review-email.ts';
import { recordEvent } from './vault-events.ts';
import { getSkill, SkillChangedError, SkillLookupError } from './vault-skill-library.ts';

export class TaskToolError extends Error {}

export const GONE =
  'This card is not yours to work on now. It may have been taken back, put on hold or finished. Stop, and check my_tasks.';

export const event = (
  conn: Pick<StoredConnection, 'id' | 'name'>,
  action: string,
  detail: string,
) =>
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

/** Where a card stands, said as what to do next. */
function standing({ opened, asked, answered_at, sent_back_at }: AgentTask) {
  if (asked) return 'waiting for a person to answer you, leave it';
  if (opened) return 'started';
  if (answered_at) return 'answered, read the newest note';
  return sent_back_at ? 'sent back, read the newest note' : 'new';
}

/** `my_tasks`: the cards waiting for this agent, oldest first. */
export async function myTasks(conn: StoredConnection) {
  const [cards] = await Promise.all([agentTasks(conn.id), touchAgent(conn.id, true)]);
  return {
    tasks: cards.map((card) => ({
      id: card.id,
      title: withoutNumbers(card.title),
      priority: card.priority,
      due: card.due,
      given_at: card.given_at,
      state: standing(card),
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
      return 'The skill linked to this card has changed since it was linked, so the card may be out of date. Stop: use ask_for_help to say that a person must check the card against the current skill and link that.';
    if (!(error instanceof SkillLookupError)) throw error;
    return 'A skill is linked to this card, but it is not shared with you. Look for another with search_skills. If none fits, say so and stop.';
  }
}

/** `get_task`: the whole card. */
export async function getTask(conn: StoredConnection, taskId: string) {
  const card = await openCard(conn.id, taskId);
  if (!card) throw new TaskToolError(GONE);
  const { people } = await getTaskDirectory(card.givenBy);
  // Said only to an agent that can read it.
  const client = hubSwitches.clients.isOn(conn) && (await cardClient(conn.id, taskId))?.clientId;
  await event(conn, 'Read a task', 'task ' + taskId);
  return {
    id: card.task.id,
    title: withoutNumbers(card.task.title),
    description: withoutNumbers(card.task.description ?? ''),
    instructions: withoutNumbers(card.instructions),
    given_by: people.find((person) => person.id === card.givenBy)?.name ?? 'A member of staff',
    given_at: card.givenAt,
    ...(card.sentBackAt ? { sent_back_at: card.sentBackAt } : {}),
    ...(card.answeredAt ? { answered_at: card.answeredAt } : {}),
    ...(card.question ? { waiting_for_an_answer_to: withoutNumbers(card.question) } : {}),
    priority: card.task.priority,
    due: card.task.due,
    labels: card.task.tags.map(withoutNumbers),
    checklist: card.checklist.map((step) => ({ ...step, text: withoutNumbers(step.text) })),
    notes: card.notes.map((note) => ({ ...note, text: withoutNumbers(note.text) })),
    files: card.files.map((file) => ({ ...file, name: withoutNumbers(file.name) })),
    ...(client
      ? { client: 'A client is linked. Read what the work needs with get_task_client.' }
      : {}),
    skill: card.skill ? await linkedSkill(conn, card.skill) : null,
  };
}

/** Text an agent puts on a card stays there for staff, so it may hold no secret. */
export function checked(text: string) {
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

const STEP_REFUSED = {
  no_step: 'This card has no step with that id. Read the card again with get_task.',
  not_yours:
    'You did not tick that step, so you cannot untick it. If it looks wrong, say so in a note.',
};

/** `tick_step`: the card shows this agent's name and the time beside the step. */
export async function tickCardStep(
  conn: StoredConnection,
  args: { task_id: string; step_id: string; done: boolean; dry_run: boolean },
) {
  const answer = await tickStep(conn.id, args.task_id, args.step_id, args.done, args.dry_run);
  if (!answer) throw new TaskToolError(GONE);
  if (answer.result !== 'ok') throw new TaskToolError(STEP_REFUSED[answer.result]);
  if (!args.dry_run)
    await event(conn, args.done ? 'Ticked a step' : 'Unticked a step', 'task ' + args.task_id);
  return { saved: !args.dry_run, steps_done: answer.done, steps: answer.total };
}

/** `ask_for_help`: the card says so on the board until a person answers. */
export async function askForHelp(
  conn: StoredConnection,
  { task_id, question, dry_run }: { task_id: string; question: string; dry_run: boolean },
) {
  if (!(await askHelp(conn.id, task_id, checked(question), dry_run))) throw new TaskToolError(GONE);
  if (dry_run) return { asked: false, question };
  await event(conn, 'Asked for help on a task', 'task ' + task_id);
  return {
    asked: true,
    next: 'Leave this card now. my_tasks says when a person has answered.',
  };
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
  if (result.sent) {
    await event(conn, 'Sent a task for review', 'task ' + task_id);
    await emailReviewer(task_id, conn);
  }
  return {
    sent: result.sent,
    reviewer: reviewer?.name ?? 'whoever gave you the card',
    steps_not_ticked: result.unticked,
  };
}
