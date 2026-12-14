// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import type { AssignedTask } from '../../../../shared/task-runs.ts';
import { createDraft } from '../draft.ts';

const choose = vi.hoisted(() => vi.fn(async () => 'preferred'));
vi.mock('../../server/ai-model-config.ts', () => ({
  getOpenAIKey: () => 'test',
  OPENAI_FALLBACK_MODEL: 'fallback',
  resolvePreferredModel: choose,
}));
const job: AssignedTask = {
  runId: 'private-id',
  state: 'working',
  revision: 2,
  brief: 'Draft a file review checklist.',
  skill: {
    id: 'private-skill-id',
    version: 3,
    title: 'File checklist',
    category: 'Review',
    whenToUse: 'Before review',
    requirements: 'Read the brief',
    steps: ['List the documents'],
    stopWhen: 'Approval needed',
    completion: 'List ready',
  },
};
const result = { action: 'submit', note: 'Check the file index.' };
const message = (value: unknown) => ({
  type: 'message',
  role: 'assistant',
  status: 'completed',
  content: [{ type: 'output_text', text: JSON.stringify(value) }],
});
const answer = message(result);
const response = { status: 'completed', output: [answer] };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('shares only the brief and procedure in a bounded, tool-free team turn', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ ...response, output: [{ type: 'reasoning' }, answer] }));
  vi.stubGlobal('fetch', fetch);
  expect(await createDraft(job, 'author')).toEqual(result);
  expect(choose).toHaveBeenCalledWith(expect.any(Array), 'OPENAI_VASCO_TEAM_MODEL');
  const options = fetch.mock.calls[0][1];
  expect(options.signal).toBeInstanceOf(AbortSignal);
  const body = JSON.parse(options.body);
  expect(body).toMatchObject({
    model: 'preferred',
    store: false,
    stream: false,
    safety_identifier: 'author',
    text: { format: { type: 'json_schema', strict: true } },
  });
  expect(body.tools).toBeUndefined();
  expect(body.input[0].content).not.toContain('private-');
  expect(JSON.parse(body.input[0].content)).toMatchObject({
    brief: job.brief,
    skill: { steps: job.skill.steps, stopWhen: job.skill.stopWhen },
  });
});

it('stops external instructions before calling the model and preserves a reported blocker', async () => {
  const block = { action: 'block', note: 'Review the approval requirement.' };
  const fetch = vi.fn().mockResolvedValue(Response.json({ ...response, output: [message(block)] }));
  vi.stubGlobal('fetch', fetch);
  expect(
    await createDraft(
      { ...job, skill: { ...job.skill, steps: ['Log in to the platform'] } },
      'author',
    ),
  ).toMatchObject({ action: 'block' });
  expect(fetch).not.toHaveBeenCalled();
  expect(await createDraft(job, 'author')).toEqual(block);
});

it('refuses incomplete, unsafe, ambiguous or empty output without falling back', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const invalid = [
    { ...response, status: 'incomplete' },
    { ...response, incomplete_details: { reason: 'max_output_tokens' } },
    { ...response, output: [] },
    { ...response, output: [answer, answer] },
    { ...response, output: [{ ...answer, status: 'incomplete' }] },
    { ...response, output: [{ ...answer, content: [{ type: 'refusal' }] }] },
    { ...response, output: [answer, { type: 'function_call' }] },
    ...['  ', 'test@example.org', 'x'.repeat(4001)].map((note) => ({
      ...response,
      output: [message({ ...result, note })],
    })),
    { ...response, output: [message({ ...result, action: 'complete' })] },
  ];
  for (const failure of [
    new Response(null, { status: 403 }),
    new Response('{"'),
    ...invalid.map((v) => Response.json(v)),
  ]) {
    fetch.mockResolvedValueOnce(failure);
    await expect(createDraft(job, 'author')).rejects.toThrow();
  }
  expect(fetch).toHaveBeenCalledTimes(invalid.length + 2);
});
