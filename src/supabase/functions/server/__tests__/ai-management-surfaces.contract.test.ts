/**
 * GET /ai-management/surfaces — what AI Management shows about Vasco.
 *
 * The page this feeds replaced a table of five "assistants" with a hard-coded
 * model name beside each. The point of the endpoint is that everything on the
 * page is read, not typed: the model is the one a conversation would get, and
 * the library counts come from the entries themselves.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const env = vi.hoisted(() => ({ key: 'test-key' as string | undefined }));
vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => undefined } };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', () => ({
  requireAdmin: async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../ai-management-service.ts', () => ({ getAllAgents: vi.fn(), getAgent: vi.fn() }));
vi.mock('../vasco-rag-service.ts', () => ({
  removeKnowledgeEntryFromIndex: vi.fn(),
  syncKnowledgeEntry: vi.fn(),
  retrieveContext: vi.fn(async () => []),
}));
vi.mock('../kb-link-service.ts', () => ({
  fetchErrorMessage: vi.fn(),
  fetchForEntry: vi.fn(),
  refreshLinkEntry: vi.fn(),
}));
vi.mock('../kb-link-fetcher.ts', () => ({ validateLinkUrl: vi.fn() }));
vi.mock('../client-portal-service.ts', () => ({ getPortfolioSummary: vi.fn() }));
vi.mock('../client-management-service.ts', () => ({ ClientsService: class {} }));

const kb = vi.hoisted(() => ({ getAllEntries: vi.fn(async () => [] as unknown[]) }));
vi.mock('../kb-service.ts', () => kb);

const models = vi.hoisted(() => ({
  resolvePreferredModel: vi.fn(async (_preferences: readonly string[], envVar: string) =>
    envVar === 'OPENAI_VASCO_TEAM_MODEL' ? 'gpt-6.2-astra' : 'gpt-6.2-sol',
  ),
}));
vi.mock('../ai-model-config.ts', () => ({
  OPENAI_FALLBACK_MODEL: 'gpt-4o',
  getOpenAIKey: () => 'test-key',
  ...models,
}));

(globalThis as unknown as { Deno: { env: { get: (k: string) => string | undefined } } }).Deno = {
  env: { get: (key: string) => (key === 'OPENAI_API_KEY' ? env.key : undefined) },
};

const app = (await import('../ai-management-routes.ts')).default;

type Surfaces = {
  configured: boolean;
  libraries: Record<string, number>;
  surfaces: Array<{
    id: string;
    name: string;
    model: string | null;
    reads: string[];
    libraries: string[];
  }>;
};
const read = async () => (await (await app.request('/surfaces')).json()) as Surfaces;

beforeEach(() => {
  env.key = 'test-key';
  kb.getAllEntries.mockReset();
  kb.getAllEntries.mockResolvedValue([]);
  // mockReset, not mockClear: a test that makes the probe fail must not leave
  // it failing for the next one.
  models.resolvePreferredModel.mockReset();
});

describe('GET /surfaces', () => {
  it('describes the three surfaces with the model each would actually answer with', async () => {
    const body = await read();

    expect(body.configured).toBe(true);
    expect(body.surfaces.map((surface) => [surface.id, surface.name, surface.model])).toEqual([
      ['public', 'Website', 'gpt-6.2-sol'],
      ['portal', 'Client portal', 'gpt-6.2-sol'],
      ['team', 'Team', 'gpt-6.2-astra'],
    ]);
    expect(body.surfaces[0].reads).toEqual(['Knowledge library and published articles']);
    expect(body.surfaces[2].libraries).toEqual(['general', 'advanced', 'team']);
    // Resolved the way a conversation resolves it: ranking plus the surface's own setting.
    expect(models.resolvePreferredModel).toHaveBeenCalledWith(
      expect.arrayContaining(['gpt-6.2-sol']),
      'OPENAI_VASCO_PUBLIC_MODEL',
    );
  });

  it('counts live material per library and ignores drafts and archived entries', async () => {
    kb.getAllEntries.mockResolvedValue([
      { status: 'active', agentScope: 'all' },
      { status: 'active', agentScope: 'all' },
      { status: 'active', agentScope: ['vasco-authenticated', 'advice-engine'] },
      { status: 'active', agentScope: ['advice-engine'] },
      { status: 'draft', agentScope: ['advice-engine'] },
      { status: 'archived', agentScope: 'all' },
    ]);

    expect((await read()).libraries).toEqual({ general: 2, advanced: 1, team: 1 });
  });

  it('still describes the surfaces when the model cannot be read', async () => {
    models.resolvePreferredModel.mockRejectedValue(new Error('probe failed'));
    const body = await read();
    expect(body.surfaces.map((surface) => surface.model)).toEqual([null, null, null]);
  });

  it('does not call a library empty that could not be read', async () => {
    kb.getAllEntries.mockRejectedValue(new Error('kv down'));
    const answer = await app.request('/surfaces');
    expect(answer.status).toBe(500);
    expect(await answer.text()).not.toMatch(/libraries|kv down/);
  });

  it('says when no OpenAI key is configured', async () => {
    env.key = undefined;
    expect((await read()).configured).toBe(false);
  });
});
