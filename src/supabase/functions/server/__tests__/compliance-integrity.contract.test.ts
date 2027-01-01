/**
 * What a compliance record must never do: pass a person against half a list,
 * lose an entry or an answer that was saved, or read an answer as another one.
 * Through the real routes against the in-memory KV.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { authUsers } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: {
      get: (key: string) =>
        ({ SUPER_ADMIN_EMAILS: '', NW_COMPLIANCE_NOTIFY: 'off' })[key] ?? `test-${key}`,
    },
  };
  return { authUsers: new Map<string, Record<string, unknown>>() };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) => {
        const user = authUsers.get(token);
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } };
      },
    },
    from: () => ({
      select: () => ({ data: [], error: null }),
      insert: async () => ({ error: null }),
    }),
  }),
}));
vi.mock('../personnel-permissions-service.ts', () => {
  const capabilities = ['view', 'create', 'edit', 'approve', 'export'];
  return {
    PermissionsService: {
      isSuperAdmin: () => false,
      hasCapability: async () => true,
      getPermissions: async () => ({ modules: { compliance: { access: true, capabilities } } }),
      getAllPermissions: async () => [],
    },
  };
});
vi.mock('../ai-usage-limit.ts', () => ({ chargeAiUsage: async () => null }));
vi.mock('../compliance-adverse-media.ts', () => ({ runAdverseMedia: vi.fn() }));

import * as kv from '../kv_store.tsx';
import { byItself, kvStore, multipart } from './helpers/contract-harness.ts';
import compliance from '../compliance-routes.ts';
import records from '../compliance-records-routes.ts';

const app = byItself(compliance);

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
  return { status: res.status, body: (await res.json()) as any };
};

const upload = (listId: string, csv: string) =>
  call(records, `/lists/${listId}/upload`, {
    form: multipart([
      { name: 'file', value: csv, filename: 'list.csv', type: 'text/csv' },
      { name: 'versionDate', value: '2026-11-26' },
    ]),
  });

async function approveRmcp(summary = 'First version') {
  await call(app, '/rmcp');
  return call(app, '/rmcp/approve', { body: { summary } });
}

async function startReport(body: Record<string, unknown> = {}) {
  const res = await call(app, '/reports', {
    body: {
      subjectId: 'client-1',
      subjectKind: 'individual',
      subjectName: 'Thandi Mokoena',
      reason: 'New client',
      ...body,
    },
  });
  return res.body.report as { id: string; number: string; answers: Record<string, number> };
}

const patch = (id: string, body: Record<string, unknown>) =>
  call(app, `/reports/${id}`, { method: 'PATCH', body });
const screenReport = (id: string) =>
  call(app, `/reports/${id}/screening`, { body: { name: 'Thandi Mokoena', dob: '1980-01-01' } });
const listChunks = (listId: string) =>
  [...kvStore.keys()].filter((k) => k.startsWith(`compliance:list-entries:${listId}:`));

beforeEach(() => {
  kvStore.clear();
  authUsers.clear();
  authUsers.set('token-ki', {
    id: 'ki',
    email: 'ki@example.co.za',
    app_metadata: { role: 'admin' },
    user_metadata: { full_name: 'Key Individual' },
  });
});

describe('a list that cannot be read in full', () => {
  it('fails the check instead of passing the person', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    const report = await startReport();
    // The list was replaced, and its old rows deleted, while this check was reading them.
    kvStore.delete(listChunks('fic-tfs')[0]!);

    const res = await screenReport(report.id);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/could not be read in full/);
    const stored = kvStore.get(`compliance:report:${report.id}`) as any;
    expect(stored.screening).toBeNull();

    const batch = await call(records, '/screening/batch', {
      body: { listId: 'fic-tfs', subjects: [{ id: 'c1', name: 'Thandi Mokoena' }] },
    });
    expect(batch.status).toBe(409);

    // Loading the file again repairs it.
    expect((await upload('fic-tfs', 'Name\nThandi Mokoena\n')).status).toBe(200);
    expect((await screenReport(report.id)).body.report.screening.hits).toHaveLength(1);
  });

  it('keeps both people when two are added to the watchlist at the same moment', async () => {
    await call(records, '/lists');
    const added = await Promise.all(
      ['Declined Person', 'Exited Person'].map((name) =>
        call(records, '/lists/watchlist/entries', { body: { name } }),
      ),
    );
    expect(added.map((r) => r.body.error)).toEqual([undefined, undefined]);
    const { body } = await call(records, '/lists/watchlist/entries');
    expect(body.entries.map((e: any) => e.name).sort()).toEqual([
      'Declined Person',
      'Exited Person',
    ]);
    expect(listChunks('watchlist')).toHaveLength(1);
  });
});

describe('screening everyone again after a list changed', () => {
  it('raises a new entry although three namesakes were ruled out before', async () => {
    const rows = (refs: string[]) =>
      ['Name,Reference', ...refs.map((r) => `Thandi Mokoena,${r}`)].join('\n');
    const people = { listId: 'fic-tfs', subjects: [{ id: 'c1', name: 'Thandi Mokoena' }] };
    await upload('fic-tfs', rows(['A1', 'A2', 'A3']));
    const first = await call(records, '/screening/batch', { body: people });
    expect(first.body.alerts).toBe(3);
    for (const alert of (await call(records, '/lists')).body.alerts) {
      await call(records, `/alerts/${alert.id}`, {
        body: { decision: 'cleared', reason: 'Different date of birth' },
      });
    }

    await upload('fic-tfs', rows(['A1', 'A2', 'A3', 'B9']));
    const second = await call(records, '/screening/batch', { body: people });
    expect(second.body.alerts).toBe(1);
    const open = (await call(records, '/lists')).body.alerts.filter(
      (a: any) => a.status === 'open',
    );
    expect(open.map((a: any) => a.entryKey)).toEqual(['Thandi Mokoena#B9#']);
  });
});

describe('a draft that is edited while something else runs', () => {
  it('keeps an answer saved while screening was still running', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    await patch(report.id, { answers: { q1: 0 }, step: 2 });

    // The adviser goes back to step 1 and changes an answer before the check returns.
    const read = vi.mocked(kv.mget);
    const original = read.getMockImplementation()!;
    let edited = false;
    read.mockImplementation(async (keys) => {
      if (!edited && keys.some((k) => k.startsWith('compliance:list-entries:'))) {
        edited = true;
        await patch(report.id, { answers: { q1: 1 }, step: 0 });
      }
      return original(keys);
    });
    const screened = await screenReport(report.id);
    read.mockImplementation(original);

    expect(edited).toBe(true);
    expect(screened.body.report.screening.lists.length).toBeGreaterThan(0);
    const stored = (await call(app, `/reports/${report.id}`)).body.report;
    expect(stored).toMatchObject({ answers: { q1: 1 }, step: 0 });
    expect(stored.screening).not.toBeNull();
  });
});

describe('answers when a new RMCP version moves them', () => {
  const PEP = 'q2';
  const question = (config: any) =>
    config.frameworks.individual.factors
      .flatMap((f: any) => f.questions)
      .find((q: any) => q.id === PEP);
  /** The answers of the politically exposed question, in the opposite order. */
  async function approveReversed() {
    const edited = structuredClone((await call(app, '/rmcp')).body.live);
    question(edited).answers.reverse();
    await call(app, '/rmcp/draft', { method: 'PUT', body: edited });
    expect((await approveRmcp('Answers in another order')).status).toBe(200);
    return edited;
  }
  const everyAnswer = async () => {
    const { live } = (await call(app, '/rmcp')).body;
    const foreign = question(live).answers.findIndex((a: any) => a.alwaysHigh);
    const lowest = Object.fromEntries(
      live.frameworks.individual.factors.flatMap((f: any) =>
        f.questions.map((q: any) => [q.id, 0]),
      ),
    ) as Record<string, number>;
    return { ...lowest, [PEP]: foreign };
  };

  it('asks a draft again only what changed, and never signs off on the old position', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    const answers = await everyAnswer();
    await patch(report.id, { answers });
    await approveReversed();

    const opened = (await call(app, `/reports/${report.id}`)).body.report;
    const { [PEP]: _asked, ...unchanged } = answers;
    expect(opened.answers).toEqual(unchanged);
    const early = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(early.status).toBe(422);
    expect(early.body.error).toMatch(/risk question/);

    // The answer given under the new version stays, whatever is saved after it.
    await patch(report.id, { answers: { [PEP]: 1 } });
    await patch(report.id, { step: 1 });
    await screenReport(report.id);
    const saved = (await call(app, `/reports/${report.id}`)).body.report;
    expect(saved).toMatchObject({ rmcpVersion: '1.1', answers: { ...unchanged, [PEP]: 1 } });
  });

  it('carries an earlier report over without the answers that read differently now', async () => {
    await approveRmcp();
    const last = await startReport();
    const answers = await everyAnswer();
    await patch(last.id, { answers });
    const key = `compliance:report:${last.id}`;
    kvStore.set(key, { ...(kvStore.get(key) as object), status: 'finalised', band: 'high' });
    await approveReversed();

    const { [PEP]: _asked, ...unchanged } = answers;
    const review = (await startReport({
      reason: 'Scheduled review',
      carryFrom: last.id,
    })) as any;
    expect(review.answers).toEqual(unchanged);
    expect(review.prefilled.sort()).toEqual(Object.keys(unchanged).sort());

    // Another person's report is never the source.
    const other = (await startReport({ subjectId: 'client-2', carryFrom: last.id })) as any;
    expect(other.answers).toEqual({});
  });
});

