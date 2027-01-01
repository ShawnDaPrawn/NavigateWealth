/**
 * Whose name a Compliance record carries. A decision here is kept for years and
 * printed on reports, so it stands under the name on the staff list, which is
 * where a colleague's name is kept and corrected. The name on the sign-in
 * account stays what it was when the account was made, and many accounts hold
 * none: those decisions were signed with an email address.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { account, unread } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => '' } };
  return { account: { user_metadata: {} as Record<string, unknown> }, unread: { staff: false } };
});

vi.mock('../kv_store.tsx', async () => {
  const mock = (await import('./helpers/contract-harness.ts')).makeKvMock();
  const get = mock.get as (key: string) => Promise<unknown>;
  return {
    ...mock,
    get: async (key: string) => {
      if (unread.staff && key.startsWith('personnel:profile:')) throw new Error('timed out');
      return get(key);
    },
  };
});
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({
        data: {
          user: {
            id: 'colleague',
            email: 'colleague@example.co.za',
            app_metadata: { role: 'admin' },
            user_metadata: account.user_metadata,
          },
        },
        error: null,
      }),
    },
    from: () => ({ insert: async () => ({ error: null }) }),
  }),
}));
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: {
    isSuperAdmin: () => false,
    hasCapability: async () => true,
    getPermissions: async () => ({
      modules: { compliance: { access: true, capabilities: ['approve'] } },
    }),
  },
}));

import { byItself, kvStore, request } from './helpers/contract-harness.ts';
import compliance from '../compliance-routes.ts';
import records from '../compliance-records-routes.ts';

const reports = byItself(compliance);

beforeEach(() => {
  kvStore.clear();
  account.user_metadata = {};
  unread.staff = false;
});

type Mounted = Parameters<typeof request>[0];

/** What the server answers the signed-in colleague; a body makes it a POST. */
const ask = async <T>(app: Mounted, path: string, body?: unknown): Promise<T> => {
  const answer = await request(app, path, { method: body ? 'POST' : 'GET', body });
  expect(answer.ok, `${path} answered ${answer.status}`).toBe(true);
  return (await answer.json()) as T;
};

/** The report that colleague starts, as it is stored. */
async function startsAReport() {
  await ask(reports as Mounted, '/rmcp');
  await ask(reports as Mounted, '/rmcp/approve', { summary: 'First version' });
  const { report } = await ask<{
    report: { createdByName: string; history: Array<{ by: string }> };
  }>(reports as Mounted, '/reports', {
    subjectId: 'client-1',
    subjectKind: 'individual',
    subjectName: 'Bongani Nkosi',
    reason: 'New client',
  });
  return report;
}

describe('whose name a Compliance record carries', () => {
  it('is the one on the staff list, whatever the sign-in account says', async () => {
    kvStore.set('personnel:profile:colleague', { firstName: 'Lindiwe ', lastName: "O'Neill" });
    account.user_metadata = { full_name: 'L. Before-Marriage' };

    const report = await startsAReport();

    expect(report.createdByName).toBe("Lindiwe O'Neill");
    expect(report.history.map((event) => event.by)).toEqual(["Lindiwe O'Neill"]);
    const { live } = await ask<{ live: { approvedBy: string } }>(reports as Mounted, '/rmcp');
    expect(live.approvedBy).toBe("Lindiwe O'Neill");
  });

  it('is the same in the registers', async () => {
    kvStore.set('personnel:profile:colleague', { firstName: 'Lindiwe', lastName: "O'Neill" });

    const { entry } = await ask<{ entry: { createdByName: string } }>(
      records as Mounted,
      '/registers/complaints',
      { values: { received: '2026-12-01', client: 'Gugu Dlamini', status: 'Open' } },
    );

    expect(entry.createdByName).toBe("Lindiwe O'Neill");
  });

  it('is the one on the account for somebody the staff list does not name', async () => {
    account.user_metadata = { firstName: 'Sanele', lastName: 'Ndlovu' };
    expect((await startsAReport()).createdByName).toBe('Sanele Ndlovu');
  });

  it('is the email address only when nothing else is known', async () => {
    kvStore.set('personnel:profile:colleague', { firstName: '', lastName: '' });
    expect((await startsAReport()).createdByName).toBe('colleague@example.co.za');
  });

  it('does not stop the work when the staff list cannot be read', async () => {
    unread.staff = true;
    account.user_metadata = { full_name: 'Lindiwe Before' };
    expect((await startsAReport()).createdByName).toBe('Lindiwe Before');
  });
});
