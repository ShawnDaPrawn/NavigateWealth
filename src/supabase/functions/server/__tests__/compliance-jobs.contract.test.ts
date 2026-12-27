/**
 * The Compliance nightly job and the notifications the routes send, through
 * the real routers against the in-memory KV. Only the email provider is a
 * stand-in: what would have been sent is read from `sendEmail`'s calls.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { authUsers, capabilities, env, sendEmail, emailState, subjectsState } = vi.hoisted(() => {
  const env = new Map<string, string>();
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => env.get(key) },
  };
  return {
    authUsers: new Map<string, Record<string, unknown>>(),
    capabilities: new Map<string, string[]>(),
    env,
    sendEmail: vi.fn(async (_params: Record<string, unknown>) => true),
    emailState: { configured: true },
    subjectsState: { fail: false },
  };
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
  isEmailConfigured: () => emailState.configured,
  getFooterSettings: async () => ({}),
  createEmailTemplate: (content: string, options: Record<string, unknown>) =>
    `${String(options.title)}|${String(options.greeting)}|${content}|${String(options.buttonUrl)}|${String(options.footerNote ?? '')}`,
}));
vi.mock('../compliance-screening-subjects.ts', async (original) => {
  const real = await original<typeof import('../compliance-screening-subjects.ts')>();
  return {
    ...real,
    loadScreeningSubjects: async () => {
      if (subjectsState.fail) throw new Error('The profile store did not answer');
      return real.loadScreeningSubjects();
    },
  };
});

import { kvStore, multipart } from './helpers/contract-harness.ts';
import app from '../compliance-routes.ts';
import records from '../compliance-records-routes.ts';
import jobs from '../compliance-jobs-routes.ts';
import { rescreenSlice } from '../compliance-rescreen-service.ts';

const ALL = ['view', 'create', 'edit', 'approve', 'export'];
const staff = (id: string, firstName: string, lastName: string, extra = {}) =>
  kvStore.set(`personnel:profile:${id}`, {
    id,
    email: `${id}@example.co.za`,
    firstName,
    lastName,
    role: 'admin',
    status: 'active',
    ...extra,
  });
const asUser = (id: string, role = 'admin', caps = ALL) => {
  authUsers.set(`token-${id}`, {
    id,
    email: `${id}@example.co.za`,
    app_metadata: { role },
    user_metadata: { full_name: id === 'ki' ? 'Key Individual' : 'Adviser One' },
  });
  capabilities.set(id, caps);
  return `Bearer token-${id}`;
};

type Target = { request: (path: string, init: RequestInit) => Response | Promise<Response> };
const call = async (
  target: Target,
  path: string,
  init: {
    method?: string;
    body?: unknown;
    form?: { body: string; contentType: string };
    auth?: string | null;
    cron?: string;
  } = {},
) => {
  const headers = new Headers();
  if (init.cron) headers.set('x-nw-cron-auth', init.cron);
  else if (init.auth !== null) headers.set('Authorization', init.auth ?? asUser('ki'));
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (init.form) headers.set('Content-Type', init.form.contentType);
  const res = await target.request(path, {
    method: init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET'),
    headers,
    body: init.form?.body ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  });
  return { status: res.status, body: (await res.json()) as any };
};
const nightly = (init: Parameters<typeof call>[2] = { cron: 'cron-secret' }) =>
  call(jobs, '/nightly', { method: 'POST', ...init });

const upload = (listId: string, csv: string, versionDate = '2026-11-26') =>
  call(records, `/lists/${listId}/upload`, {
    form: multipart([
      { name: 'file', value: csv, filename: 'list.csv', type: 'text/csv' },
      { name: 'versionDate', value: versionDate },
    ]),
  });

async function approveRmcp() {
  await call(app, '/rmcp');
  return call(app, '/rmcp/approve', { body: { summary: 'First version' } });
}

async function lowestAnswers() {
  const { body } = await call(app, '/rmcp');
  const fw = body.live.frameworks.individual;
  return Object.fromEntries(
    fw.factors.flatMap((f: any) => f.questions.map((q: any) => [q.id, 0])),
  ) as Record<string, number>;
}

/** A report taken as far as screening, by the adviser `adv`. */
async function screenedReport(subjectName = 'Thandi Mokoena') {
  const auth = asUser('adv', 'admin', ['view', 'create', 'edit']);
  const { body } = await call(app, '/reports', {
    auth,
    body: { subjectId: 'client-1', subjectKind: 'individual', subjectName, reason: 'New client' },
  });
  const id = body.report.id as string;
  await call(app, `/reports/${id}`, {
    auth,
    method: 'PATCH',
    body: { answers: await lowestAnswers() },
  });
  await call(app, `/reports/${id}`, {
    auth,
    method: 'PATCH',
    body: {
      identity: {
        method: 'manual',
        idType: 'sa-id',
        idNumber: '8001015009087',
        documentSeen: 'Smart ID card, original',
        photoCompared: true,
        namesMatch: true,
      },
      relationship: {
        purpose: 'Retirement planning',
        expectedPayments: 'Monthly debit order from own account',
        expectedValue: 'Under R250 000',
        sourceOfFunds: 'Salary or wages',
        sourceOfWealth: 'Savings from employment',
      },
    },
  });
  const screened = await call(app, `/reports/${id}/screening`, {
    auth,
    body: { name: subjectName, dob: '1980-01-01', idNumber: '8001015009087' },
  });
  return {
    id,
    number: body.report.number as string,
    auth,
    hits: screened.body.report.screening.hits,
  };
}

