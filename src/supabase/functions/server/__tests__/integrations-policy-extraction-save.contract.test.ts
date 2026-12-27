/**
 * Reading a policy document takes the AI 10 to 30 seconds, and a client's
 * policies are one stored row. Whatever an adviser, a portal run or the
 * portfolio table saves to that row during the wait must still be there when
 * the reading is stored.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => 'test' } }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return { requireAdmin: makeRoleGate(['admin'], 'FORBIDDEN_ADMIN') };
});
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => (_c: unknown, next: () => Promise<void>) => next(),
}));

const reading = vi.hoisted(() => ({ duringWait: () => {} }));
vi.mock('../policy-extraction-service.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../policy-extraction-service.ts')>()),
  extractPolicyDocument: vi.fn(async () => {
    reading.duringWait();
    return {
      extraction: {
        status: 'completed',
        extractedAt: '2026-03-02T08:00:30.000Z',
        confidence: 0.9,
        extractedData: { benefits: [], overallConfidence: 0.9 },
      },
      fieldMappings: [
        {
          canonicalKey: 'premiumAmount',
          schemaFieldId: 'rp_6',
          schemaFieldName: 'Premium',
          value: 950,
          confidence: 0.9,
        },
      ],
    };
  }),
}));

import app from '../integrations-policy-extraction-routes.ts';

const ROW = 'policies:client:c1';
const document = (over = {}) => ({
  storageKey: 'c1/p1/a.pdf',
  fileName: 'a.pdf',
  uploadDate: '2026-03-01T08:00:00.000Z',
  ...over,
});
const policy = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  clientId: 'c1',
  categoryId: 'risk_planning',
  providerId: 'prov-1',
  providerName: 'Example Life',
  data: { rp_1: 'L-1', rp_6: 800 },
  document: document(),
  ...over,
});
const stored = () => kvStore.get(ROW) as Array<Record<string, any>>;

/** What an adviser does while the document is being read. */
function adviserSavesDuringTheWait() {
  reading.duringWait = () => {
    const [first, ...rest] = stored();
    kvStore.set(ROW, [
      { ...first, data: { ...first.data, rp_6: 875 }, lockedFields: ['rp_1'] },
      ...rest,
      { id: 'p2', clientId: 'c1', categoryId: 'medical_aid', data: { ma_6: 4000 } },
    ]);
  };
}

const extract = () =>
  request(app, '/policy-extraction/extract', {
    method: 'POST',
    body: { policyId: 'p1', clientId: 'c1' },
  });
const reextractAll = async () =>
  (
    await request(app, '/policy-extraction/bulk-reextract', {
      method: 'POST',
      body: { providerId: 'prov-1', dryRun: false },
    })
  ).text();

beforeEach(() => {
  kvStore.clear();
  kvStore.set(ROW, [policy()]);
  reading.duringWait = () => {};
});

describe('what an adviser saves while the AI reads a document', () => {
  it.each([
    ['one policy', extract],
    ['every policy with a provider', reextractAll],
  ])('is kept when %s is read', async (_name, run) => {
    adviserSavesDuringTheWait();
    await run();

    expect(stored().map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(stored()[0]).toMatchObject({
      data: { rp_1: 'L-1', rp_6: 875 },
      lockedFields: ['rp_1'],
      extraction: { status: 'completed', confidence: 0.9 },
      lastFieldMappingsSnapshot: [{ f: 'rp_6', v: 950 }],
    });
  });

  it('compares the reading with the figure the policy holds now', async () => {
    adviserSavesDuringTheWait();
    const body = await (await extract()).json();
    expect(body.diff).toEqual([
      expect.objectContaining({ schemaFieldId: 'rp_6', oldValue: 875, newValue: 950 }),
    ]);
  });

  it.each([
    ['replaced', document({ storageKey: 'c1/p1/b.pdf', fileName: 'b.pdf' })],
    ['replaced under the same path', document({ uploadDate: '2026-03-02T08:00:10.000Z' })],
    ['removed', undefined],
  ])('does not put a reading on a document that was %s', async (_name, next) => {
    reading.duringWait = () => kvStore.set(ROW, [policy({ document: next })]);
    const response = await extract();
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/changed or removed/);
    expect(stored()[0]).toEqual(JSON.parse(JSON.stringify(policy({ document: next }))));
  });

  it('does not bring back a policy that was deleted', async () => {
    reading.duringWait = () => kvStore.set(ROW, []);
    expect((await extract()).status).toBe(409);
    expect(stored()).toEqual([]);
  });

  it('keeps the previous reading in the history, once', async () => {
    kvStore.set(ROW, [
      policy({
        extraction: {
          status: 'completed',
          extractedAt: '2026-02-01T08:00:00.000Z',
          confidence: 0.5,
        },
        lastFieldMappingsSnapshot: [
          { k: 'premiumAmount', f: 'rp_6', n: 'Premium', v: 700, c: 0.5 },
        ],
      }),
    ]);
    expect(await (await extract()).json()).toMatchObject({ historyCount: 1 });
    await reextractAll();
    expect(stored()[0].extractionHistory).toMatchObject([
      { confidence: 0.5, fieldMappingsSnapshot: [{ f: 'rp_6', v: 700 }] },
      { confidence: 0.9, fieldMappingsSnapshot: [{ f: 'rp_6', v: 950 }] },
    ]);
  });
});
