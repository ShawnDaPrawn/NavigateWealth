import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(['admin'], 'ADMIN'),
}));
vi.mock('../vasco-rag-service.ts', () => ({ retrieveContext: vi.fn(async () => []) }));
vi.mock('../vasco-analytics-service.ts', () => ({
  trackChatEvent: vi.fn(async () => undefined),
  trackGuardrailEvent: vi.fn(async () => undefined),
  trackTopic: vi.fn(async () => undefined),
}));

import { kvStore, request } from './helpers/contract-harness.ts';
import { installResponsesApi, readEvents, textRound } from './helpers/responses-api.ts';
import vasco from '../vasco-routes.ts';

describe('Vasco public route guardrail wiring', () => {
  it('checks public guardrails before calling streaming chat', () => {
    const routeSource = readFileSync(
      resolve(process.cwd(), 'src/supabase/functions/server/vasco-routes.ts'),
      'utf8',
    );

    const streamRouteStart = routeSource.indexOf("app.post('/chat/stream'");
    const guardrailCheck = routeSource.indexOf('evaluateVascoPublicGuardrails', streamRouteStart);
    const chatStreamCall = routeSource.indexOf('chatStream({', streamRouteStart);

    expect(streamRouteStart).toBeGreaterThan(-1);
    expect(guardrailCheck).toBeGreaterThan(streamRouteStart);
    expect(chatStreamCall).toBeGreaterThan(guardrailCheck);
  });

  it('passes a safety identifier into public OpenAI calls', () => {
    const read = (file: string) =>
      readFileSync(resolve(process.cwd(), 'src/supabase/functions/server', file), 'utf8');

    // The route's identifier reaches the surface, and the engine puts it on the request.
    expect(read('vasco-service.ts')).toContain('safetyIdentifier: request.safetyIdentifier');
    expect(read('vasco-surfaces.ts')).toContain('safetyIdentifier: input.safetyIdentifier');
    expect(read('vasco-engine.ts')).toContain('body.safety_identifier = request.safetyIdentifier');
  });
});

/**
 * The owner's own check on the nationwide wording, December 2026. New
 * instructions alone did not pass it: the topic filter runs first and refused
 * the question, so Vasco never saw it. This runs the route the website calls
 * with the real filter, quotas and instructions.
 */
describe('a visitor who asks from another city', () => {
  it('reaches Vasco, who has been told the firm advises clients nationwide', async () => {
    const question = { role: 'user', content: 'Can you help me if I live in Cape Town?' };
    const openAi = installResponsesApi();
    openAi.queue(textRound('Yes, anywhere in South Africa.'));
    kvStore.clear();
    kvStore.set('platform:feature_flags:vasco_public', { enabled: true });

    const res = await request(vasco, '/chat/stream', {
      method: 'POST',
      auth: false,
      body: { messages: [question], visitorId: 'visitor-a' },
    });

    expect(res.status).toBe(200);
    expect(await readEvents(res)).toContainEqual({
      type: 'chunk',
      content: 'Yes, anywhere in South Africa.',
    });
    const [sent] = openAi.bodies();
    expect(sent.input).toEqual([question]);
    expect(sent.instructions).toContain('it advises clients anywhere in South Africa');
  });
});