const emails = (kind?: string) =>
  sendEmail.mock.calls
    .map(([params]) => params as Record<string, string>)
    .filter((p) => !kind || p.kind === kind);
const everything = (p: Record<string, string>) => [p.subject, p.html, p.text].join('\n');
const storedTasks = () =>
  [...kvStore.entries()].filter(([k]) => k.startsWith('task:')).map(([, v]) => v as any);
const rows = (prefix: string) =>
  [...kvStore.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v as any);

beforeEach(() => {
  kvStore.clear();
  authUsers.clear();
  capabilities.clear();
  env.clear();
  sendEmail.mockClear();
  sendEmail.mockResolvedValue(true);
  emailState.configured = true;
  subjectsState.fail = false;
  // The approver every test starts with.
  staff('ki', 'Key', 'Individual');
  asUser('ki');
});

describe('who may run the nightly job', () => {
  it('lets the schedule and an approver in, and nobody else', async () => {
    expect((await nightly({ auth: null })).status).toBe(401);
    expect((await nightly({ cron: 'wrong' })).status).toBe(401);
    expect((await nightly({ auth: asUser('c1', 'client') })).status).toBe(403);
    expect(
      (await nightly({ auth: asUser('adv', 'admin', ['view', 'create', 'edit']) })).status,
    ).toBe(403);
    expect((await call(jobs, '/rescreen', { method: 'POST', auth: null })).status).toBe(401);

    const scheduled = await nightly();
    expect(scheduled.status).toBe(200);
    expect(scheduled.body.heartbeat.trigger).toBe('Scheduled');

    const byHand = await nightly({ auth: asUser('ki') });
    expect(byHand.status).toBe(200);
    expect(byHand.body.heartbeat.trigger).toBe('Key Individual');
    expect((await call(jobs, '/rescreen', { method: 'POST', cron: 'cron-secret' })).status).toBe(
      200,
    );
  });
});

