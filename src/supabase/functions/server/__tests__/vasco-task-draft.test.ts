// @vitest-environment node
/** One draft by Vasco: what the model is told about a card, and which answers are used. */
import { afterEach, expect, it, vi } from 'vitest';
import type { AgentCard } from '../../../../shared/task-agents.ts';
import { draftForCard } from '../vasco-task-draft.ts';

const choose = vi.hoisted(() => vi.fn(async () => 'preferred'));
vi.mock('../ai-model-config.ts', () => ({
  getOpenAIKey: () => 'test',
  OPENAI_FALLBACK_MODEL: 'fallback',
  resolvePreferredModel: choose,
}));

const card: AgentCard = {
  task: {
    id: 'private-id',
    title: 'Reply about ID 8001015009087',
    description: 'Bank account 62812345678',
    priority: 'medium',
    due: '2026-12-24',
    category: null,
    tags: ['Claims'],
  },
  instructions: 'Draft a reply.',
  givenBy: 'private-giver',
  givenAt: '2026-12-23T10:00:00Z',
  sentBackAt: null,
  question: null,
  answeredAt: null,
  checklist: [{ id: 'private-step', text: 'Check the date', done: false }],
  notes: [
    { at: '2026-12-23T11:00:00Z', by: 'Example Person', text: 'Sent back: Tax number 9012345678' },
  ],
  files: [{ id: 'private-file', name: 'Letter.pdf', added_by: 'Example Person' }],
  skill: { id: 'private-skill', version: 3 },
};
const skill = {
  id: 'private-skill',
  version: 3,
  title: 'Claims reply',
  category: 'Claims',
  whenToUse: 'After a claim',
  requirements: 'Read the letter',
  steps: ['Name the claim'],
  stopWhen: 'The date is missing',
  completion: 'A reply is ready',
};
const result = { action: 'submit', text: 'Dear client', check: 'Check the date.' };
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

it('tells the model what is written on the card, without ids or numbers, in one tool-free turn', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ ...response, output: [{ type: 'reasoning' }, answer] }));
  vi.stubGlobal('fetch', fetch);
  expect(await draftForCard(card, skill, 'author')).toEqual(result);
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
  const { content } = body.input[0];
  for (const kept of ['private-', '8001015009087', '62812345678', '9012345678'])
    expect(content).not.toContain(kept);
  expect(JSON.parse(content)).toEqual({
    today: expect.stringMatching(/20\d\d/),
    title: 'Reply about ID [number removed]',
    description: 'Bank account [number removed]',
    instructions: 'Draft a reply.',
    due: '2026-12-24',
    labels: ['Claims'],
    checklist: [{ text: 'Check the date', done: false }],
    notes: [
      {
        at: '2026-12-23T11:00:00Z',
        by: 'Example Person',
        text: 'Sent back: Tax number [number removed]',
      },
    ],
    files: ['Letter.pdf'],
    skill: {
      title: 'Claims reply',
      when_to_use: 'After a claim',
      before_you_start: 'Read the letter',
      steps: ['Name the claim'],
      stop_when: 'The date is missing',
      done_when: 'A reply is ready',
    },
  });
});

it('leaves out whatever on the card looks like it holds a password', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json(response));
  vi.stubGlobal('fetch', fetch);
  const typed = 'Portal login. Password: hunter2';
  await draftForCard(
    {
      ...card,
      task: { ...card.task, title: typed, description: typed, tags: [typed] },
      instructions: typed,
      checklist: [{ id: 'a', text: typed, done: false }],
      notes: [{ at: '2026-12-23T11:00:00Z', by: 'Example Person', text: 'Password:\nhunter2' }],
      files: [{ id: 'f', name: typed, added_by: null }],
    },
    skill,
    'author',
  );
  const { content } = JSON.parse(fetch.mock.calls[0][1].body).input[0];
  expect(content).not.toContain('hunter2');
  expect(content.match(/left out/g)).toHaveLength(7);
  expect(content).toContain('Claims reply');
});

it('may ask one question instead', async () => {
  const question = { action: 'ask', text: 'Which client?', check: '' };
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ ...response, output: [message(question)] })),
  );
  expect(await draftForCard(card, null, 'author')).toEqual(question);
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
    ...[
      { text: '  ' },
      { text: 'Password: hunter2' },
      { text: 'x'.repeat(4901) },
      { check: 'x'.repeat(401) },
      { action: 'ask', text: 'x'.repeat(1001) },
      { action: 'complete' },
    ].map((wrong) => ({ ...response, output: [message({ ...result, ...wrong })] })),
  ];
  for (const failure of [
    new Response(null, { status: 403 }),
    new Response('{"'),
    ...invalid.map((v) => Response.json(v)),
  ]) {
    fetch.mockResolvedValueOnce(failure);
    await expect(draftForCard(card, skill, 'author')).rejects.toThrow();
  }
  expect(fetch).toHaveBeenCalledTimes(invalid.length + 2);
});
