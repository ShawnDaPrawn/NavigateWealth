// @vitest-environment node
/**
 * What a saved Record of Advice draft keeps, through the real routes and
 * service. The wizard sends its whole copy of the draft back on every step, so
 * the copy can be older than what the server stored in the meantime, and it can
 * name another client than the one the answers were given for.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../auth-mw.ts', () => ({
  requireAuth: async (c: any, next: () => Promise<void>) => {
    c.set('userRole', 'admin');
    c.set('userId', 'adviser-1');
    c.set('user', { id: 'adviser-1' });
    await next();
  },
}));

const app = (await import('../advice-engine/advice-engine-roa-routes.ts')).default;

const send = async (method: string, path: string, body: unknown) => {
  const res = await app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
  return (await res.json()).draft;
};

const row = (key: string) => kvStore.get(key) as Record<string, any> | undefined;
const narrative = (markdown: string) => ({
  cover: { moduleId: 'cover', sections: [{ id: 'need', title: 'Need', markdown }] },
});

/** A draft for the first client with one finished conversation and one upload. */
function seedDraft(overrides: Record<string, unknown> = {}) {
  const draft = {
    id: 'draft-1',
    clientId: 'client-a',
    clientSnapshot: { clientId: 'client-a', displayName: 'Ann Example' },
    contextCapturedAt: '2026-06-01T08:00:00.000Z',
    selectedModules: ['cover'],
    moduleData: { cover: { cover_amount: '2000000' } },
    moduleOutputs: { cover: { values: { cover_amount: '2000000' } } },
    moduleEvidence: { cover: { quote: { id: 'ev-1', storagePath: 'roa:evidence:ev-1' } } },
    moduleConversationStatus: { cover: 'complete' },
    moduleNarratives: narrative('Ann is short of R2m.'),
    generatedDocuments: [{ id: 'doc-1' }],
    status: 'complete',
    version: 1,
    createdBy: 'adviser-1',
    adviserId: 'adviser-1',
    createdAt: '2026-06-01T08:00:00.000Z',
    updatedAt: '2026-06-01T08:00:00.000Z',
    ...overrides,
  };
  kvStore.set('roa:draft:draft-1', draft);
  kvStore.set('roa:client:client-a:draft:draft-1', { draftId: 'draft-1' });
  kvStore.set('roa:conversation:draft-1:cover', { moduleId: 'cover', messages: ['Ann earns'] });
  kvStore.set('roa:evidence:ev-1', { id: 'ev-1', draftId: 'draft-1' });
  kvStore.set('document:client-a:ev-1', { id: 'ev-1' });
  kvStore.set('document:client-a:doc-1', { id: 'doc-1' });
  return draft;
}

beforeEach(() => {
  kvStore.clear();
  for (const [id, firstName] of [
    ['client-a', 'Ann'],
    ['client-b', 'Ben'],
  ]) {
    kvStore.set(`user_profile:${id}:personal_info`, { firstName, lastName: 'Example' });
  }
});

describe('saving a Record of Advice draft', () => {
  it('keeps what the server stored after the wizard loaded its copy', async () => {
    const stored = seedDraft();
    await send('PUT', '/roa/drafts/draft-1', {
      ...stored,
      selectedModules: ['cover', 'investment'],
      moduleData: { cover: { cover_amount: '2500000' } },
      moduleNarratives: narrative('An older wording.'),
      moduleConversationStatus: { cover: 'in_progress' },
      moduleEvidence: {},
      generatedDocuments: [],
      compiledOutput: { id: 'made-up' },
      validationResults: { valid: true },
    });

    const saved = row('roa:draft:draft-1')!;
    // The wizard's own fields are saved.
    expect(saved.selectedModules).toEqual(['cover', 'investment']);
    expect(saved.moduleData.cover.cover_amount).toBe('2500000');
    // The rest is written by the conversation, upload and document endpoints.
    expect(saved.moduleNarratives).toEqual(stored.moduleNarratives);
    expect(saved.moduleConversationStatus).toEqual({ cover: 'complete' });
    expect(saved.moduleEvidence).toEqual(stored.moduleEvidence);
    expect(saved.generatedDocuments).toEqual(stored.generatedDocuments);
    expect(saved.compiledOutput).toBeUndefined();
    expect(saved.validationResults).toBeUndefined();
  });

  it('never saves a new draft over one that exists', async () => {
    const stored = seedDraft({ adviserId: 'adviser-2', createdBy: 'adviser-2' });
    const created = await send('POST', '/roa/drafts', { id: 'draft-1', selectedModules: [] });

    expect(created.id).not.toBe('draft-1');
    expect(row('roa:draft:draft-1')).toEqual(stored);
  });
});

describe('changing the client on a draft', () => {
  const expectFirstClientGone = () => {
    const saved = row('roa:draft:draft-1')!;
    expect(saved.selectedModules).toEqual(['cover']);
    expect(saved.moduleData).toEqual({});
    for (const field of [
      'moduleOutputs',
      'moduleEvidence',
      'moduleNarratives',
      'moduleConversationStatus',
      'generatedDocuments',
    ]) {
      expect(saved[field], field).toBeUndefined();
    }
    for (const key of [
      'roa:conversation:draft-1:cover',
      'roa:evidence:ev-1',
      'roa:client:client-a:draft:draft-1',
      'document:client-a:ev-1',
      'document:client-a:doc-1',
    ]) {
      expect(kvStore.has(key), key).toBe(false);
    }
    return saved;
  };

  it('clears the answers, files and conversations of the client before', async () => {
    const stored = seedDraft();
    await send('PUT', '/roa/drafts/draft-1', { ...stored, clientId: 'client-b' });

    const saved = expectFirstClientGone();
    expect(saved.clientId).toBe('client-b');
    expect(saved.clientSnapshot.displayName).toBe('Ben Example');
  });

  it('takes the client off when a new one is typed in instead', async () => {
    const stored = seedDraft();
    await send('PUT', '/roa/drafts/draft-1', {
      ...stored,
      clientId: null,
      clientData: { firstName: 'Cara', lastName: 'Sample' },
    });

    const saved = expectFirstClientGone();
    expect(saved.clientId).toBeUndefined();
    expect(saved.clientData).toEqual({ firstName: 'Cara', lastName: 'Sample' });
    expect(saved.clientSnapshot).toBeUndefined();
  });

  it('keeps the answers when a typed-in client is linked to their profile', async () => {
    const stored = seedDraft({
      clientId: undefined,
      clientSnapshot: undefined,
      clientData: { firstName: 'Ben', lastName: 'Example' },
    });
    await send('PUT', '/roa/drafts/draft-1', {
      ...stored,
      clientId: 'client-b',
      clientData: null,
    });

    const saved = row('roa:draft:draft-1')!;
    expect(saved.clientSnapshot.displayName).toBe('Ben Example');
    expect(saved.clientData).toBeUndefined();
    expect(saved.moduleData).toEqual(stored.moduleData);
    expect(saved.moduleNarratives).toEqual(stored.moduleNarratives);
  });
});
