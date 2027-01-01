/**
 * Companies and trusts in Compliance: the entity records and the people behind
 * them, and a company report from start to finish, through the real routes
 * against the in-memory KV.
 */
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
vi.mock('../ai-usage-limit.ts', () => ({ chargeAiUsage: async () => null }));
vi.mock('../compliance-adverse-media.ts', () => ({ runAdverseMedia: vi.fn() }));

import { byItself, kvStore, multipart } from './helpers/contract-harness.ts';
import compliance from '../compliance-routes.ts';
import entities from '../compliance-entities-routes.ts';
import records from '../compliance-records-routes.ts';
import { loadScreeningSubjects } from '../compliance-screening-subjects.ts';
import { AdminAuditService } from '../admin-audit-service.ts';

const app = byItself(compliance);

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
  const headers = new Headers({ Authorization: init.auth ?? asUser('ki') });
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

async function approveRmcp() {
  await call(app, '/rmcp');
  return call(app, '/rmcp/approve', { body: { summary: 'First version' } });
}

const COMPANY = {
  kind: 'company',
  name: 'Acme Trading (Pty) Ltd',
  tradingName: 'Acme',
  registrationNumber: '2015/123456/07',
  entityType: 'Private company',
  country: 'South Africa',
  registeredAddress: '1 Long Street, Cape Town',
  business: 'Wholesale of building materials',
  adviserId: 'staff-1',
};

const VERIFIED = { verified: true, documentSeen: 'Smart ID card', verifiedOn: '2026-11-20' };

async function addCompany(overrides: Record<string, unknown> = {}) {
  const res = await call(entities, '/', { body: { ...COMPANY, ...overrides } });
  return res.body.entity as { id: string; name: string };
}

const addPerson = (entityId: string, person: Record<string, unknown>) =>
  call(entities, `/${entityId}/persons`, { body: person });

/** A company with one verified owner who also acts for it: nothing left to block a report. */
async function completeCompany(person: Record<string, unknown> = {}) {
  const entity = await addCompany();
  await addPerson(entity.id, {
    roles: ['shareholder', 'director', 'acting'],
    fullName: 'Ayanda Zulu',
    idNumber: '8001015009087',
    dateOfBirth: '1980-01-01',
    percentage: 100,
    holding: 'direct',
    ...VERIFIED,
    ...person,
  });
  return entity;
}

async function startReport(entityId: string, kind = 'company') {
  return call(app, '/reports', {
    body: {
      subjectId: entityId,
      subjectKind: kind,
      subjectName: 'Whatever the browser says',
      reason: 'New client',
    },
  });
}

async function lowestAnswers(kind = 'company', chosen: Record<string, string> = {}) {
  const { body } = await call(app, '/rmcp');
  return Object.fromEntries(
    body.live.frameworks[kind].factors.flatMap((f: any) =>
      f.questions.map((q: any) => {
        const label = chosen[q.id];
        return [q.id, label ? q.answers.findIndex((a: any) => a.label.startsWith(label)) : 0];
      }),
    ),
  ) as Record<string, number>;
}

const CONFIRM = {
  entity: {
    confirmed: true,
    documentType: 'CIPC registration certificate (CoR14.3)',
    documentSeenOn: '2026-11-20',
  },
  relationship: { purpose: 'Group risk cover', sourceOfFunds: 'Trading income' },
};

async function fillIn(reportId: string, answers: Record<string, number>, extra: object = {}) {
  await call(app, `/reports/${reportId}`, { method: 'PATCH', body: { answers } });
  await call(app, `/reports/${reportId}`, { method: 'PATCH', body: { ...CONFIRM, ...extra } });
  const screened = await call(app, `/reports/${reportId}/screening`, { body: { name: 'ignored' } });
  await call(app, `/reports/${reportId}/adverse-media`, {
    body: { action: 'skip', reason: 'Low rating' },
  });
  return screened;
}

beforeEach(() => {
  kvStore.clear();
  authUsers.clear();
  capabilities.clear();
  vi.restoreAllMocks();
});

