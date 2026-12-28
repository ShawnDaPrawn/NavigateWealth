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
vi.mock('../vasco-rag-service.ts', () => ({
  retrieveContext: vi.fn(async () => []),
  loadSources: vi.fn(async () => ({
    sources: [
      {
        sourceType: 'article',
        title: 'The university bill that arrives before the first lecture',
        slug: 'university-bill',
      },
    ],
  })),
}));
vi.mock('../vasco-analytics-service.ts', () => ({
  trackChatEvent: vi.fn(async () => undefined),
  trackGuardrailEvent: vi.fn(async () => undefined),
  trackTopic: vi.fn(async () => undefined),
}));

import { kvStore, request } from './helpers/contract-harness.ts';
import { installResponsesApi, readEvents, textRound } from './helpers/responses-api.ts';
import vasco from '../vasco-routes.ts';
import { trackChatEvent } from '../vasco-analytics-service.ts';
import { retrieveContext } from '../vasco-rag-service.ts';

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
 * New instructions alone do not get a question answered: the topic filter runs
 * first, and until December 2026 it refused every question here, so Vasco never
 * saw them. This runs the route the website calls with the real filter, quotas
 * and instructions.
 */
describe('a visitor with an everyday question', () => {
  async function ask(content: string, path = '/chat/stream') {
    const openAi = installResponsesApi();
    openAi.queue(textRound('Yes, anywhere in South Africa.'));
    kvStore.clear();
    kvStore.set('platform:feature_flags:vasco_public', { enabled: true });
    const res = await request(vasco, path, {
      method: 'POST',
      auth: false,
      body: { messages: [{ role: 'user', content }], visitorId: 'visitor-a' },
    });
    return { res, openAi };
  }

  it.each([
    'What services do you offer?',
    'What are your fees?',
    'How do I book a consultation?',
    'What is life insurance?',
  ])('reaches Vasco: %s', async (question) => {
    const { res, openAi } = await ask(question);

    expect(res.status).toBe(200);
    await readEvents(res);
    expect(openAi.bodies()[0].input).toEqual([{ role: 'user', content: question }]);
  });

  it('reaches Vasco from another city, who has been told the firm advises clients nationwide', async () => {
    const question = 'Can you help me if I live in Cape Town?';
    const { res, openAi } = await ask(question);

    expect(res.status).toBe(200);
    expect(await readEvents(res)).toContainEqual({
      type: 'chunk',
      content: 'Yes, anywhere in South Africa.',
    });
    const [sent] = openAi.bodies();
    expect(sent.input).toEqual([{ role: 'user', content: question }]);
    expect(sent.instructions).toContain('it advises clients anywhere in South Africa');
  });

  // The dashboard's "used article context" counts what Vasco was given, which it
  // did before links were limited to the articles an answer names.
  it.each(['/chat', '/chat/stream'])(
    'is counted as having had an article to draw on: %s',
    async (path) => {
      vi.mocked(trackChatEvent).mockClear();
      vi.mocked(retrieveContext).mockResolvedValueOnce([
        {
          sourceType: 'article',
          sourceId: 'a1',
          articleTitle: 'The university bill that arrives before the first lecture',
          articleSlug: 'university-bill',
          text: 'Fees are due in January.',
          score: 0.4,
        },
      ]);

      const { res } = await ask('What are your fees?', path);

      const body = await res.text();
      expect(body).toContain('"citations":[]');
      expect(trackChatEvent).toHaveBeenCalledWith(expect.objectContaining({ hadRagContext: true }));
    },
  );

  it('is told what Vasco covers, and costs nothing, when the question is general knowledge', async () => {
    const { res, openAi } = await ask('What is the capital of France?');

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'topic_blocked' });
    expect(openAi.bodies()).toEqual([]);
  });
});