describe('the nightly job', () => {
  it('says the RMCP is not approved rather than failing', async () => {
    const { body } = await nightly();
    expect(body.heartbeat.errors).toEqual([]);
    expect(body.heartbeat.summary.reviewDrafts).toMatchObject({ created: 0 });
    expect(body.heartbeat.summary.reviewDrafts.note).toContain('not been approved');
  });

  it('starts a draft for a rating that is due, once', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await screenedReport();
    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'skip', reason: 'n/a' },
    });
    const done = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(done.body).toMatchObject({ report: { status: 'finalised' } });
    const key = `compliance:report:${report.id}`;
    kvStore.set(key, { ...(kvStore.get(key) as object), nextReviewOn: '2026-01-01' });

    const first = await nightly();
    expect(first.body.heartbeat.summary.reviewDrafts.created).toBe(1);
    expect(first.body.heartbeat.summary.reviewDrafts.numbers[0]).toMatch(/^RR-\d{4}-0002$/);
    const drafts = (await call(app, '/reports')).body.reports.filter(
      (r: any) => r.status === 'draft',
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ createdBy: 'compliance-automation', subjectId: 'client-1' });

    const second = await nightly();
    expect(second.body.heartbeat.summary.reviewDrafts.created).toBe(0);
    expect((await call(app, '/reports')).body.reports).toHaveLength(2);
  });

  it('screens clients and staff against a changed list, once per version', async () => {
    staff('staff-2', 'Sipho', 'Dlamini', { idNumber: '7501015009081', dateOfBirth: '1975-01-01' });
    kvStore.set('user_profile:c-1:personal_info', {
      personalInformation: { firstName: 'Thandi', lastName: 'Mokoena', dateOfBirth: '1980-01-01' },
    });
    kvStore.set('user_profile:c-1:client_keys', { firstName: 'Not', lastName: 'A Profile' });
    kvStore.set('user_profile:c-2:personal_info', { firstName: 'Pieter', lastName: 'Botha' });
    // Left out: deleted, closed, a declined application, and a staff member's own profile.
    kvStore.set('user_profile:c-3:personal_info', { firstName: 'Thandi', lastName: 'Mokoena' });
    kvStore.set('security:c-3', { deleted: true });
    kvStore.set('user_profile:c-4:personal_info', {
      firstName: 'Thandi',
      lastName: 'Mokoena',
      accountStatus: 'closed',
    });
    kvStore.set('user_profile:c-5:personal_info', {
      firstName: 'Thandi',
      lastName: 'Mokoena',
      applicationStatus: 'declined',
    });
    kvStore.set('user_profile:staff-2:personal_info', { firstName: 'Sipho', lastName: 'Dlamini' });
    await upload('fic-tfs', 'Name\nThandi Mokoena\nSipho Dlamini\n');

    const first = await nightly();
    expect(first.body.heartbeat.errors).toEqual([]);
    // ki, staff-2, c-1 and c-2.
    expect(first.body.heartbeat.summary.rescreen).toMatchObject({
      screened: 4,
      alerts: 2,
      completed: ['FIC targeted financial sanctions list'],
      remaining: [],
    });
    const alerts = (await call(records, '/lists')).body.alerts;
    expect(alerts.map((a: any) => a.subjectId).sort()).toEqual(['c-1', 'staff-2']);

    const history = await call(records, '/screening-runs');
    expect(history.body.runs).toHaveLength(1);
    expect(history.body.runs[0]).toMatchObject({
      listId: 'fic-tfs',
      versionDate: '2026-11-26',
      status: 'completed',
      screened: 4,
      total: 4,
      alerts: 2,
      trigger: 'scheduled',
      startedBy: 'Scheduled',
    });
    expect(history.body.runs[0].cursor).toBeUndefined();
    expect(history.body.nightly.summary.rescreen.screened).toBe(4);

    const second = await nightly();
    expect(second.body.heartbeat.summary.rescreen).toMatchObject({ screened: 0, alerts: 0 });
    expect(rows('compliance:screening-run:')).toHaveLength(1);
    expect((await call(records, '/lists')).body.alerts).toHaveLength(2);

    // A new version of the list is a new pass; a match already raised is not raised again.
    await upload('fic-tfs', 'Name\nThandi Mokoena\nSipho Dlamini\nPieter Botha\n', '2026-11-28');
    const third = await nightly();
    expect(third.body.heartbeat.summary.rescreen).toMatchObject({ screened: 4, alerts: 1 });
    expect(rows('compliance:screening-run:')).toHaveLength(2);
  });

  it('does a bounded slice per call and carries on from where it stopped', async () => {
    const people = [
      'Alpha Ndlovu',
      'Bongani Zulu',
      'Carel Venter',
      'Dineo Molefe',
      'Ebrahim Patel',
    ];
    people.forEach((name, i) => {
      const [firstName, lastName] = name.split(' ');
      kvStore.set(`user_profile:c-${i + 1}:personal_info`, { firstName, lastName });
    });
    await upload('fic-tfs', 'Name\nEbrahim Patel\nSomebody Else\n');

    // Two list entries, so a budget of four pairs is two people a call.
    const first = await rescreenSlice(4);
    expect(first).toMatchObject({ screened: 2, completed: [] });
    expect(first.remaining).toEqual([
      { listName: 'FIC targeted financial sanctions list', screened: 2, total: 6 },
    ]);
    expect(rows('compliance:screening-run:')[0]).toMatchObject({
      status: 'running',
      cursor: 'c-2',
    });
    expect((await rescreenSlice(4)).screened).toBe(2);
    const last = await rescreenSlice(4);
    expect(last).toMatchObject({ screened: 2, alerts: 1 });
    expect(last.completed).toEqual(['FIC targeted financial sanctions list']);
    expect(rows('compliance:screening-run:')).toHaveLength(1);
    expect(rows('compliance:screening-run:')[0]).toMatchObject({
      status: 'completed',
      screened: 6,
      alerts: 1,
    });
    expect(await rescreenSlice(4)).toMatchObject({ screened: 0, completed: [], remaining: [] });
  });

  it('carries a part-way pass on through POST /rescreen and adds it to the heartbeat', async () => {
    kvStore.set('user_profile:c-1:personal_info', { firstName: 'Thandi', lastName: 'Mokoena' });
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    await nightly();
    await upload('fic-tfs', 'Name\nThandi Mokoena\n', '2026-11-28');
    const carried = await call(jobs, '/rescreen', { method: 'POST', cron: 'cron-secret' });
    expect(carried.body.rescreen).toMatchObject({ screened: 2, alerts: 1 });
    const { body } = await call(records, '/screening-runs');
    expect(body.nightly.summary.rescreen).toMatchObject({ screened: 4, alerts: 1 });
  });

  it('leaves re-screening alone when the RMCP switches it off', async () => {
    await call(app, '/rmcp');
    const draft = kvStore.get('compliance:rmcp:draft') as any;
    kvStore.set('compliance:rmcp:draft', {
      ...draft,
      automation: { ...draft.automation, rescreenOnListChange: false },
    });
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const { body } = await nightly();
    expect(body.heartbeat.summary.rescreen.screened).toBe(0);
    expect(body.heartbeat.summary.rescreen.note).toContain('switched off');
    expect(rows('compliance:screening-run:')).toHaveLength(0);
  });

  it('reports a required list that is empty or out of date', async () => {
    const empty = await nightly();
    expect(empty.body.heartbeat.summary.staleLists).toEqual([
      { name: 'FIC targeted financial sanctions list', state: 'empty', days: 0 },
    ]);
    expect(everything(emails('compliance_digest')[0]!)).toContain('has never been uploaded');

    await upload('fic-tfs', 'Name\nSomebody Else\n', '2020-01-01');
    const stale = await nightly({ auth: asUser('ki') });
    expect(stale.body.heartbeat.summary.staleLists[0]).toMatchObject({ state: 'stale' });
    expect(stale.body.heartbeat.summary.staleLists[0].days).toBeGreaterThan(365);

    await upload('fic-tfs', 'Name\nSomebody Else\n', new Date().toISOString().slice(0, 10));
    expect((await nightly()).body.heartbeat.summary.staleLists).toEqual([]);
  });

  it('sends one digest a day, with counts and never a name', async () => {
    await upload('fic-tfs', 'Name\nSomebody Else\n', new Date().toISOString().slice(0, 10));
    await call(records, '/concerns', {
      body: {
        subject: 'Zanele Khumalo',
        type: 'Suspicious transaction',
        what: 'Asked to split a payment into small amounts',
        found: '2026-11-27',
      },
    });
    await call(records, '/obligations', {
      method: 'PUT',
      body: {
        regulator: 'FIC',
        name: 'Risk and compliance return',
        frequency: 'Yearly',
        owner: 'KI',
        nextDue: '2020-01-01',
        lastDone: '',
        evidence: '',
      },
    });
    sendEmail.mockClear();

    const first = await nightly();
    // The approver, and the super admin who has no staff profile.
    expect(first.body.heartbeat.summary.digest).toMatchObject({ sent: true, recipients: 2 });
    expect(emails('compliance_digest')).toHaveLength(2);
    const [digest] = emails('compliance_digest');
    expect(digest!.to).toBe('ki@example.co.za');
    const text = everything(digest!);
    expect(text).toContain('1 concern is being assessed');
    expect(text).toContain('1 obligation is overdue');
    expect(text).not.toContain('Zanele');
    expect(text).not.toContain('split a payment');

    const second = await nightly();
    expect(second.body.heartbeat.summary.digest.sent).toBe(false);
    expect(second.body.heartbeat.summary.digest.note).toContain('already been sent');
    expect(emails('compliance_digest')).toHaveLength(2);
  });

  it('sends no digest when nothing needs attention', async () => {
    await upload('fic-tfs', 'Name\nSomebody Else\n', new Date().toISOString().slice(0, 10));
    await nightly();
    sendEmail.mockClear();
    kvStore.delete(
      [...kvStore.keys()].find((k) => k.startsWith('compliance:notified:digest:')) ?? '',
    );
    const { body } = await nightly();
    expect(body.heartbeat.summary.digest.sent).toBe(false);
    expect(body.heartbeat.summary.digest.note).toContain('Nothing needs attention');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('keeps going when one step fails, and says which', async () => {
    await upload('fic-tfs', 'Name\nSomebody Else\n', '2020-01-01');
    subjectsState.fail = true;
    const { status, body } = await nightly();
    expect(status).toBe(200);
    expect(body.heartbeat.errors).toHaveLength(1);
    expect(body.heartbeat.errors[0]).toContain('Screening everyone again');
    expect(body.heartbeat.summary.staleLists).toHaveLength(1);
    expect(everything(emails('compliance_digest').at(-1)!)).toContain('did not finish tonight');
    const saved = (await call(records, '/screening-runs')).body.nightly;
    expect(saved.errors).toHaveLength(1);
  });
});

