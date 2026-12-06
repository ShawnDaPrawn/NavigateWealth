/** The Compliance module, through its real routes against the in-memory KV. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { authUsers, capabilities } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => (key === 'SUPER_ADMIN_EMAILS' ? '' : `test-${key}`) },
  };
  return {
    authUsers: new Map<string, Record<string, unknown>>(),
    capabilities: new Map<string, string[]>(),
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
    from: () => ({
      select: () => ({ data: [], error: null }),
      insert: async () => ({ error: null }),
    }),
  }),
}));
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: {
    isSuperAdmin: () => false,
    hasCapability: async (userId: string, module: string, capability: string) =>
      module === 'compliance' && (capabilities.get(userId) ?? []).includes(capability),
    getPermissions: async (userId: string) =>
      capabilities.has(userId)
        ? { modules: { compliance: { access: true, capabilities: capabilities.get(userId) } } }
        : null,
  },
}));
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../compliance-adverse-media.ts', () => ({
  runAdverseMedia: vi.fn(async (_subject: unknown, by: string) => ({
    status: 'done',
    skipReason: '',
    ranAt: '2026-11-29T10:00:00.000Z',
    ranBy: by,
    error: '',
    findings: [
      {
        id: 'f1',
        title: 'Tender inquiry',
        source: 'Paper',
        date: '2023',
        url: '',
        summary: 'Possibly this person.',
        aiView: 'possibly',
        decision: '',
        decidedBy: '',
      },
    ],
  })),
}));

import { kvStore, multipart } from './helpers/contract-harness.ts';
import app from '../compliance-routes.ts';
import records from '../compliance-records-routes.ts';

const ALL = ['view', 'create', 'edit', 'approve', 'export'];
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
    auth?: string;
  } = {},
) => {
  const headers = new Headers();
  headers.set('Authorization', init.auth ?? asUser('ki'));
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (init.form) headers.set('Content-Type', init.form.contentType);
  const res = await target.request(path, {
    method: init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET'),
    headers,
    body: init.form?.body ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  });
  return { status: res.status, body: (await res.json()) as any };
};

const upload = (listId: string, csv: string, name = 'list.csv') =>
  call(records, `/lists/${listId}/upload`, {
    form: multipart([
      { name: 'file', value: csv, filename: name, type: 'text/csv' },
      { name: 'versionDate', value: '2026-11-26' },
    ]),
  });

async function approveRmcp() {
  await call(app, '/rmcp');
  return call(app, '/rmcp/approve', { body: { summary: 'First version' } });
}

async function startReport(subjectId = 'client-1', subjectName = 'Thandi Mokoena') {
  const { body } = await call(app, '/reports', {
    body: { subjectId, subjectKind: 'individual', subjectName, reason: 'New client' },
  });
  return body.report as { id: string; number: string };
}

async function lowestAnswers() {
  const { body } = await call(app, '/rmcp');
  const fw = body.live.frameworks.individual;
  return Object.fromEntries(
    fw.factors.flatMap((f: any) => f.questions.map((q: any) => [q.id, 0])),
  ) as Record<string, number>;
}

async function completeDraft(id: string, answers: Record<string, number>, name = 'Thandi Mokoena') {
  await call(app, `/reports/${id}`, { method: 'PATCH', body: { answers } });
  await call(app, `/reports/${id}`, {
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
        purpose: 'Retirement savings',
        sourceOfFunds: 'Salary or wages',
        sourceOfWealth: 'Earnings from employment',
      },
    },
  });
  return call(app, `/reports/${id}/screening`, { body: { name, dob: '1980-01-01' } });
}

beforeEach(() => {
  kvStore.clear();
  authUsers.clear();
  capabilities.clear();
});

describe('access', () => {
  it('refuses a client, and an admin without the Compliance module', async () => {
    expect((await call(app, '/rmcp', { auth: asUser('c1', 'client') })).status).toBe(403);
    expect((await call(app, '/rmcp', { auth: asUser('a2', 'admin', []) })).status).toBe(403);
    expect((await call(records, '/lists', { auth: asUser('a2', 'admin', []) })).status).toBe(403);
  });

  it('refuses a request with no session', async () => {
    const res = await app.request('/rmcp', {});
    expect(res.status).toBe(401);
  });
});

describe('the RMCP', () => {
  it('starts as a draft with nothing live', async () => {
    const { body } = await call(app, '/rmcp');
    expect(body.live).toBeNull();
    expect(body.draft.version).toBe('1.0');
    expect(body.versions).toEqual([]);
  });

  it('will not start a report until a version is approved', async () => {
    const res = await call(app, '/reports', {
      body: { subjectId: 'c', subjectKind: 'individual', subjectName: 'A B', reason: '' },
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RMCP_NOT_APPROVED');
  });

  it('needs the approve capability to go live', async () => {
    await call(app, '/rmcp');
    const adviser = asUser('adv', 'admin', ['view', 'create', 'edit']);
    const refused = await call(app, '/rmcp/approve', { body: { summary: 'x' }, auth: adviser });
    expect(refused.status).toBe(403);
    const approved = await approveRmcp();
    expect(approved.body.live.status).toBe('live');
    expect(approved.body.live.approvedBy).toBe('Key Individual');
  });

  it('keeps edits in a draft with the next version number, then archives what it replaces', async () => {
    await approveRmcp();
    const { body } = await call(app, '/rmcp');
    const edited = structuredClone(body.live);
    edited.frameworks.individual.mediumFrom = 20;
    const saved = await call(app, '/rmcp/draft', { method: 'PUT', body: edited });
    expect(saved.body.draft.version).toBe('1.1');
    expect((await call(app, '/rmcp')).body.live.frameworks.individual.mediumFrom).toBe(15);

    await call(app, '/rmcp/approve', { body: { summary: 'Medium starts at 20' } });
    const after = (await call(app, '/rmcp')).body;
    expect(after.live.version).toBe('1.1');
    expect(after.draft).toBeNull();
    expect(after.versions.map((v: any) => [v.version, v.status])).toEqual([
      ['1.1', 'live'],
      ['1.0', 'replaced'],
    ]);
    expect(
      (await call(app, '/rmcp/versions/1.0')).body.config.frameworks.individual.mediumFrom,
    ).toBe(15);
  });

  it('refuses to approve weights that do not add up', async () => {
    await approveRmcp();
    const broken = structuredClone((await call(app, '/rmcp')).body.live);
    broken.frameworks.individual.factors[0].weight = 1;
    await call(app, '/rmcp/draft', { method: 'PUT', body: broken });
    const res = await call(app, '/rmcp/approve', { body: { summary: 'x' } });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/weights add up/);
  });

  it('discards a draft back to the live version', async () => {
    await approveRmcp();
    const live = (await call(app, '/rmcp')).body.live;
    await call(app, '/rmcp/draft', { method: 'PUT', body: live });
    expect((await call(app, '/rmcp/draft', { method: 'DELETE' })).status).toBe(200);
    expect((await call(app, '/rmcp')).body.draft).toBeNull();
  });
});

describe('a risk report', () => {
  it('runs from start to finalised and writes the rating to the client profile', async () => {
    kvStore.set('user_profile:client-1:personal_info', { firstName: 'Thandi' });
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    expect(report.number).toMatch(/^RR-\d{4}-0001$/);

    const early = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(early.status).toBe(422);

    const screened = await completeDraft(report.id, await lowestAnswers());
    expect(screened.body.report.screening.hits).toEqual([]);
    expect(screened.body.emptyLists).toContain('Domestic politically exposed persons');
    expect(screened.body.report.identity.idNumberValid).toBe(true);

    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'skip', reason: 'Not required for this rating' },
    });
    const done = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(done.body.report).toMatchObject({ status: 'finalised', score: 0, band: 'low' });
    expect(done.body.report.nextReviewOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const profile = kvStore.get('user_profile:client-1:personal_info') as any;
    expect(profile.firstName).toBe('Thandi');
    expect(profile.complianceReview).toMatchObject({
      riskRating: 'low',
      sanctionsResult: 'clear',
      sanctionsReference: report.number,
    });

    const locked = await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { note: 'x' },
    });
    expect(locked.status).toBe(409);
  });

  it('will not finalise, or record a sanctions clearance, when no sanctions list has entries', async () => {
    kvStore.set('user_profile:client-1:personal_info', {});
    await approveRmcp();
    const report = await startReport();
    await completeDraft(report.id, await lowestAnswers());
    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'skip', reason: 'n/a' },
    });
    const refused = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(refused.status).toBe(422);
    expect(refused.body.error).toMatch(/No sanctions list with entries was checked/);
    const profile = kvStore.get('user_profile:client-1:personal_info') as any;
    expect(profile.complianceReview).toBeUndefined();
  });

  it('sends a person the adviser answered as politically exposed for approval, and registers them', async () => {
    kvStore.set('user_profile:client-1:personal_info', {});
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    const { body } = await call(app, '/rmcp');
    const q2 = body.live.frameworks.individual.factors[0].questions[1];
    const domestic = q2.answers.findIndex(
      (a: any) => a.label === 'Domestic politically exposed person',
    );
    await completeDraft(report.id, { ...(await lowestAnswers()), [q2.id]: domestic });
    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'skip', reason: 'n/a' },
    });
    const sent = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(JSON.stringify(sent.body).slice(0, 300)).toMatch(/awaiting_approval/);
    expect(sent.body.report).toMatchObject({
      status: 'awaiting_approval',
      band: 'medium',
      pepCategory: 'Domestic politically exposed person',
    });
    const second = await call(app, '/reports', {
      body: {
        subjectId: 'client-1',
        subjectKind: 'individual',
        subjectName: 'Thandi Mokoena',
        reason: 'New client',
      },
    });
    expect(second.status).toBe(409);
    const low = await call(app, `/reports/${report.id}/approve`, {
      body: { note: 'Looks fine', band: 'low' },
    });
    expect(low.status).toBe(422);
    expect(low.body.error).toMatch(/at least Medium/);
    await call(app, `/reports/${report.id}/approve`, { body: { note: 'Source of wealth seen' } });
    const pep = await call(records, '/registers/pep');
    expect(pep.body.entries).toHaveLength(1);
  });

  it('will not let an approver lower a rating the RMCP locks at High', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    const { body } = await call(app, '/rmcp');
    const q2 = body.live.frameworks.individual.factors[0].questions[1];
    const foreign = q2.answers.findIndex(
      (a: any) => a.label === 'Foreign politically exposed person',
    );
    await completeDraft(report.id, { ...(await lowestAnswers()), [q2.id]: foreign });
    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'manual', reason: 'Searched news sites, nothing found' },
    });
    const sent = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(sent.body.report.status).toBe('awaiting_approval');
    const lowered = await call(app, `/reports/${report.id}/approve`, {
      body: { note: 'Seems fine', band: 'medium' },
    });
    expect(lowered.status).toBe(422);
    expect(lowered.body.error).toMatch(/cannot be lowered/);
    const kept = await call(app, `/reports/${report.id}/approve`, {
      body: { note: 'Evidence on file' },
    });
    expect(kept.body.report.band).toBe('high');
  });

  it('returns the open draft instead of starting a second one for the same person', async () => {
    await approveRmcp();
    const first = await startReport();
    const second = await startReport();
    expect(second.id).toBe(first.id);
  });

  it('holds a possible match until someone decides, with a reason', async () => {
    await approveRmcp();
    await upload('pep-domestic', 'Name,Position\nThandiwe P Mokoena,Councillor\n');
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    const screened = await completeDraft(report.id, await lowestAnswers());
    const [hit] = screened.body.report.screening.hits;
    expect(hit).toMatchObject({ listType: 'pep', decision: 'open', details: 'Councillor' });

    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'skip', reason: 'n/a' },
    });
    const blocked = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(blocked.body.error).toMatch(/waiting for a decision/);

    const noReason = await call(app, `/reports/${report.id}/hits/${hit.id}`, {
      body: { decision: 'cleared', reason: '' },
    });
    expect(noReason.status).toBe(400);
    await call(app, `/reports/${report.id}/hits/${hit.id}`, {
      body: { decision: 'cleared', reason: 'Date of birth differs' },
    });
    const done = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(done.body.report.status).toBe('finalised');
  });

  it('sends a confirmed politically exposed person to the key individual', async () => {
    kvStore.set('user_profile:client-1:personal_info', {});
    await approveRmcp();
    await upload('pep-domestic', 'Name\nThandi Mokoena\n');
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    const screened = await completeDraft(report.id, await lowestAnswers());
    const [hit] = screened.body.report.screening.hits;
    await call(app, `/reports/${report.id}/hits/${hit.id}`, {
      body: { decision: 'confirmed', reason: 'Client confirmed' },
    });
    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'skip', reason: 'n/a' },
    });
    const sent = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(sent.body.report.status).toBe('awaiting_approval');
    expect(
      (kvStore.get('user_profile:client-1:personal_info') as any).complianceReview,
    ).toBeUndefined();

    const adviser = asUser('adv', 'admin', ['view', 'create', 'edit']);
    const refused = await call(app, `/reports/${report.id}/approve`, {
      body: { note: 'ok' },
      auth: adviser,
    });
    expect(refused.status).toBe(403);

    const approved = await call(app, `/reports/${report.id}/approve`, {
      body: { note: 'Source of wealth on file', band: 'medium' },
    });
    expect(approved.body.report).toMatchObject({
      status: 'finalised',
      band: 'medium',
      approvedBy: 'Key Individual',
    });
    expect(
      (kvStore.get('user_profile:client-1:personal_info') as any).complianceReview.riskRating,
    ).toBe('medium');

    const pep = await call(records, '/registers/pep');
    expect(pep.body.entries[0].values).toMatchObject({
      client: 'Thandi Mokoena',
      approvedBy: 'Key Individual',
    });
    const dd = await call(records, '/registers/due-diligence');
    expect(dd.body.entries[0].values).toMatchObject({
      rating: 'Medium',
      pep: expect.stringContaining('Politically exposed'),
    });
  });

  it('can be sent back as a draft', async () => {
    await approveRmcp();
    await upload('pep-domestic', 'Name\nThandi Mokoena\n');
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    const screened = await completeDraft(report.id, await lowestAnswers());
    await call(app, `/reports/${report.id}/hits/${screened.body.report.screening.hits[0].id}`, {
      body: { decision: 'confirmed', reason: 'yes' },
    });
    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'skip', reason: 'n/a' },
    });
    await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    const back = await call(app, `/reports/${report.id}/send-back`, {
      body: { note: 'Evidence missing' },
    });
    expect(back.body.report).toMatchObject({ status: 'draft', band: null });
  });

  it('stops on a confirmed sanctions match and marks the profile', async () => {
    kvStore.set('user_profile:client-1:personal_info', {});
    await approveRmcp();
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    const report = await startReport();
    const screened = await completeDraft(report.id, await lowestAnswers());
    const [hit] = screened.body.report.screening.hits;
    const stopped = await call(app, `/reports/${report.id}/hits/${hit.id}`, {
      body: { decision: 'confirmed', reason: 'Same ID number' },
    });
    expect(stopped.body.report.status).toBe('stopped');
    expect(
      (kvStore.get('user_profile:client-1:personal_info') as any).complianceReview.sanctionsResult,
    ).toBe('confirmed-match');
    const reopened = await call(app, `/reports/${report.id}/hits/${hit.id}/reopen`, {
      method: 'POST',
    });
    expect(reopened.body.report.status).toBe('draft');
  });

  it('lets an adviser raise a rating but not lower it', async () => {
    await approveRmcp();
    const report = await startReport();
    await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { answers: await lowestAnswers() },
    });
    const raised = await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { manualBand: 'high' },
    });
    expect(raised.body.report.manualBand).toBe('high');
    const lowered = await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { manualBand: 'low' },
    });
    expect(lowered.status).toBe(400);
  });

  it('keeps an adverse media result open until a person decides, and makes a relevant one High', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    await completeDraft(report.id, await lowestAnswers());
    const ran = await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'run', subject: { name: 'Thandi Mokoena', city: 'Pretoria' } },
    });
    expect(ran.body.report.adverseMedia.findings).toHaveLength(1);
    const blocked = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(blocked.body.error).toMatch(/media result is waiting/);
    await call(app, `/reports/${report.id}/findings/f1`, { body: { decision: 'relevant' } });
    const sent = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(sent.body.report).toMatchObject({
      status: 'awaiting_approval',
      band: 'high',
      scoreBand: 'low',
    });
  });

  it('discards a draft, and starts a review when a rating is about to expire', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const draft = await startReport('client-9', 'Nine Nine');
    expect((await call(app, `/reports/${draft.id}`, { method: 'DELETE' })).status).toBe(200);

    const report = await startReport();
    await completeDraft(report.id, await lowestAnswers());
    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'skip', reason: 'n/a' },
    });
    await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect((await call(app, '/reports/due-reviews', { method: 'POST' })).body.created).toBe(0);

    const key = [...kvStore.keys()].find((k) => k.startsWith('compliance:report:'))!;
    kvStore.set(key, { ...(kvStore.get(key) as object), nextReviewOn: '2020-01-01' });
    expect((await call(app, '/reports/due-reviews', { method: 'POST' })).body.created).toBe(1);
    const all = (await call(app, '/reports')).body.reports;
    expect(all.find((r: any) => r.status === 'draft')).toMatchObject({
      subjectId: 'client-1',
      reason: 'Review due 2020-01-01',
    });
  });
});

describe('the per-person record', () => {
  it('records a requirement, the purpose of the relationship and an ended relationship', async () => {
    const saved = await call(app, '/subjects/client-1', {
      method: 'PATCH',
      body: {
        kind: 'individual',
        purpose: 'Retirement savings',
        requirement: { id: 'addr', state: { status: 'done', evidence: 'Municipal account' } },
      },
    });
    expect(saved.body.record.requirements.addr).toMatchObject({
      status: 'done',
      recordedBy: 'Key Individual',
    });
    await call(app, '/subjects/client-1', {
      method: 'PATCH',
      body: { kind: 'individual', ended: { reason: 'Would not explain source of funds' } },
    });
    const read = await call(app, '/subjects/client-1?kind=individual');
    expect(read.body.record.purpose).toBe('Retirement savings');
    expect(read.body.record.endedReason).toMatch(/source of funds/);
    expect((await call(app, '/subjects')).body.subjects).toHaveLength(1);
  });

  it('keeps senior approval for someone who may approve', async () => {
    const adviser = asUser('adv', 'admin', ['view', 'create', 'edit']);
    const res = await call(app, '/subjects/client-1', {
      method: 'PATCH',
      auth: adviser,
      body: {
        kind: 'individual',
        requirement: { id: 'approve', state: { status: 'done', evidence: 'ok' } },
      },
    });
    expect(res.status).toBe(403);
  });
});

describe('screening lists', () => {
  it('seeds the lists FICA requires, replaces one from a file and reports what changed', async () => {
    const { body } = await call(records, '/lists');
    expect(body.lists.map((l: any) => l.id)).toEqual([
      'fic-tfs',
      'pep-domestic',
      'pep-foreign',
      'pip',
      'watchlist',
    ]);
    const first = await upload('fic-tfs', 'Name\nA One\nB Two\n');
    expect(first.body).toMatchObject({ format: 'csv', added: 2, removed: 0 });
    const second = await upload('fic-tfs', 'Name\nA One\nC Three\n');
    expect(second.body).toMatchObject({ added: 1, removed: 1 });
    expect(second.body.list.history).toHaveLength(2);
    const found = await call(records, '/lists/fic-tfs/entries?q=three');
    expect(found.body.entries).toEqual([{ name: 'C Three' }]);
    expect(
      [...kvStore.keys()].filter((k) => k.startsWith('compliance:list-entries:fic-tfs')),
    ).toHaveLength(1);
  });

  it('rejects a file with no names, and a missing file', async () => {
    expect((await upload('fic-tfs', 'Nothing\n')).status).toBe(400);
    expect(
      (
        await call(records, '/lists/fic-tfs/upload', {
          form: multipart([{ name: 'versionDate', value: '2026-11-26' }]),
        })
      ).status,
    ).toBe(400);
  });

  it('adds and removes a custom list but never a required one', async () => {
    const made = await call(records, '/lists', {
      body: { name: 'OFAC', publisher: 'US Treasury', type: 'sanctions' },
    });
    expect(made.status).toBe(201);
    expect((await call(records, `/lists/${made.body.list.id}`, { method: 'DELETE' })).status).toBe(
      200,
    );
    expect((await call(records, '/lists/fic-tfs', { method: 'DELETE' })).status).toBe(400);
  });

  it('keeps the watchlist entry by entry', async () => {
    const added = await call(records, '/lists/watchlist/entries', {
      body: { name: 'Declined Person', details: 'Would not explain funds' },
    });
    expect(added.body.list.entries).toBe(1);
    const { body } = await call(records, '/lists/watchlist/entries');
    const removed = await call(records, `/lists/watchlist/entries/${body.entries[0].reference}`, {
      method: 'DELETE',
    });
    expect(removed.body.list.entries).toBe(0);
    expect((await call(records, '/lists/fic-tfs/entries', { body: { name: 'X' } })).status).toBe(
      400,
    );
  });

  it('raises one alert per new possible match when people are screened against a list', async () => {
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    const subjects = [
      { id: 'c1', name: 'Thandi Mokoena' },
      { id: 'c2', name: 'Ayesha Patel' },
    ];
    const first = await call(records, '/screening/batch', {
      body: { listId: 'fic-tfs', subjects },
    });
    expect(first.body).toEqual({ screened: 2, alerts: 1 });
    const again = await call(records, '/screening/batch', {
      body: { listId: 'fic-tfs', subjects },
    });
    expect(again.body.alerts).toBe(0);
    const [alert] = (await call(records, '/lists')).body.alerts;
    const decided = await call(records, `/alerts/${alert.id}`, {
      body: { decision: 'cleared', reason: 'Different person' },
    });
    expect(decided.body.alert).toMatchObject({ status: 'cleared', decidedBy: 'Key Individual' });
  });
});

describe('registers', () => {
  it('adds, changes and deletes an entry, and asks for what is required', async () => {
    const missing = await call(records, '/registers/gifts', { body: { values: { value: '100' } } });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toMatch(/Date, Staff member, Third party/);
    const added = await call(records, '/registers/gifts', {
      body: {
        values: {
          date: '2026-11-14',
          person: 'T Sithole',
          thirdParty: 'Insurer',
          value: 'R 420',
          unknown: 'x',
        },
      },
    });
    expect(added.status).toBe(201);
    expect(added.body.entry.values.unknown).toBeUndefined();
    const id = added.body.entry.id;
    const changed = await call(records, `/registers/gifts/${id}`, {
      method: 'PUT',
      body: { values: { value: 'R 500' } },
    });
    expect(changed.body.entry.values).toMatchObject({ value: 'R 500', person: 'T Sithole' });
    expect((await call(records, '/registers/gifts')).body.entries).toHaveLength(1);
    expect((await call(records, `/registers/gifts/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await call(records, '/registers/nope')).status).toBe(404);
  });

  it('numbers complaints and will not let a built register be edited', async () => {
    const complaint = await call(records, '/registers/complaints', {
      body: { values: { received: '2026-11-09', client: 'P vd Merwe', status: 'Open' } },
    });
    expect(complaint.body.entry.values.reference).toBe('CP-2026-001');
    const refused = await call(records, '/registers/due-diligence', {
      body: { values: { client: 'x' } },
    });
    expect(refused.body.code).toBe('REGISTER_DERIVED');
  });

  it('lets anyone raise a concern but only the compliance officer read them', async () => {
    const adviser = asUser('adv', 'admin', ['view', 'create', 'edit']);
    const raised = await call(records, '/concerns', {
      auth: adviser,
      body: {
        subject: 'A Client',
        type: 'Cash over R49 999.99',
        what: 'Paid R80 000 in cash',
        found: '2026-11-27',
      },
    });
    expect(raised.status).toBe(201);
    expect((await call(records, '/registers/fic-reports', { auth: adviser })).body.code).toBe(
      'REGISTER_RESTRICTED',
    );
    const { body } = await call(records, '/registers/fic-reports');
    expect(body.entries[0].values).toMatchObject({
      status: 'Being assessed',
      deadline: '2026-12-02',
    });
  });
});

describe('first-time set-up', () => {
  it('does not duplicate or blank anything when the first requests arrive together', async () => {
    await Promise.all([
      call(records, '/overview'),
      call(records, '/lists'),
      call(records, '/obligations'),
      call(records, '/overview'),
    ]);
    const first = await call(records, '/obligations');
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    await Promise.all([call(records, '/overview'), call(records, '/lists')]);
    const again = await call(records, '/obligations');
    expect(again.body.obligations).toHaveLength(first.body.obligations.length);
    expect(new Set(again.body.obligations.map((o: any) => o.name)).size).toBe(
      again.body.obligations.length,
    );
    const lists = await call(records, '/lists');
    expect(lists.body.lists.find((l: any) => l.id === 'fic-tfs').entries).toBe(1);
  });
});

describe('obligations, file reviews and the overview', () => {
  it('seeds obligations once and saves changes', async () => {
    const first = (await call(records, '/obligations')).body.obligations;
    expect(first.length).toBeGreaterThan(10);
    const changed = await call(records, '/obligations', {
      method: 'PUT',
      body: { ...first[0], nextDue: '2020-01-01', lastDone: '', evidence: '' },
    });
    expect(changed.body.obligation.nextDue).toBe('2020-01-01');
    const added = await call(records, '/obligations', {
      method: 'PUT',
      body: {
        regulator: 'Other',
        name: 'Extra',
        frequency: 'Once',
        owner: 'Me',
        nextDue: '',
        lastDone: '',
        evidence: '',
      },
    });
    expect(
      (await call(records, `/obligations/${added.body.obligation.id}`, { method: 'DELETE' }))
        .status,
    ).toBe(200);
    expect((await call(records, '/obligations')).body.obligations).toHaveLength(first.length);
  });

  it('turns file review findings into a breach entry', async () => {
    const { body } = await call(records, '/file-reviews');
    expect(body.checks.length).toBeGreaterThan(5);
    await call(records, '/file-reviews', {
      body: {
        adviser: 'T Sithole',
        period: 'Nov 2026',
        checks: body.checks,
        files: [
          { client: 'A', failed: [4], note: 'RoA late' },
          { client: 'B', failed: [], note: '' },
        ],
      },
    });
    expect((await call(records, '/file-reviews')).body.reviews).toHaveLength(1);
    const breaches = (await call(records, '/registers/breaches')).body.entries;
    expect(breaches[0].values.what).toMatch(/1 finding in T Sithole/);
    const saved = await call(records, '/file-checks', {
      method: 'PUT',
      body: { checks: ['Only one'] },
    });
    expect(saved.body.checks).toEqual(['Only one']);
  });

  it('summarises what needs attention', async () => {
    await call(records, '/obligations');
    const duties = (await call(records, '/obligations')).body.obligations;
    await call(records, '/obligations', {
      method: 'PUT',
      body: { ...duties[0], nextDue: '2020-01-01' },
    });
    await call(records, '/registers/gifts', {
      body: {
        values: { date: '2026-06-05', person: 'T', thirdParty: 'Allan Gray', value: 'R 1 150' },
      },
    });
    const { body } = await call(records, '/overview');
    expect(body.rmcp).toEqual({ liveVersion: '', approvedAt: '', hasDraft: true });
    expect(body.obligations.overdue).toBe(1);
    expect(body.registerAttention).toEqual([
      { registerId: 'gifts', name: 'Gifts and financial interests', count: 1 },
    ]);
    expect(body.lists.find((l: any) => l.id === 'fic-tfs').stale).toBe(true);
    expect(body.lists.find((l: any) => l.id === 'watchlist').stale).toBe(false);
  });
});