describe('entity records', () => {
  it('needs a session, the Compliance module and the right capability', async () => {
    expect((await entities.request('/', {})).status).toBe(401);
    expect((await call(entities, '/', { auth: asUser('c1', 'client') })).status).toBe(403);
    expect((await call(entities, '/', { auth: asUser('a2', 'admin', []) })).status).toBe(403);
    const viewer = asUser('v', 'admin', ['view']);
    expect((await call(entities, '/', { auth: viewer })).status).toBe(200);
    const saving = { body: COMPANY, auth: viewer };
    expect((await call(entities, '/', saving)).status).toBe(403);
    const entity = await addCompany();
    expect((await call(entities, `/${entity.id}`, { method: 'PUT', ...saving })).status).toBe(403);
    expect((await addPerson(entity.id, { roles: ['director'], fullName: 'A B' })).status).toBe(201);
    expect(
      (
        await call(entities, `/${entity.id}/persons`, {
          body: { roles: ['director'], fullName: 'A B' },
          auth: viewer,
        })
      ).status,
    ).toBe(403);
  });

  it('creates, lists, reads and changes a company and a trust', async () => {
    const company = await addCompany();
    const trust = (
      await call(entities, '/', {
        body: {
          kind: 'trust',
          name: 'The Zulu Family Trust',
          registrationNumber: 'IT 1234/2010',
          entityType: 'Inter vivos (family) trust',
          beneficiariesDetermined: 'The founder’s descendants',
        },
      })
    ).body.entity;
    expect(trust).toMatchObject({ kind: 'trust', status: 'active', createdBy: 'Key Individual' });
    expect(kvStore.has(`compliance:entity:${company.id}`)).toBe(true);

    const list = (await call(entities, '/')).body.entities;
    expect(list.map((e: any) => e.name)).toEqual([
      'Acme Trading (Pty) Ltd',
      'The Zulu Family Trust',
    ]);

    const changed = await call(entities, `/${company.id}`, {
      method: 'PUT',
      body: { ...COMPANY, name: 'Acme Holdings (Pty) Ltd', listed: true, exchange: 'JSE' },
    });
    expect(changed.body.entity).toMatchObject({
      name: 'Acme Holdings (Pty) Ltd',
      kind: 'company',
      exchange: 'JSE',
    });

    const read = await call(entities, `/${company.id}`);
    expect(read.body.ownership.tier).toBe('none');
    expect((await call(entities, '/nope')).status).toBe(404);
  });

  it('refuses details that do not hold together', async () => {
    expect((await call(entities, '/', { body: { ...COMPANY, name: '' } })).status).toBe(400);
    expect((await call(entities, '/', { body: { ...COMPANY, kind: 'staff' } })).status).toBe(400);
    const listed = await call(entities, '/', { body: { ...COMPANY, listed: true } });
    expect(listed.status).toBe(400);
    expect(listed.body.error).toBe('Say which exchange it is listed on.');
    const email = await call(entities, '/', { body: { ...COMPANY, contactEmail: 'a@b' } });
    expect(email.body.error).toMatch(/^Enter a full email address for the contact person/);
  });

  it('keeps the people behind it, and works out the beneficial owners', async () => {
    const entity = await addCompany();
    const added = await addPerson(entity.id, {
      roles: ['shareholder', 'director'],
      fullName: 'Ayanda Zulu',
      idNumber: '800101 5009 087',
      dateOfBirth: '1980-01-01',
      percentage: 60,
      holding: 'direct',
      linkedKind: 'individual',
      linkedId: 'client-1',
      pep: true,
      pepCategory: 'Domestic politically exposed person',
      ...VERIFIED,
    });
    expect(added.status).toBe(201);
    expect(added.body.person).toMatchObject({
      idNumber: '8001015009087',
      verifiedBy: 'Key Individual',
      linkedId: 'client-1',
    });
    expect(added.body.person.addedAt).toMatch(/^\d{4}-/);
    await addPerson(entity.id, {
      roles: ['shareholder'],
      fullName: 'Offshore Holdings Ltd',
      personType: 'company',
      percentage: 40,
      holding: 'direct',
      pep: true,
      linkedKind: 'individual',
      linkedId: 'client-2',
    });

    const read = (await call(entities, `/${entity.id}`)).body;
    expect(read.entity.relatedPersons).toHaveLength(2);
    // A legal person cannot be exposed or linked to a client record.
    expect(read.entity.relatedPersons[1]).toMatchObject({ pep: false, linkedId: '' });
    expect(read.ownership.tier).toBe('ownership');
    expect(read.ownership.owners.map((o: any) => o.person.fullName)).toEqual(['Ayanda Zulu']);
    expect(read.ownership.gaps.join(' ')).toContain('Offshore Holdings Ltd is a company');

    const personId = added.body.person.id;
    const changed = await call(entities, `/${entity.id}/persons/${personId}`, {
      method: 'PUT',
      body: {
        roles: ['shareholder'],
        fullName: 'Ayanda Zulu',
        percentage: 60,
        holding: 'direct',
        notVerifiedReason: 'Certified copy requested',
      },
    });
    expect(changed.body.person).toMatchObject({
      verified: false,
      verifiedBy: '',
      documentSeen: '',
      notVerifiedReason: 'Certified copy requested',
      addedAt: added.body.person.addedAt,
    });

    const removed = await call(entities, `/${entity.id}/persons/${personId}`, { method: 'DELETE' });
    expect(removed.body.entity.relatedPersons).toHaveLength(1);
    expect(
      (await call(entities, `/${entity.id}/persons/${personId}`, { method: 'DELETE' })).status,
    ).toBe(404);
  });

  it('refuses a related person that does not make sense', async () => {
    const entity = await addCompany();
    const noShare = await addPerson(entity.id, { roles: ['shareholder'], fullName: 'A B' });
    expect(noShare.status).toBe(400);
    expect(noShare.body.error).toMatch(/percentage/);
    const wrongRole = await addPerson(entity.id, { roles: ['trustee'], fullName: 'A B' });
    expect(wrongRole.body.error).toBe('A role does not apply to a company.');
    const pep = await addPerson(entity.id, { roles: ['director'], fullName: 'A B', pep: true });
    expect(pep.body.error).toMatch(/politically exposed/);
    const noDoc = await addPerson(entity.id, {
      roles: ['director'],
      fullName: 'A B',
      verified: true,
    });
    expect(noDoc.body.error).toBe('Say which document was seen.');
    expect((await addPerson(entity.id, { roles: [], fullName: 'A B' })).status).toBe(400);
    expect((await addPerson('nope', { roles: ['director'], fullName: 'A B' })).status).toBe(404);
  });

  it('never writes a name or identity number to the audit trail', async () => {
    const spy = vi.spyOn(AdminAuditService, 'record').mockResolvedValue(undefined as never);
    const entity = await completeCompany();
    await call(entities, `/${entity.id}`, { method: 'PUT', body: COMPANY });
    await call(entities, `/${entity.id}/end`, {
      body: { reason: 'Could not complete due diligence' },
    });
    const lines = spy.mock.calls.map(([line]) => JSON.stringify(line));
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const line of lines) {
      expect(line).not.toContain('Ayanda');
      expect(line).not.toContain('8001015009087');
      expect(line).not.toContain('Acme');
    }
    expect(spy.mock.calls.map(([line]) => (line as any).action)).toEqual(
      expect.arrayContaining([
        'entity_added',
        'entity_person_added',
        'entity_updated',
        'relationship_ended',
      ]),
    );
  });

  it('ends a relationship on the entity and on its compliance record', async () => {
    await approveRmcp();
    const entity = await completeCompany();
    expect((await call(entities, `/${entity.id}/end`, { body: { reason: '' } })).status).toBe(400);
    const ended = await call(entities, `/${entity.id}/end`, {
      body: { reason: 'Declined: ownership unclear' },
    });
    expect(ended.body.entity.status).toBe('ended');
    const record = (await call(app, `/subjects/${entity.id}?kind=company`)).body.record;
    expect(record.endedReason).toBe('Declined: ownership unclear');
    const refused = await startReport(entity.id);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('RELATIONSHIP_ENDED');
  });

  it('marks the entity ended when its compliance record is ended from the record page', async () => {
    const entity = await addCompany();
    await call(app, `/subjects/${entity.id}`, {
      method: 'PATCH',
      body: { kind: 'company', ended: { reason: 'Declined' } },
    });
    expect((await call(entities, `/${entity.id}`)).body.entity.status).toBe('ended');
  });

  it('removes an entity added by mistake, but keeps one with a report', async () => {
    await approveRmcp();
    const mistake = await addCompany({ name: 'Typo Ltd' });
    expect((await call(entities, `/${mistake.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await call(entities, `/${mistake.id}`)).status).toBe(404);

    const entity = await completeCompany();
    await startReport(entity.id);
    const kept = await call(entities, `/${entity.id}`, { method: 'DELETE' });
    expect(kept.status).toBe(409);
    expect(kept.body.code).toBe('ENTITY_HAS_REPORTS');
  });
});

describe('a company report', () => {
  it('will not start for an unknown entity, the wrong kind, or a draft framework', async () => {
    await approveRmcp();
    expect((await startReport('nope')).status).toBe(404);
    const entity = await completeCompany();
    expect((await startReport(entity.id, 'trust')).status).toBe(404);

    const draft = structuredClone((await call(app, '/rmcp')).body.live);
    draft.frameworks.company.status = 'draft';
    await call(app, '/rmcp/draft', { method: 'PUT', body: draft });
    await call(app, '/rmcp/approve', { body: { summary: 'Companies switched off' } });
    const off = await startReport(entity.id);
    expect(off.status).toBe(409);
    expect(off.body.code).toBe('FRAMEWORK_DRAFT');
  });

  it('runs from start to finalised, screening the entity and everyone behind it', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const entity = await completeCompany();
    await addPerson(entity.id, { roles: ['director'], fullName: 'Bongi Khumalo' });

    const started = await startReport(entity.id);
    expect(started.status).toBe(201);
    const report = started.body.report;
    // Named by the record, not by the request.
    expect(report).toMatchObject({ subjectName: 'Acme Trading (Pty) Ltd', subjectKind: 'company' });
    expect(report.identity.idNumber).toBe('');

    const early = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(early.status).toBe(422);

    await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { answers: await lowestAnswers() },
    });
    const noDocument = await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { entity: { confirmed: true } },
    });
    expect(noDocument.status).toBe(400);
    expect(noDocument.body.code).toBe('ENTITY_DOCUMENT');
    const noDate = await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { entity: { confirmed: true, documentType: 'CIPC certificate' } },
    });
    expect(noDate.body.code).toBe('ENTITY_DOCUMENT_DATE');

    const screened = await fillIn(report.id, await lowestAnswers());
    expect(screened.body.report.entity).toMatchObject({
      confirmed: true,
      confirmedBy: 'Key Individual',
    });
    expect(screened.body.report.screening.screened.map((p: any) => [p.name, p.role])).toEqual([
      ['Acme Trading (Pty) Ltd', 'Company'],
      ['Ayanda Zulu', 'Shareholder or member, Director, Acts on behalf of the company'],
      ['Bongi Khumalo', 'Director'],
    ]);
    expect(screened.body.report.screening.hits).toEqual([]);

    const done = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(done.status).toBe(200);
    expect(done.body.report).toMatchObject({ status: 'finalised', band: 'low', pepCategory: '' });
    // The people behind it are frozen with the report.
    expect(done.body.report.snapshot.entity.relatedPersons.map((p: any) => p.fullName)).toEqual([
      'Ayanda Zulu',
      'Bongi Khumalo',
    ]);
    const frozen = Object.fromEntries(
      done.body.report.snapshot.requirements.map((r: any) => [r.id, r.status]),
    );
    expect(frozen).toMatchObject({
      reg: 'done',
      bo: 'done',
      boid: 'done',
      tfs: 'done',
      purpose: 'done',
      auth: 'todo',
    });

    // A later change to the record does not move the finished report.
    await addPerson(entity.id, { roles: ['director'], fullName: 'Added Later' });
    const again = (await call(app, `/reports/${report.id}`)).body.report;
    expect(again.snapshot.entity.relatedPersons).toHaveLength(2);

    const register = (await call(records, '/registers/due-diligence')).body.entries;
    expect(register[0].values).toMatchObject({
      client: 'Acme Trading (Pty) Ltd',
      kind: 'Company',
      rating: 'Low',
    });
    expect(register[0].values.identity).toContain('CIPC registration certificate');
    const overview = (await call(records, '/overview')).body;
    expect(overview.ratings).toMatchObject({ low: 1, staff: 0 });
  });

  it('withdraws the confirmation when it is unticked', async () => {
    await approveRmcp();
    const entity = await completeCompany();
    const report = (await startReport(entity.id)).body.report;
    await call(app, `/reports/${report.id}`, { method: 'PATCH', body: CONFIRM });
    const undone = await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { entity: { confirmed: false } },
    });
    expect(undone.body.report.entity).toMatchObject({
      confirmed: false,
      confirmedBy: '',
      confirmedAt: '',
    });
  });

  it('blocks finalising until the ownership picture is complete', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const entity = await addCompany();
    await addPerson(entity.id, { roles: ['director'], fullName: 'Bongi Khumalo' });
    const report = (await startReport(entity.id)).body.report;
    await fillIn(report.id, await lowestAnswers());
    const finalise = () => call(app, `/reports/${report.id}/finalise`, { method: 'POST' });

    expect((await finalise()).body.error).toContain('No beneficial owner is identified');

    const owner = await addPerson(entity.id, {
      roles: ['shareholder'],
      fullName: 'Ayanda Zulu',
      percentage: 100,
      holding: 'direct',
    });
    expect((await finalise()).body.error).toContain(
      'beneficial owner Ayanda Zulu is neither verified nor explained',
    );

    await call(entities, `/${entity.id}/persons/${owner.body.person.id}`, {
      method: 'PUT',
      body: {
        roles: ['shareholder'],
        fullName: 'Ayanda Zulu',
        percentage: 100,
        holding: 'direct',
        ...VERIFIED,
      },
    });
    expect((await finalise()).body.error).toContain('Nobody is recorded as acting on behalf');

    await addPerson(entity.id, {
      roles: ['acting'],
      fullName: 'Cebo Dube',
      notVerifiedReason: 'Signed mandate on file; ID copy awaited',
    });
    // Two people were added after screening ran, so they were never screened.
    const stale = await finalise();
    expect(stale.status).toBe(422);
    expect(stale.body.error).toContain('after screening ran');
    await call(app, `/reports/${report.id}/screening`, { body: { name: 'ignored' } });
    expect((await finalise()).status).toBe(200);
  });

  it('sends a report to the key individual when a beneficial owner is politically exposed', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const entity = await completeCompany({
      pep: true,
      pepCategory: 'Domestic politically exposed person',
    });
    const report = (await startReport(entity.id)).body.report;
    // The record's answer is filled in for the adviser to confirm.
    const framework = (await call(app, '/rmcp')).body.live.frameworks.company;
    const k4 = framework.factors.flatMap((f: any) => f.questions).find((q: any) => q.id === 'k4');
    expect(k4.answers[report.answers.k4].label).toContain('Domestic politically exposed');
    expect(report.prefilled).toEqual(['k4']);

    // Saying "No" against the record is refused.
    await fillIn(report.id, await lowestAnswers(), {
      relationship: { ...CONFIRM.relationship, sourceOfWealth: 'Sale of a business in 2019' },
    });
    const mismatch = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.error).toContain('recorded as politically exposed');

    await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { answers: await lowestAnswers('company', { k4: 'Domestic' }) },
    });
    const sent = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(sent.status).toBe(200);
    expect(sent.body.report.status).toBe('awaiting_approval');
    expect(sent.body.report.band).toBe('medium');
    expect(sent.body.report.pepCategory).toContain(
      'Domestic politically exposed person (Ayanda Zulu',
    );

    const low = await call(app, `/reports/${report.id}/approve`, {
      body: { note: 'Satisfied', band: 'low' },
    });
    expect(low.status).toBe(422);
    const approved = await call(app, `/reports/${report.id}/approve`, {
      body: { note: 'Satisfied' },
    });
    expect(approved.body.report).toMatchObject({ status: 'finalised', band: 'medium' });
    expect(approved.body.report.snapshot.entity.id).toBe(entity.id);

    const pep = (await call(records, '/registers/pep')).body.entries;
    expect(pep[0].values).toMatchObject({ client: 'Acme Trading (Pty) Ltd', kind: 'Company' });
  });

  it('rates a company with a foreign politically exposed owner High, whatever the answers', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const entity = await completeCompany({
      pep: true,
      pepCategory: 'Foreign politically exposed person',
    });
    const report = (await startReport(entity.id)).body.report;
    await fillIn(report.id, await lowestAnswers('company', { k4: 'Domestic' }), {
      relationship: { ...CONFIRM.relationship, sourceOfWealth: 'Family wealth' },
    });
    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'manual', reason: 'Searched two news archives' },
    });
    const sent = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(sent.body.report).toMatchObject({ status: 'awaiting_approval', band: 'high' });
    const lowered = await call(app, `/reports/${report.id}/approve`, {
      body: { note: 'Satisfied', band: 'medium' },
    });
    expect(lowered.status).toBe(422);
    expect(lowered.body.code).toBe('RATING_LOCKED');
  });

  it('stops when a sanctions match on a director is confirmed', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nBongi Khumalo\n');
    const entity = await completeCompany();
    await addPerson(entity.id, { roles: ['director'], fullName: 'Bongi Khumalo' });
    const report = (await startReport(entity.id)).body.report;
    const screened = await fillIn(report.id, await lowestAnswers());
    const hits = screened.body.report.screening.hits;
    expect(hits).toHaveLength(1);
    expect(hits[0].concerns).toMatchObject({ name: 'Bongi Khumalo', role: 'Director' });
    expect(hits[0].concerns.personId).toBeTruthy();

    const blocked = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(blocked.body.error).toBe('A possible match is waiting for a decision.');

    const confirmed = await call(app, `/reports/${report.id}/hits/${hits[0].id}`, {
      body: { decision: 'confirmed', reason: 'Same name, same date of birth' },
    });
    expect(confirmed.body.report.status).toBe('stopped');
    expect(confirmed.body.report.history.at(-2).what).toContain('confirmed as Bongi Khumalo');
    expect((await startReport(entity.id)).status).toBe(409);

    const reopened = await call(app, `/reports/${report.id}/hits/${hits[0].id}/reopen`, {
      method: 'POST',
    });
    expect(reopened.body.report.status).toBe('draft');
  });

  it('labels a match on the entity itself, and on its trading name', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nAcme\n');
    const entity = await completeCompany();
    const report = (await startReport(entity.id)).body.report;
    const screened = await fillIn(report.id, await lowestAnswers());
    const hit = screened.body.report.screening.hits[0];
    expect(hit.concerns).toMatchObject({
      personId: '',
      name: 'Acme Trading (Pty) Ltd',
      role: 'Company',
    });
    expect(hit.matchedName).toBe('Acme');
  });
});

describe('a trust report', () => {
  it('finalises once the founder, trustees and beneficiaries are accounted for', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const trust = (
      await call(entities, '/', {
        body: {
          kind: 'trust',
          name: 'The Zulu Family Trust',
          entityType: 'Inter vivos (family) trust',
        },
      })
    ).body.entity;
    await addPerson(trust.id, {
      roles: ['founder', 'trustee', 'acting'],
      fullName: 'Ayanda Zulu',
      ...VERIFIED,
    });
    await addPerson(trust.id, {
      roles: ['beneficiary'],
      fullName: 'Lwazi Zulu',
      notVerifiedReason: 'A minor: birth certificate on file',
    });
    const report = (await startReport(trust.id, 'trust')).body.report;
    await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { answers: await lowestAnswers('trust') },
    });
    await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: {
        ...CONFIRM,
        entity: {
          confirmed: true,
          documentType: 'Trust deed and letters of authority',
          documentSeenOn: '2026-11-20',
        },
      },
    });
    await call(app, `/reports/${report.id}/screening`, { body: { name: 'x' } });
    await call(app, `/reports/${report.id}/adverse-media`, {
      body: { action: 'skip', reason: 'Low' },
    });
    const done = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(done.body.report).toMatchObject({ status: 'finalised', subjectKind: 'trust' });
    const frozen = Object.fromEntries(
      done.body.report.snapshot.requirements.map((r: any) => [r.id, r.status]),
    );
    // One beneficiary is explained, not verified: the report does not prove "boid".
    expect(frozen).toMatchObject({ deed: 'done', bo: 'done', boid: 'todo' });
  });
});

describe('the beneficial ownership register', () => {
  it('lists every entity and each beneficial owner, built from the records', async () => {
    const company = await completeCompany();
    await addPerson(company.id, { roles: ['director'], fullName: 'Not An Owner' });
    await addCompany({ name: 'Zed Empty Ltd' });

    const entries = (await call(records, '/registers/beneficial-ownership')).body.entries;
    expect(entries).toHaveLength(2);
    expect(entries[0].values).toMatchObject({
      entity: 'Acme Trading (Pty) Ltd',
      kind: 'Company',
      registration: '2015/123456/07',
      owner: 'Ayanda Zulu',
      basis: 'Holds 100% directly',
      percentage: '100%',
      identity: 'Verified: Smart ID card, 20 Nov 2026',
      relationship: 'Active',
    });
    expect(entries[0].values.identified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(entries[0].id.startsWith(`${company.id}~`)).toBe(true);
    expect(entries[1].values).toMatchObject({ entity: 'Zed Empty Ltd', owner: 'None identified' });
    expect(JSON.stringify(entries)).not.toContain('8001015009087');

    const add = await call(records, '/registers/beneficial-ownership', {
      body: { values: { entity: 'x' } },
    });
    expect(add.status).toBeGreaterThanOrEqual(400);
  });
});

describe('re-screening', () => {
  it('includes entities and the people behind them who are not already clients or staff', async () => {
    kvStore.set('personnel:profile:staff-1', {
      id: 'staff-1',
      firstName: 'Sam',
      lastName: 'Staff',
    });
    kvStore.set('user_profile:client-1:personal_info', { firstName: 'Ayanda', lastName: 'Zulu' });
    const entity = await completeCompany({ linkedKind: 'individual', linkedId: 'client-1' });
    const other = await addPerson(entity.id, { roles: ['director'], fullName: 'Bongi Khumalo' });
    const ended = await addCompany({ name: 'Gone Ltd' });
    await call(entities, `/${ended.id}/end`, { body: { reason: 'Declined' } });

    const subjects = await loadScreeningSubjects();
    const ids = subjects.map((s) => s.id);
    expect(ids).toContain(entity.id);
    expect(ids).toContain(`${entity.id}~${other.body.person.id}`);
    expect(ids).toContain('client-1');
    expect(ids).toContain('staff-1');
    expect(ids).toHaveLength(4);
    expect(subjects.find((s) => s.id === entity.id)).toMatchObject({ aliases: ['Acme'] });
  });

  it('raises an alert that names the entity a related person belongs to', async () => {
    await call(app, '/rmcp');
    await upload('fic-tfs', 'Name\nBongi Khumalo\n');
    const entity = await addCompany();
    const person = await addPerson(entity.id, { roles: ['director'], fullName: 'Bongi Khumalo' });
    const subjects = (await loadScreeningSubjects()).map(({ id, name, label }) => ({
      id,
      name,
      ...(label ? { label } : {}),
    }));
    const batch = await call(records, '/screening/batch', {
      body: { listId: 'fic-tfs', subjects },
    });
    expect(batch.body).toEqual({ screened: 2, alerts: 1 });
    const alert = (await call(records, '/lists')).body.alerts[0];
    expect(alert.subjectId).toBe(`${entity.id}~${person.body.person.id}`);
    expect(alert.subjectName).toBe('Bongi Khumalo (director of Acme Trading (Pty) Ltd)');
    const decided = await call(records, `/alerts/${alert.id}`, {
      body: { decision: 'confirmed', reason: 'Same person' },
    });
    expect(decided.status).toBe(200);
  });
});
