// @vitest-environment node
/**
 * Vasco on a To-Do card: when it runs, and what comes back. Whose card it is
 * and which run may finish it is decided in the database
 * (scripts/ops/check-task-agent-work.sql).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
const { cards, manual, draftForCard, emailReviewer, chargeAiUsage } = vi.hoisted(() => ({
  cards: { claimVascoTask: vi.fn(), finishVascoTask: vi.fn(), taskAgentView: vi.fn() },
  manual: { readManualEntry: vi.fn() },
  draftForCard: vi.fn(),
  emailReviewer: vi.fn(),
  chargeAiUsage: vi.fn(),
}));
vi.mock('../repositories/task-agents.ts', () => cards);
vi.mock('../repositories/operating-manual.ts', () => manual);
vi.mock('../vasco-task-draft.ts', () => ({ draftForCard }));
vi.mock('../task-review-email.ts', () => ({ emailReviewer }));
vi.mock('../ai-usage-limit.ts', () => ({ chargeAiUsage }));

import { VASCO_AGENT_ID } from '../../../../shared/task-agents.ts';
import { startVasco, wakeVasco } from '../vasco-tasks.ts';

const taskId = crypto.randomUUID();
const openedAt = '2026-12-24T08:00:00.123456+00:00';
const card = { task: { id: taskId }, givenBy: 'giver', skill: null, openedAt };
const skill = { id: 'skill', version: 2 };
const context = { get: () => 'staff' } as never;

beforeEach(() => {
  kvStore.clear();
  vi.resetAllMocks();
  cards.claimVascoTask.mockResolvedValue(card);
  cards.finishVascoTask.mockResolvedValue(true);
  chargeAiUsage.mockResolvedValue(null);
  draftForCard.mockResolvedValue({ action: 'submit', text: 'Dear client', check: 'Check it.' });
  for (const [id, capabilities] of [
    ['giver', ['view', 'edit']],
    ['reviewer', ['view', 'edit']],
    ['viewer', ['view']],
  ] as const) {
    kvStore.set('personnel:profile:' + id, { id, firstName: id, status: 'active' });
    kvStore.set('permissions:' + id, {
      personnelId: id,
      modules: { tasks: { access: true, capabilities } },
    });
  }
});

it('has the same id in the code and in the database', () => {
  const folder = 'supabase/migrations/';
  const file = readdirSync(folder).find((name) => name.endsWith('_vasco_tasks.sql'));
  expect(readFileSync(folder + file, 'utf8')).toContain(`'${VASCO_AGENT_ID}'::uuid`);
});

describe('a card given to Vasco', () => {
  it.each([
    ['the saved reviewer', 'reviewer', 'reviewer'],
    ['whoever gave it, when the saved one may not approve', 'viewer', 'giver'],
    ['whoever gave it, when none is saved', undefined, 'giver'],
  ])('comes back to Review with a draft, for %s', async (_who, reviewer_id, reviewer) => {
    kvStore.set('task:' + taskId, { id: taskId, reviewer_id });
    await startVasco(taskId, 'staff');
    expect(draftForCard).toHaveBeenCalledWith(card, null, 'staff');
    expect(cards.finishVascoTask).toHaveBeenCalledExactlyOnceWith(
      taskId,
      openedAt,
      'Dear client',
      'Wrote a draft, saved as an update on this card. Check it.',
      reviewer,
    );
    expect(emailReviewer).toHaveBeenCalledExactlyOnceWith(taskId, {
      id: VASCO_AGENT_ID,
      name: 'Vasco',
    });
  });

  it('is left alone when it is not waiting for Vasco', async () => {
    cards.claimVascoTask.mockResolvedValue(null);
    await startVasco(taskId, 'staff');
    expect(draftForCard).not.toHaveBeenCalled();
    expect(cards.finishVascoTask).not.toHaveBeenCalled();
  });

  it('emails nobody about a draft that came too late', async () => {
    cards.finishVascoTask.mockResolvedValue(false);
    await startVasco(taskId, 'staff');
    expect(emailReviewer).not.toHaveBeenCalled();
  });

  it('asks on the card when it needs an answer', async () => {
    draftForCard.mockResolvedValue({ action: 'ask', text: 'Which fund?', check: '' });
    await startVasco(taskId, 'staff');
    expect(cards.finishVascoTask).toHaveBeenCalledExactlyOnceWith(
      taskId,
      openedAt,
      null,
      'Which fund?',
      null,
    );
    expect(emailReviewer).not.toHaveBeenCalled();
  });

  it('asks a person to try again when the model fails, and never says why on the card', async () => {
    draftForCard.mockRejectedValue(new Error('PRIVATE'));
    await startVasco(taskId, 'staff');
    const [, , draft, question] = cards.finishVascoTask.mock.calls[0];
    expect(draft).toBeNull();
    expect(question).toMatch(/could not finish.*try again/);
  });

  it('follows the linked skill only in the version on the card, and only if it is shared', async () => {
    cards.claimVascoTask.mockResolvedValue({ ...card, skill });
    manual.readManualEntry.mockResolvedValueOnce(null);
    await startVasco(taskId, 'staff');
    expect(cards.finishVascoTask.mock.lastCall?.[3]).toMatch(/not shared with me/);
    manual.readManualEntry.mockResolvedValueOnce({ ...skill, version: 3 });
    await startVasco(taskId, 'staff');
    expect(cards.finishVascoTask.mock.lastCall?.[3]).toMatch(/has changed/);
    expect(draftForCard).not.toHaveBeenCalled();
    manual.readManualEntry.mockResolvedValueOnce(skill);
    await startVasco(taskId, 'staff');
    expect(manual.readManualEntry).toHaveBeenLastCalledWith('skill', 'vasco');
    expect(draftForCard).toHaveBeenCalledWith(expect.anything(), skill, 'staff');
  });

  it('never fails the request that started it', async () => {
    cards.claimVascoTask.mockRejectedValueOnce(new Error('down'));
    await expect(startVasco(taskId, 'staff')).resolves.toBeUndefined();
    cards.finishVascoTask.mockRejectedValueOnce(new Error('down'));
    await expect(startVasco(taskId, 'staff')).resolves.toBeUndefined();
    cards.taskAgentView.mockRejectedValueOnce(new Error('down'));
    await expect(wakeVasco(context, taskId)).resolves.toBeUndefined();
  });
});

describe('when a person writes on the card', () => {
  const work = {
    agentId: VASCO_AGENT_ID,
    state: 'given',
    question: null,
    openedAt: null as string | null,
    connected: true,
  };
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

  it.each([
    ['it was sent back', work],
    ['the last run stopped half way', { ...work, openedAt: ago(6) }],
  ])('goes on when %s, on their account', async (_why, held) => {
    cards.taskAgentView.mockResolvedValue({ work: held });
    await wakeVasco(context, taskId);
    expect(chargeAiUsage).toHaveBeenCalledWith(context, {
      surface: 'ai-intelligence',
      userId: 'staff',
    });
    expect(draftForCard).toHaveBeenCalledOnce();
  });

  it.each([
    ['nobody has the card', null],
    ['an outside agent has it', { ...work, agentId: crypto.randomUUID() }],
    ['it is in review', { ...work, state: 'review' }],
    ['its question is still open', { ...work, question: 'Which fund?' }],
    ['it is busy', { ...work, openedAt: ago(1) }],
    ['all AI is paused', { ...work, connected: false }],
  ])('does nothing when %s', async (_why, held) => {
    cards.taskAgentView.mockResolvedValue({ work: held });
    await wakeVasco(context, taskId);
    expect(chargeAiUsage).not.toHaveBeenCalled();
    expect(cards.claimVascoTask).not.toHaveBeenCalled();
  });

  it('waits when they have reached the AI usage limit', async () => {
    cards.taskAgentView.mockResolvedValue({ work });
    chargeAiUsage.mockResolvedValue(new Response(null, { status: 429 }));
    await wakeVasco(context, taskId);
    expect(cards.claimVascoTask).not.toHaveBeenCalled();
  });
});
