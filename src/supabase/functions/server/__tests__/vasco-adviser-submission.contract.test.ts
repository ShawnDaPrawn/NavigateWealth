// @vitest-environment node
/** "Ask my adviser to look at this", as it appears in Submissions. */
import { beforeEach, expect, it, vi } from 'vitest';

const { sendEmail } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return { sendEmail: vi.fn() };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ rpc: async () => ({ data: true, error: null }) }),
}));
vi.mock('../email-service.ts', () => ({
  isEmailConfigured: () => true,
  getFooterSettings: async () => ({}),
  createEmailTemplate: (content: string) => content,
  sendEmail,
}));

import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { PROFILE_KEY } from '../ai-advisor-shared.ts';
import { appendAdvisorSessionMessages, ensureAdvisorSession } from '../ai-advisor-store.ts';
import { submissionClientId } from '../submission-client.ts';
import { listSubmissions, makeTask } from '../submission-tasks.ts';
import { submissionsService } from '../submissions-service.ts';
import { requestAdviserLook } from '../vasco-adviser-request.ts';

const CLIENT = 'client-1';
const QUESTION = "Am I covered if I can't work?";
const ANSWER = 'You have R 35,000 a month of income protection.';
const cards = () =>
  [...kvStore.entries()]
    .filter(([key]) => key.startsWith('task:'))
    .map(([, card]) => card as { id: string; description: string });

async function ask(note?: string) {
  const { id: sessionId } = await ensureAdvisorSession(CLIENT, null, 'Cover');
  await appendAdvisorSessionMessages(CLIENT, sessionId, [
    { role: 'user', content: QUESTION, timestamp: '2026-12-04T09:00:00.000Z' },
    { role: 'assistant', content: ANSWER, timestamp: '2026-12-04T09:00:01.000Z' },
  ]);
  const clientEmail = 'thandi@example.com';
  return () =>
    requestAdviserLook({ clientId: CLIENT, clientEmail, sessionId, answer: ANSWER, note });
}

beforeEach(() => {
  kvStore.clear();
  sendEmail.mockReset().mockResolvedValue(true);
  kvStore.set(PROFILE_KEY(CLIENT), { role: 'client', firstName: 'Thandi', lastName: 'Mokoena' });
});

it('is listed once, with the task it already has, and follows it', async () => {
  const send = await ask('Call me after 5.');
  expect(await send()).toMatchObject({ ok: true, alreadySent: false });
  expect(await send()).toMatchObject({ ok: true, alreadySent: true });

  const [card] = cards();
  const [submission, ...others] = await listSubmissions();
  expect(others).toEqual([]);
  expect(submission).toMatchObject({
    type: 'contact',
    sourceChannel: 'ask_vasco',
    status: 'new',
    submitterName: 'Thandi Mokoena',
    submitterEmail: 'thandi@example.com',
    payload: { message: QUESTION, additionalNotes: 'Call me after 5.' },
    task: { id: card.id, status: 'new' },
  });
  // Vasco's answer has their figures in it. It stays on the card and in their record.
  expect(JSON.stringify(submission)).not.toContain('35,000');

  kvStore.set('task:' + card.id, { ...card, status: 'completed' });
  expect((await listSubmissions())[0].status).toBe('completed');
});

it('knows the client, and that they were signed in, should it ever need a new card', async () => {
  await (
    await ask()
  )();
  kvStore.delete('task:' + cards()[0].id);

  const submission = (await submissionsService.getById((await listSubmissions())[0].id))!;
  expect(await submissionClientId(submission)).toBe(CLIENT);
  await makeTask(submission);
  expect(cards()[0].description).toContain('Sent to Ask Vasco in the client portal');
  expect(cards()[0].description).not.toContain('not signed in');
});

it('is only a list: the card and the email go out without it', async () => {
  const send = await ask();
  const write = vi.mocked(kv.set).getMockImplementation()!;
  vi.mocked(kv.set).mockImplementation(async (key: string, value: unknown) => {
    if (key.startsWith('submission:')) throw new Error('database unavailable');
    return write(key, value);
  });
  const sent = await send();
  vi.mocked(kv.set).mockImplementation(write);

  expect(sent).toMatchObject({ ok: true });
  expect(await listSubmissions()).toEqual([]);
  expect(cards()).toHaveLength(1);
  expect(sendEmail).toHaveBeenCalledOnce();
});