describe('screening history', () => {
  it('has no heartbeat until the job has run', async () => {
    const { status, body } = await call(records, '/screening-runs');
    expect(status).toBe(200);
    expect(body).toEqual({ runs: [], nightly: null });
    expect(
      (await call(records, '/screening-runs', { auth: asUser('a2', 'admin', []) })).status,
    ).toBe(403);
  });

  it('records a run a staff member starts from the browser', async () => {
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    const started = await call(records, '/screening/runs', {
      body: { listId: 'fic-tfs', total: 2 },
    });
    expect(started.status).toBe(201);
    const runId = started.body.run.id as string;
    await call(records, '/screening/batch', {
      body: {
        listId: 'fic-tfs',
        runId,
        subjects: [
          { id: 'c-1', name: 'Thandi Mokoena' },
          { id: 'c-2', name: 'Pieter Botha' },
        ],
      },
    });
    const finished = await call(records, `/screening/runs/${runId}/finish`, {
      body: { cancelled: false },
    });
    expect(finished.body.run).toMatchObject({
      status: 'completed',
      screened: 2,
      alerts: 1,
      trigger: 'manual',
      startedBy: 'Key Individual',
    });
    expect(
      (await call(records, `/screening/runs/${runId}/finish`, { body: { cancelled: false } }))
        .status,
    ).toBe(409);
    // The scheduled job has nothing left to do for this version.
    expect((await nightly()).body.heartbeat.summary.rescreen.screened).toBe(0);
  });

  it('does not count a browser run that covered fewer people than the server can see', async () => {
    for (const [i, name] of ['Thandi', 'Pieter', 'Lerato'].entries()) {
      kvStore.set(`user_profile:p-${i + 1}:personal_info`, { firstName: name, lastName: 'Nkosi' });
    }
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const started = await call(records, '/screening/runs', {
      body: { listId: 'fic-tfs', total: 2 },
    });
    const runId = started.body.run.id as string;
    await call(records, '/screening/batch', {
      body: {
        listId: 'fic-tfs',
        runId,
        subjects: [
          { id: 'p-1', name: 'Thandi Nkosi' },
          { id: 'p-2', name: 'Pieter Nkosi' },
        ],
      },
    });
    const finished = await call(records, `/screening/runs/${runId}/finish`, {
      body: { cancelled: false },
    });
    // The browser screened everyone it knew of, but not everyone there is.
    expect(finished.body.run.status).toBe('stopped');
    // So the scheduled job still screens the list.
    expect((await nightly()).body.heartbeat.summary.rescreen.screened).toBeGreaterThanOrEqual(3);
  });

  it('does not count a stopped or short run as everyone screened', async () => {
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    const stopped = await call(records, '/screening/runs', {
      body: { listId: 'fic-tfs', total: 5 },
    });
    const short = await call(records, `/screening/runs/${stopped.body.run.id}/finish`, {
      body: { cancelled: false },
    });
    expect(short.body.run.status).toBe('stopped');
    const cancelled = await call(records, '/screening/runs', {
      body: { listId: 'fic-tfs', total: 0 },
    });
    expect(
      (
        await call(records, `/screening/runs/${cancelled.body.run.id}/finish`, {
          body: { cancelled: true },
        })
      ).body.run.status,
    ).toBe('stopped');
    expect(
      (await call(records, '/screening/runs/nope/finish', { body: { cancelled: true } })).status,
    ).toBe(404);
    expect((await nightly()).body.heartbeat.summary.rescreen.screened).toBe(1);
  });
});

