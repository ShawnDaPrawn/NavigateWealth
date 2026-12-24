// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runAdverseMedia } from '../compliance-adverse-media.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const search = vi.fn<typeof fetch>();
const subject = {
  name: 'Example Client',
  city: 'Cape Town',
  occupation: 'Engineer',
  idNumber: 'private-id',
  contactEmail: 'private@example.invalid',
};

beforeEach(() => {
  search.mockReset();
  vi.stubGlobal('fetch', search);
  vi.stubGlobal('Deno', {
    env: { get: (key: string) => (key === 'OPENAI_API_KEY' ? 'test' : undefined) },
  });
});
afterEach(() => vi.unstubAllGlobals());

it('limits a search to name, city and occupation and distinguishes a completed empty search', async () => {
  search.mockResolvedValueOnce(Response.json({ output_text: '{"findings":[]}' }));
  expect(await runAdverseMedia(subject, 'reviewer')).toMatchObject({
    status: 'done',
    findings: [],
    ranBy: 'reviewer',
    error: '',
  });
  const body = String(search.mock.calls[0][1]?.body);
  expect(body).not.toContain(subject.idNumber);
  expect(body).not.toContain(subject.contactEmail);
  expect(JSON.parse(body).input[1]).toEqual({
    role: 'user',
    content:
      'Name: Example Client\nLives in or near: Cape Town, South Africa\nOccupation: Engineer',
  });
});

it('leaves the decision to a person even when the provider proposes a decision', async () => {
  const text = JSON.stringify({
    findings: [
      {
        view: 'relevant',
        url: 'https://example.invalid/news',
        title: ' Notice ',
        decision: 'cleared',
      },
      ...Array(9).fill({
        view: 'unknown',
        url: 'http://example.invalid',
        summary: 'x'.repeat(1100),
      }),
    ],
  });
  search.mockResolvedValueOnce(Response.json({ output: [{ content: [{ text }] }] }));
  const { findings } = await runAdverseMedia({ name: subject.name }, 'reviewer');
  expect(findings).toHaveLength(8);
  expect(findings[0]).toMatchObject({
    title: 'Notice',
    aiView: 'relevant',
    url: 'https://example.invalid/news',
  });
  expect(findings[1]).toMatchObject({ aiView: 'possibly', url: '', summary: 'x'.repeat(1000) });
  expect(findings.every((item) => !item.decision && !item.decidedBy)).toBe(true);
});

it('does not attempt an unconfigured search', async () => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  expect((await runAdverseMedia(subject, 'reviewer')).status).toBe('unavailable');
  expect(search).not.toHaveBeenCalled();
});

it.each([
  ['provider refusal', new Response(null, { status: 403 })],
  ['invalid JSON', Response.json({ output_text: 'unreadable' })],
  ['unexpected result', Response.json({ output_text: '{"findings": null}' })],
] as const)('reports %s as unavailable, never a clear result', async (_, response) => {
  search.mockResolvedValueOnce(response);
  expect(await runAdverseMedia(subject, 'reviewer')).toMatchObject({
    status: 'unavailable',
    findings: [],
    ranBy: 'reviewer',
    error: expect.stringMatching(/\S/),
  });
});
