/**
 * Compliance counts days on the South African date (`shared/compliance/calendar.ts`).
 *
 * The Edge Function's clock is UTC, two hours behind South Africa, and the
 * nightly job runs at 01:30 South African time, when the UTC date is still
 * yesterday's. These tests run at that hour, through the real routers against
 * the in-memory KV, and check that the digest, the overview and the tasks the
 * routes raise all agree on which day it is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { authUsers, capabilities, sendEmail } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => undefined } };
  return {
    authUsers: new Map<string, Record<string, unknown>>(),
    capabilities: new Map<string, string[]>(),
    sendEmail: vi.fn(async (_params: Record<string, unknown>) => true),
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) => {
        const user = authUsers.get(token);
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } };
      },
    },
    rpc: async (_name: string, args: { candidate?: string }) => ({
      data: args.candidate === 'cron-secret',
      error: null,
    }),
    from: () => ({
      select: () => ({ data: [], error: null }),
      insert: async () => ({ error: null }),
    }),
  }),
}));
vi.mock('../personnel-permissions-service.ts', () => {
  const sets = () =>
    [...capabilities.entries()].map(([personnelId, caps]) => ({
      personnelId,
      modules: { compliance: { access: true, capabilities: caps } },
    }));
  return {
    PermissionsService: {
      isSuperAdmin: () => false,
      hasCapability: async (userId: string, module: string, capability: string) =>
        module === 'compliance' && (capabilities.get(userId) ?? []).includes(capability),
      getPermissions: async (userId: string) =>
        sets().find((s) => s.personnelId === userId) ?? null,
      getAllPermissions: async () => sets(),
    },
  };
});
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../compliance-adverse-media.ts', () => ({ runAdverseMedia: vi.fn() }));
vi.mock('../email-service.ts', () => ({
  sendEmail,
  isEmailConfigured: () => true,
  getFooterSettings: async () => ({}),
  createEmailTemplate: (content: string, options: Record<string, unknown>) =>
    `${String(options.title)}|${content}`,
}));

import { kvStore, multipart } from './helpers/contract-harness.ts';
import records from '../compliance-records-routes.ts';
import jobs from '../compliance-jobs-routes.ts';

type Target = { request: (path: string, init: RequestInit) => Response | Promise<Response> };
const call = async (
  target: Target,
  path: string,
  init: { method?: string; body?: unknown; form?: { body: string; contentType: string } } = {},
) => {
  const headers = new Headers({ Authorization: 'Bearer token-ki' });
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (init.form) headers.set('Content-Type', init.form.contentType);
  const res = await target.request(path, {
    method: init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET'),
    headers,
    body: init.form?.body ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  });
  return (await res.json()) as any;
};
const nightly = () =>
  jobs.request('/nightly', { method: 'POST', headers: { 'x-nw-cron-auth': 'cron-secret' } });
const upload = (listId: string, csv: string) =>
  call(records, `/lists/${listId}/upload`, {
    form: multipart([
      { name: 'file', value: csv, filename: 'list.csv', type: 'text/csv' },
      { name: 'versionDate', value: '2026-12-17' },
    ]),
  });
const dueOn = (nextDue: string) =>
  call(records, '/obligations', {
    method: 'PUT',
    body: {
      regulator: 'FIC',
      name: 'Risk and compliance return',
      frequency: 'Yearly',
      owner: 'KI',
      nextDue,
      lastDone: '',
      evidence: '',
    },
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // 01:30 on 18 December in South Africa; still the 17th in UTC.
  vi.setSystemTime(new Date('2026-12-17T23:30:00Z'));
  kvStore.clear();
  sendEmail.mockClear();
  // The compliance officer, who approves and is emailed the digest.
  kvStore.set('personnel:profile:ki', {
    id: 'ki',
    email: 'ki@example.co.za',
    firstName: 'Key',
    lastName: 'Individual',
    role: 'admin',
    status: 'active',
  });
  authUsers.set('token-ki', {
    id: 'ki',
    email: 'ki@example.co.za',
    app_metadata: { role: 'admin' },
    user_metadata: { full_name: 'Key Individual' },
  });
  capabilities.set('ki', ['view', 'create', 'edit', 'approve', 'export']);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('South African dates, between midnight and 02:00', () => {
  it('the nightly digest counts something due yesterday as overdue', async () => {
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    await dueOn('2026-12-17');
    sendEmail.mockClear();

    const { heartbeat } = (await (await nightly()).json()) as any;
    expect(heartbeat.summary.digest.sent).toBe(true);
    const digest = sendEmail.mock.calls
      .map(([params]) => params as Record<string, string>)
      .find((p) => p.kind === 'compliance_digest');
    expect(`${digest!.subject}\n${digest!.html}`).toContain('1 obligation is overdue');
    // Once a day, the South African day.
    expect(kvStore.has('compliance:notified:digest:2026-12-18')).toBe(true);
  });

  it('the overview agrees with the digest', async () => {
    await dueOn('2026-12-17');
    const overview = await call(records, '/overview');
    expect(overview.obligations.overdue).toBe(1);
    expect(overview.obligations.upcoming).toEqual([]);
  });

  it('a task due tomorrow is due on the South African tomorrow', async () => {
    kvStore.set('user_profile:c-1:personal_info', { firstName: 'Thandi', lastName: 'Mokoena' });
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    await nightly();
    const [alert] = (await call(records, '/lists')).alerts;
    await call(records, `/alerts/${alert.id}`, {
      body: { decision: 'confirmed', reason: 'Same date of birth' },
    });
    const task = [...kvStore.entries()]
      .filter(([key]) => key.startsWith('task:'))
      .map(([, value]) => value as { title: string; due_date: string })
      .find((t) => t.title.includes('Sanctions'));
    expect(task!.due_date).toBe('2026-12-19');
  });
});

it('dates a failed review breach on the local side of New Year', async () => {
  vi.setSystemTime(new Date('2026-12-31T23:00:00Z'));
  await call(records, '/file-reviews', {
    body: {
      adviser: 'A',
      period: 'Jan 2027',
      checks: ['Advice'],
      files: [{ client: 'B', failed: [0], note: 'Pending' }],
    },
  });
  const breaches = await call(records, '/registers/breaches');
  expect(breaches.entries[0].values.found).toBe('2027-01-01');
});
it('changes list freshness only after the last permitted calendar day', async () => {
  await upload('fic-tfs', 'Name\nSomebody Else\n');
  const stale = async () =>
    (await call(records, '/overview')).lists.find((l: { id: string }) => l.id === 'fic-tfs').stale;
  vi.setSystemTime(new Date('2027-03-17T21:59:00Z'));
  expect(await stale()).toBe(false);
  vi.setSystemTime(new Date('2027-03-17T22:00:00Z'));
  expect(await stale()).toBe(true);
});