describe('notifications from the routes', () => {
  it('tells approvers a report is waiting, then the preparer what was decided', async () => {
    staff('adv', 'Adviser', 'One');
    await approveRmcp();
    await upload('pep-domestic', 'Name\nThandi Mokoena\n');
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await screenedReport();
    await call(app, `/reports/${report.id}/hits/${report.hits[0].id}`, {
      auth: report.auth,
      body: { decision: 'confirmed', reason: 'Client confirmed' },
    });
    await call(app, `/reports/${report.id}/adverse-media`, {
      auth: report.auth,
      body: { action: 'skip', reason: 'n/a' },
    });
    sendEmail.mockClear();
    const sent = await call(app, `/reports/${report.id}/finalise`, {
      auth: report.auth,
      method: 'POST',
    });
    expect(sent.body).toMatchObject({ report: { status: 'awaiting_approval' } });

    const [waiting] = emails('compliance_report_awaiting');
    expect(waiting!.to).toBe('ki@example.co.za');
    const text = everything(waiting!);
    expect(text).toContain(report.number);
    expect(text).toContain('Thandi Mokoena');
    expect(text).toContain('Adviser One');
    expect(text).toContain(`module=compliance&tab=rmcp&report=${report.id}`);
    expect(text).not.toContain('8001015009087');
    const [task] = storedTasks();
    expect(task).toMatchObject({
      assignee_id: 'ki',
      status: 'new',
      tags: expect.arrayContaining(['compliance']),
    });
    expect(task.description).not.toContain('8001015009087');

    await call(app, `/reports/${report.id}/send-back`, {
      body: { note: 'Proof of address is missing' },
    });
    const [back] = emails('compliance_report_sent_back');
    expect(back!.to).toBe('adv@example.co.za');
    expect(everything(back!)).toContain('Proof of address is missing');
    expect(storedTasks()[0].status).toBe('completed');

    await call(app, `/reports/${report.id}/finalise`, { auth: report.auth, method: 'POST' });
    expect(storedTasks().filter((t) => t.status === 'new')).toHaveLength(1);
    const ok = await call(app, `/reports/${report.id}/approve`, {
      body: { note: 'Satisfied', band: 'medium' },
    });
    expect(ok.body).toMatchObject({ report: { status: 'finalised' } });
    const [approved] = emails('compliance_report_approved');
    expect(approved!.to).toBe('adv@example.co.za');
    expect(everything(approved!)).toContain('Key Individual approved');
    expect(storedTasks().filter((t) => t.status === 'new')).toHaveLength(0);
  });

  it('says a concern is waiting without saying who or what', async () => {
    const raised = await call(records, '/concerns', {
      auth: asUser('adv', 'admin', ['view']),
      body: {
        subject: 'Zanele Khumalo',
        type: 'Cash over R49 999.99',
        what: 'Paid R80 000 in cash at the front desk',
        found: '2026-11-27',
      },
    });
    expect(raised.status).toBe(201);
    const [email] = emails('compliance_concern');
    const text = everything(email!);
    expect(text).toContain('Cash over R49 999.99');
    expect(text).toContain('2026-11-27');
    expect(text).toContain('2026-12-02');
    expect(text).toContain('tab=registers&register=fic-reports');
    const [task] = storedTasks();
    for (const secret of ['Zanele', 'Khumalo', 'R80 000', 'front desk']) {
      expect(text).not.toContain(secret);
      expect(`${task.title}\n${task.description}`).not.toContain(secret);
    }
    expect(task).toMatchObject({ assignee_id: 'ki', priority: 'critical', due_date: '2026-12-02' });
  });

  it('reports a confirmed sanctions match without naming the person', async () => {
    kvStore.set('user_profile:client-1:personal_info', {});
    await approveRmcp();
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    const report = await screenedReport();
    sendEmail.mockClear();
    const stopped = await call(app, `/reports/${report.id}/hits/${report.hits[0].id}`, {
      auth: report.auth,
      body: { decision: 'confirmed', reason: 'Same ID number' },
    });
    expect(stopped.body.report.status).toBe('stopped');
    const [email] = emails('compliance_sanctions_match');
    const text = everything(email!);
    expect(text).toContain(report.number);
    expect(text).toContain('5 business days');
    expect(text).toContain('s28A');
    expect(text).toContain('Do not tell the person');
    expect(text).toContain(`report=${report.id}`);
    expect(text).not.toContain('Thandi');
    expect(text).not.toContain('Mokoena');
    const task = storedTasks().find((t) => t.title.includes('Sanctions'));
    expect(`${task.title}\n${task.description}`).not.toContain('Mokoena');
  });

  it('does the same for a match confirmed from a re-screening alert', async () => {
    kvStore.set('user_profile:c-1:personal_info', { firstName: 'Thandi', lastName: 'Mokoena' });
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    await nightly();
    const [alert] = (await call(records, '/lists')).body.alerts;
    sendEmail.mockClear();
    await call(records, `/alerts/${alert.id}`, {
      body: { decision: 'confirmed', reason: 'Same date of birth' },
    });
    const [email] = emails('compliance_sanctions_match');
    const text = everything(email!);
    expect(text).toContain('FIC targeted financial sanctions list');
    expect(text).toContain('rview=lists');
    expect(text).not.toContain('Mokoena');

    sendEmail.mockClear();
    const [second] = (await call(records, '/lists')).body.alerts;
    await call(records, `/alerts/${second.id}`, { body: { decision: 'cleared', reason: 'No' } });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('still answers when the email provider fails', async () => {
    sendEmail.mockRejectedValue(new Error('provider down'));
    const raised = await call(records, '/concerns', {
      body: { subject: 'A Client', type: 'Terrorist property', what: 'x', found: '2026-11-27' },
    });
    expect(raised.status).toBe(201);
    expect(storedTasks()).toHaveLength(1);
  });
});
