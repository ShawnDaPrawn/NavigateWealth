/**
 * POST /tasks/renewal-alerts/scan — renewal alerts in To-Do.
 *
 * A dry run lists the policies whose anniversary falls in the window and
 * writes nothing. A real scan makes one task per policy and anniversary,
 * linked to the client, and a second scan makes none. It needs the To-Do
 * create permission and Clients access.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/tasks-renewal-alerts.contract.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';

const { rpc, grant } = vi.hoisted(() => ({ rpc: vi.fn(), grant: vi.fn() }));

vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin', 'super-admin', 'super_admin'],
    'denied',
  ),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: { hasCapability: grant },
}));
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({ createClient: () => ({ rpc }) }));
vi.mock('../repositories/tasks-repository.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../repositories/tasks-repository.ts')>()),
  nextTaskOrder: vi.fn(async () => 7),
}));

import app from '../tasks-routes.ts';
import { nextAnniversary } from '../integrations-policy-renewals.ts';
import { renewalAlerts } from '../repositories/renewal-alert-repository.ts';
import { tasks } from '../repositories/tasks-repository.ts';
import { MARKER_BATCH } from '../tasks-renewal-alerts-routes.ts';

const clientId = 'aaaabbbb-cccc-4ddd-aeee-ffffffff0011';
const scan = (body: unknown, as?: string) =>
  request(app, '/renewal-alerts/scan', { method: 'POST', body, as });

const policy = (id: string, inception: string, extra: Record<string, unknown> = {}) => ({
  id,
  clientId,
  categoryId: 'risk_planning',
  providerName: 'Discovery',
  data: { inc: inception, pn: `POL-${id}` },
  ...extra,
});

const taskRows = () =>
  [...kvStore.entries()].filter(([key]) => key.startsWith('task:')).map(([, value]) => value);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T08:00:00Z'));
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  kvStore.clear();
  grant.mockReset().mockResolvedValue(true);
  rpc.mockReset().mockResolvedValue({ data: true, error: null });
  kvStore.set('config:schema:risk_planning', {
    categoryId: 'risk_planning',
    fields: [
      { id: 'pn', name: 'Policy Number', type: 'text' },
      { id: 'inc', name: 'Date of Inception', type: 'date' },
    ],
  });
  kvStore.set(`user_profile:${clientId}:personal_info`, {
    personalInformation: { firstName: 'Lee', lastName: 'Day' },
  });
  kvStore.set(`policies:client:${clientId}`, [
    policy('soon', '2019-12-20'), // 4 days away
    policy('month', '2021-01-10'), // 25 days away
    policy('later', '2020-06-01'), // outside a 60-day window
    policy('old', '2018-12-18', { archived: true }),
  ]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('POST /tasks/renewal-alerts/scan', () => {
  it('previews the anniversaries in the window, soonest first, and writes nothing', async () => {
    const res = await scan({ daysAhead: 60, dryRun: true });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.summary).toEqual({
      totalPoliciesScanned: 3,
      candidatesFound: 2,
      tasksToCreate: 2,
      skippedExisting: 0,
      tasksCreated: 0,
    });
    expect(
      body.candidates.map((c: Record<string, unknown>) => [
        c.policyNumber,
        c.nextAnniversary,
        c.daysUntil,
        c.clientName,
      ]),
    ).toEqual([
      ['POL-soon', '2026-12-20', 4, 'Lee Day'],
      ['POL-month', '2027-01-10', 25, 'Lee Day'],
    ]);
    expect(taskRows()).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('makes one task per anniversary, linked to the client, and none on a second scan', async () => {
    const first = await (await scan({ daysAhead: 60, dryRun: false })).json();
    expect(first.summary).toMatchObject({ tasksCreated: 2, tasksToCreate: 0, skippedExisting: 0 });
    const made = taskRows() as Array<Record<string, unknown>>;
    expect(made).toHaveLength(2);
    const soon = made.find((task) => task.due_date === '2026-12-20')!;
    expect(soon).toMatchObject({
      title: 'Policy renewal: Discovery Risk Planning',
      status: 'new',
      priority: 'critical',
      tags: ['renewal'],
      assignee_id: null,
      created_by: 'test-user',
    });
    expect(String(soon.description)).toContain('reaches its anniversary on 20 December 2026');
    // The client and policy number stay behind the client link.
    expect(JSON.stringify(made)).not.toMatch(/Lee|Day|POL-/);
    expect(made.find((task) => task.due_date === '2027-01-10')).toMatchObject({
      priority: 'medium',
    });
    expect(rpc).toHaveBeenCalledWith(
      'set_task_client',
      expect.objectContaining({ p_task: soon.id, p_client: clientId, p_expected: null }),
    );

    const second = await (await scan({ daysAhead: 60, dryRun: false })).json();
    expect(second.summary).toMatchObject({ tasksCreated: 0, skippedExisting: 2 });
    expect(second.candidates.every((c: { alreadyHasTask: boolean }) => c.alreadyHasTask)).toBe(
      true,
    );
    expect(taskRows()).toHaveLength(2);
  });

  it('withdraws a task whose client link fails, so the next scan tries again', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    const first = await (await scan({ daysAhead: 60, dryRun: false })).json();
    expect(first.summary).toMatchObject({ tasksCreated: 1, tasksToCreate: 1 });
    expect(taskRows()).toHaveLength(1);
    const retry = await (await scan({ daysAhead: 60, dryRun: false })).json();
    expect(retry.summary).toMatchObject({ tasksCreated: 1, skippedExisting: 1 });
    expect(taskRows()).toHaveLength(2);
  });

  it('gives the claim back when a task cannot be saved, so the next scan tries again', async () => {
    vi.spyOn(tasks, 'putIfAbsent').mockRejectedValueOnce(new Error('connection reset'));
    const first = await (await scan({ daysAhead: 60, dryRun: false })).json();
    expect(first.summary).toMatchObject({ tasksCreated: 1, tasksToCreate: 1 });
    expect(taskRows()).toHaveLength(1);
    const retry = await (await scan({ daysAhead: 60, dryRun: false })).json();
    expect(retry.summary).toMatchObject({ tasksCreated: 1, skippedExisting: 1 });
    expect(taskRows()).toHaveLength(2);
  });

  it('reads the markers of a large book in batches', async () => {
    const many = Array.from({ length: MARKER_BATCH + 5 }, (_, i) => policy(`p${i}`, '2019-12-20'));
    kvStore.set(`policies:client:${clientId}`, many);
    const getMany = vi.spyOn(renewalAlerts, 'getMany');
    const body = await (await scan({ daysAhead: 60, dryRun: true })).json();
    expect(body.summary.candidatesFound).toBe(MARKER_BATCH + 5);
    expect(getMany.mock.calls.map(([keys]) => keys.length)).toEqual([MARKER_BATCH, 5]);
  });

  it('refuses without To-Do create or Clients access, and a window out of range', async () => {
    expect((await scan({ daysAhead: 60 }, 'client')).status).toBe(403);
    for (const denied of ['tasks', 'clients']) {
      grant.mockImplementation(async (_user: string, module: string) => module !== denied);
      expect((await scan({ daysAhead: 60, dryRun: false }, 'admin')).status).toBe(403);
    }
    grant.mockResolvedValue(true);
    expect((await scan({ daysAhead: 0 })).status).toBe(400);
    expect((await scan({ daysAhead: 400 })).status).toBe(400);
    expect(taskRows()).toEqual([]);
  });
});

describe('nextAnniversary', () => {
  const today = new Date('2026-12-16T08:00:00Z');
  it('is today when the anniversary is today, and next year once it has passed', () => {
    expect(nextAnniversary('2020-12-16', today)).toEqual({ date: '2026-12-16', daysUntil: 0 });
    expect(nextAnniversary('2020-12-15', today)).toEqual({ date: '2027-12-15', daysUntil: 364 });
  });
  it('waits a full year for a policy that started this year', () => {
    expect(nextAnniversary('2026-12-20', today)).toEqual({ date: '2027-12-20', daysUntil: 369 });
  });
  it('puts 29 February on 28 February outside leap years', () => {
    expect(nextAnniversary('2024-02-29', today)?.date).toBe('2027-02-28');
    expect(nextAnniversary('not a date', today)).toBeNull();
  });
});
