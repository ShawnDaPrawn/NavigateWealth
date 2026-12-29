/**
 * What the registers say in words. They are read by the FSCA and the FIC, on
 * paper and in the Excel file, so a date is written out and one is not "files".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return { requireAdmin: makeRoleGate(['admin', 'super_admin'], 'ADMIN_REQUIRED') };
});
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: {
    isSuperAdmin: () => true,
    hasCapability: async () => true,
    getPermissions: async () => ({ modules: {} }),
  },
}));

import { kvStore, request } from './helpers/contract-harness.ts';
import records from '../compliance-records-routes.ts';

type Entries = { entries: Array<{ values: Record<string, string> }> };
const register = async (id: string) =>
  ((await (await request(records, `/registers/${id}`)).json()) as Entries).entries;

const finalised = {
  number: 'RR-2026-0001',
  status: 'finalised',
  answers: {},
  adverseMedia: { status: 'not_run', findings: [] },
  screening: null,
  score: 12,
  scoreBand: 'low',
  band: 'low',
  createdAt: '2026-11-20T08:00:00.000Z',
  updatedAt: '2026-11-20T10:00:00.000Z',
  finalisedAt: '2026-11-20T10:00:00.000Z',
  finalisedBy: 'Tebogo Sithole',
  nextReviewOn: '2029-11-20',
  history: [],
};

beforeEach(() => kvStore.clear());

describe('the client due diligence register', () => {
  it('writes out the day an identity was verified, for a person and for a company', async () => {
    kvStore.set('compliance:report:r1', {
      ...finalised,
      id: 'r1',
      subjectId: 'c1',
      subjectKind: 'individual',
      subjectName: 'Thandi Nkosi',
      identity: {
        method: 'manual',
        documentSeen: 'Green ID book',
        // 1 a.m. on the 20th in South Africa.
        verifiedAt: '2026-11-19T23:00:00.000Z',
      },
    });
    kvStore.set('compliance:report:r2', {
      ...finalised,
      id: 'r2',
      subjectId: 'e1',
      subjectKind: 'company',
      subjectName: 'Acme Trading (Pty) Ltd',
      identity: { method: '', documentSeen: '', verifiedAt: '' },
      entity: {
        confirmed: true,
        documentType: 'CoR 14.3',
        documentSeenOn: '2026-11-18',
        confirmedAt: '2026-11-20T09:00:00.000Z',
        confirmedBy: 'Tebogo Sithole',
        notes: '',
      },
    });
    const said = Object.fromEntries(
      (await register('due-diligence')).map((e) => [e.values.client, e.values.identity]),
    );
    expect(said).toEqual({
      'Thandi Nkosi': 'Green ID book, 20 Nov 2026',
      'Acme Trading (Pty) Ltd': 'CoR 14.3, 20 Nov 2026',
    });
  });
});

describe('the breaches register', () => {
  it('counts the client files of a review in words', async () => {
    const review = (files: unknown[]) =>
      request(records, '/file-reviews', {
        method: 'POST',
        body: { adviser: 'T Sithole', period: 'Nov 2026', checks: ['a', 'b'], files },
      });
    await review([
      { client: 'A', failed: [0], note: '' },
      { client: 'B', failed: [], note: '' },
    ]);
    expect((await register('breaches'))[0].values.impact).toBe('1 client file');
    kvStore.clear();
    await review([
      { client: 'A', failed: [0], note: '' },
      { client: 'B', failed: [1], note: '' },
    ]);
    expect((await register('breaches'))[0].values.impact).toBe('2 client files');
  });
});
