/**
 * Vasco on a To-Do card. It works inside Navigate Wealth, so nobody has to
 * start it and it has no schedule: the server runs it when a card is given to
 * it, when its question is answered, and when a card is sent back with a note.
 * All it can do is write a draft, which goes to Review like any agent's work
 * (docs/runbooks/agent-tasks.md).
 */
import type { Context } from 'npm:hono';
import { VASCO_AGENT_ID, VASCO_RUN_MS, type AgentCard } from '../../../shared/task-agents.ts';
import { chargeAiUsage } from './ai-usage-limit.ts';
import { keepAlive } from './keep-alive.ts';
import { readManualEntry } from './repositories/operating-manual.ts';
import { claimVascoTask, finishVascoTask, taskAgentView } from './repositories/task-agents.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { emailReviewer } from './task-review-email.ts';
import { reviewerFor } from './task-reviewer.ts';
import { draftForCard, type VascoDraft } from './vasco-task-draft.ts';

const log = createModuleLogger('vasco-tasks');
const ask = (text: string): VascoDraft => ({ action: 'ask', text, check: '' });

const NOT_SHARED = ask(
  'The skill on this card is not shared with me, or is no longer published. Share it with team Vasco in the Agent Hub, or link another skill, then answer here.',
);
const CHANGED = ask(
  'The skill on this card has changed since it was linked. Check the card against the current version and link that one, then answer here.',
);
const FAILED = ask('I could not finish a draft. Answer “try again”, or take the card back.');

/** Each run is charged to the person who set it off. A response means that they have reached the limit. */
export const vascoLimit = (c: Context) =>
  chargeAiUsage(c, { surface: 'ai-intelligence', userId: c.get('userId') });

async function write(card: AgentCard, actor: string): Promise<VascoDraft> {
  try {
    // The current published version, and only if it is shared with Vasco.
    const skill = card.skill && (await readManualEntry(card.skill.id, 'vasco'));
    if (card.skill && !skill) return NOT_SHARED;
    if (card.skill && skill?.version !== card.skill.version) return CHANGED;
    return await draftForCard(card, skill, actor);
  } catch (error) {
    log.warn('Vasco could not finish a draft', { taskId: card.task.id, error: getErrMsg(error) });
    return FAILED;
  }
}

async function work(card: AgentCard & { openedAt: string }, actor: string) {
  const taskId = card.task.id;
  const { action, text, check } = await write(card, actor);
  if (action === 'ask') {
    await finishVascoTask(taskId, card.openedAt, null, text, null);
    return;
  }
  const reviewer = await reviewerFor(taskId, card.givenBy);
  const note = ['Wrote a draft, saved as an update on this card.', check].join(' ').trim();
  if (await finishVascoTask(taskId, card.openedAt, text, note, reviewer?.id ?? null))
    await emailReviewer(taskId, { id: VASCO_AGENT_ID, name: 'Vasco' });
}

const failed = (taskId: string) => (error: unknown) =>
  log.error('Vasco could not work on a card', { taskId, error: getErrMsg(error) });

/**
 * Runs Vasco on a card that is waiting for it, and on no other. Answers once
 * Vasco has the card; the draft follows within a minute or so. Never throws.
 */
export async function startVasco(taskId: string, actor: string): Promise<void> {
  const card = await claimVascoTask(taskId).catch(failed(taskId));
  if (card) await keepAlive(work(card, actor).catch(failed(taskId)));
}

/** A person has written on the card. Goes on if that is what Vasco was waiting for. Never throws. */
export async function wakeVasco(c: Context, taskId: string): Promise<void> {
  try {
    const card = (await taskAgentView(taskId))?.work;
    if (card?.agentId !== VASCO_AGENT_ID || card.state !== 'given' || card.question) return;
    if (!card.connected || Date.now() - Date.parse(card.openedAt ?? '') < VASCO_RUN_MS) return;
    if (!(await vascoLimit(c))) await startVasco(taskId, c.get('userId'));
  } catch (error) {
    failed(taskId)(error);
  }
}
