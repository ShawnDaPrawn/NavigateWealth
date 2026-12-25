// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { request } from './helpers/contract-harness.ts';
import app from '../transcription-routes.ts';

vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'FORBIDDEN',
  ),
}));
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const transmit = vi.fn();
const clip = { audio: btoa('test'), format: 'wav' };
const transcribe = (body: object, as = 'admin') =>
  request(app, '/transcribe', { method: 'POST', body, as });
beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  vi.stubGlobal('fetch', transmit.mockReset());
});
afterEach(() => vi.unstubAllGlobals());

it('rejects unauthorised and invalid requests before sending audio', async () => {
  expect((await transcribe(clip, 'client')).status).toBe(403);
  for (const body of [
    {},
    { ...clip, audio: 4 },
    { audio: clip.audio },
    { ...clip, format: 'exe' },
  ]) {
    expect((await transcribe(body)).status).toBe(400);
  }
  expect((await transcribe({ ...clip, audio: 'A'.repeat(10 * 1024 * 1024 + 1) })).status).toBe(413);
  expect(transmit).not.toHaveBeenCalled();
});

it('forwards decoded audio and language and returns only the text and duration', async () => {
  transmit.mockResolvedValueOnce(
    Response.json({ text: 'Hallo', duration: 2, language: 'af', segments: [] }),
  );
  const result = await transcribe({ ...clip, language: 'af' });
  expect(await result.json()).toEqual({ success: true, text: 'Hallo', duration: 2 });
  const form: FormData = transmit.mock.calls[0][1].body;
  const file = form.get('file') as File;
  expect(file.type).toBe('audio/wav');
  expect(await file.text()).toBe('test');
  expect(form.get('language')).toBe('af');
});

it('omits the language for automatic detection and flags a silent recording', async () => {
  transmit.mockResolvedValueOnce(Response.json({ duration: 2 }));
  expect(await (await transcribe(clip)).json()).toMatchObject({
    success: true,
    text: '',
    warning: expect.stringContaining('No speech'),
  });
  expect(transmit.mock.calls[0][1].body.has('language')).toBe(false);
});