describe('the overview', () => {
  it('says whose relationship has ended, and counts no review for them', async () => {
    for (const id of ['client-1', 'client-2']) {
      kvStore.set(`compliance:report:${id}`, {
        id,
        subjectId: id,
        subjectKind: 'individual',
        status: 'finalised',
        band: 'low',
        createdAt: '2020-01-01T00:00:00Z',
        finalisedAt: '2020-01-01T00:00:00Z',
        nextReviewOn: '2021-01-01',
      });
    }
    const ended = await call(app, '/subjects/client-1', {
      method: 'PATCH',
      body: { kind: 'individual', ended: { reason: 'Moved abroad' } },
    });
    expect(ended.status).toBe(200);
    const { reports } = (await call(records, '/overview')).body;
    expect(reports).toMatchObject({ total: 2, overdue: 1, ended: ['client-1'] });
  });
});

describe('the registers', () => {
  const rows = async (register: string) =>
    (await call(records, `/registers/${register}`)).body.entries as Array<{
      values: Record<string, string>;
    }>;

  /** A report signed off when the list held nobody of that name. */
  async function signedOff() {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    await screenReport(report.id);
    const key = `compliance:report:${report.id}`;
    kvStore.set(key, {
      ...(kvStore.get(key) as object),
      status: 'finalised',
      band: 'low',
      finalisedAt: '2026-01-10T08:00:00.000Z',
    });
    expect((await rows('due-diligence'))[0]!.values.sanctions).toBe('No match');
  }

  it('shows a confirmed sanctions match, not the clean result of an older report', async () => {
    await signedOff();
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    const review = await startReport({ reason: 'Periodic review' });
    const hit = (await screenReport(review.id)).body.report.screening.hits[0];
    const stopped = await call(app, `/reports/${review.id}/hits/${hit.id}`, {
      body: { decision: 'confirmed', reason: 'Same date of birth' },
    });
    expect(stopped.body.report.status).toBe('stopped');

    const [row] = await rows('due-diligence');
    expect(row!.values.sanctions).toBe(`Match confirmed: ${review.number}`);
  });

  it('shows a sanctions match confirmed when everyone was screened again', async () => {
    await signedOff();
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    await call(records, '/screening/batch', {
      body: { listId: 'fic-tfs', subjects: [{ id: 'client-1', name: 'Thandi Mokoena' }] },
    });
    const { alerts } = (await call(records, '/lists')).body;
    await call(records, `/alerts/${alerts[0].id}`, {
      body: { decision: 'confirmed', reason: 'Same date of birth' },
    });
    expect((await rows('due-diligence'))[0]!.values.sanctions).toBe('Match confirmed on screening');
  });

  it('never gives two complaints the same reference after one is deleted', async () => {
    const add = async () =>
      (
        await call(records, '/registers/complaints', {
          body: {
            values: {
              received: '2026-02-03',
              client: 'Thandi Mokoena',
              about: 'Late reply',
              detail: 'A quote took three weeks',
              status: 'Open',
            },
          },
        })
      ).body.entry as { id: string; values: Record<string, string> };
    const [first, second] = [await add(), await add()];
    expect([first.values.reference, second.values.reference]).toEqual([
      'CP-2026-001',
      'CP-2026-002',
    ]);
    kvStore.delete(`compliance:register:complaints:${first.id}`);
    expect((await add()).values.reference).toBe('CP-2026-003');
  });
});
