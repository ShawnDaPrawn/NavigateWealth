/**
 * Compliance evidence documents, the relationship block of a risk report and
 * the frozen copy a finished report prints from: through the real routes, with
 * the KV store in memory and Supabase Storage stubbed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { authUsers, capabilities, storage } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => (key === 'SUPER_ADMIN_EMAILS' ? '' : `test-${key}`) },
  };
  return {
    authUsers: new Map<string, Record<string, unknown>>(),
    capabilities: new Map<string, string[]>(),
    storage: {
      buckets: [] as string[],
      objects: new Map<string, { bucket: string; contentType: string }>(),
      signed: [] as Array<{ path: string; seconds: number }>,
      failCreateBucket: false,
      failUpload: false,
      failRemove: false,
      /** What somebody else does while the file is on its way. */
      meanwhile: () => {},
    },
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
vi.mock('../client-management-utils.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createServiceClient: () => ({
    storage: {
      listBuckets: async () => ({ data: storage.buckets.map((name) => ({ name })), error: null }),
      createBucket: async (name: string) => {
        if (storage.failCreateBucket) return { error: { message: 'not allowed' } };
        storage.buckets.push(name);
        return { error: null };
      },
      from: (bucket: string) => ({
        upload: async (path: string, _file: unknown, options: { contentType: string }) => {
          if (storage.failUpload) return { data: null, error: { message: 'boom' } };
          storage.objects.set(path, { bucket, contentType: options.contentType });
          return { data: { path }, error: null };
        },
        createSignedUrl: async (path: string, seconds: number) => {
          storage.signed.push({ path, seconds });
          return { data: { signedUrl: `https://signed.example/${path}` }, error: null };
        },
        remove: async (paths: string[]) => {
          if (storage.failRemove) return { data: null, error: { message: 'boom' } };
          for (const path of paths) storage.objects.delete(path);
          storage.meanwhile();
          return { data: [], error: null };
        },
      }),
    },
  }),
}));

import { byItself, kvStore, multipart } from './helpers/contract-harness.ts';
import compliance from '../compliance-routes.ts';
import records from '../compliance-records-routes.ts';
import {
  COMPLIANCE_EVIDENCE_BUCKET,
  MAX_EVIDENCE_BYTES,
  safeEvidenceFileName,
} from '../compliance-evidence-service.ts';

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

const attach = (
  requirementId: string,
  options: {
    subject?: string;
    filename?: string;
    type?: string;
    value?: string;
    fields?: Record<string, string>;
    auth?: string;
    noFile?: boolean;
  } = {},
) =>
  call(app, `/subjects/${options.subject ?? 'client-1'}/requirements/${requirementId}/documents`, {
    auth: options.auth,
    form: multipart([
      ...(options.noFile
        ? []
        : [
            {
              name: 'file',
              value: options.value ?? '%PDF-1.4 test',
              filename: options.filename ?? 'Bank letter (final).pdf',
              type: options.type ?? 'application/pdf',
            },
          ]),
      ...Object.entries(options.fields ?? { kind: 'individual' }).map(([name, value]) => ({
        name,
        value,
      })),
    ]),
  });

const adviser = () => asUser('adv', 'admin', ['view', 'create', 'edit']);
const reader = () => asUser('reader', 'admin', ['view']);

async function approveRmcp() {
  await call(app, '/rmcp');
  return call(app, '/rmcp/approve', { body: { summary: 'First version' } });
}

async function answersFor(pick: (answers: any[]) => number) {
  const { body } = await call(app, '/rmcp');
  const fw = body.live.frameworks.individual;
  return Object.fromEntries(
    fw.factors.flatMap((f: any) => f.questions.map((q: any) => [q.id, pick(q.answers)])),
  ) as Record<string, number>;
}
/** The answer with the most points: enough of them rate a person High. */
const highest = (answers: any[]) =>
  answers.reduce((best, a, i) => (a.points > answers[best].points ? i : best), 0);

/** A draft with everything done except the relationship block. */
async function draftWithoutRelationship(pick: (answers: any[]) => number = () => 0) {
  await approveRmcp();
  await call(records, '/lists/fic-tfs/upload', {
    form: multipart([
      { name: 'file', value: 'Name\nSomebody Else\n', filename: 'list.csv', type: 'text/csv' },
      { name: 'versionDate', value: '2026-11-26' },
    ]),
  });
  const { body } = await call(app, '/reports', {
    body: {
      subjectId: 'client-1',
      subjectKind: 'individual',
      subjectName: 'Thandi Mokoena',
      reason: 'New client',
    },
  });
  const id = body.report.id as string;
  await call(app, `/reports/${id}`, {
    method: 'PATCH',
    body: {
      answers: await answersFor(pick),
      identity: {
        method: 'manual',
        idType: 'sa-id',
        idNumber: '8001015009087',
        documentSeen: 'Smart ID card',
        photoCompared: true,
        namesMatch: true,
      },
    },
  });
  await call(app, `/reports/${id}/screening`, { body: { name: 'Thandi Mokoena' } });
  await call(app, `/reports/${id}/adverse-media`, {
    body: { action: 'manual', reason: 'Searched two news sites, nothing found' },
  });
  return { id, number: body.report.number as string };
}

const relationship = {
  purpose: 'Retirement planning',
  expectedPayments: 'Monthly debit order from own account',
  expectedValue: 'Under R250 000',
  sourceOfFunds: 'Salary or wages',
};

beforeEach(() => {
  kvStore.clear();
  authUsers.clear();
  capabilities.clear();
  storage.buckets.length = 0;
  storage.objects.clear();
  storage.signed.length = 0;
  storage.failCreateBucket = false;
  storage.failUpload = false;
  storage.failRemove = false;
  storage.meanwhile = () => {};
});

describe('attaching an evidence document', () => {
  it('stores the file privately under the person and requirement and marks a “to do” item done', async () => {
    await approveRmcp();
    const res = await attach('addr');
    expect(res.status).toBe(201);
    const doc = res.body.document;
    expect(doc).toMatchObject({
      name: 'Bank letter (final).pdf',
      contentType: 'application/pdf',
      uploadedBy: 'Key Individual',
    });
    expect(doc.size).toBeGreaterThan(0);
    expect(doc.path).toBe(`client-1/addr/${doc.id}-Bank_letter__final_.pdf`);
    expect(storage.buckets).toEqual([COMPLIANCE_EVIDENCE_BUCKET]);
    expect(storage.objects.get(doc.path)).toEqual({
      bucket: COMPLIANCE_EVIDENCE_BUCKET,
      contentType: 'application/pdf',
    });
    expect(res.body.record.requirements.addr).toMatchObject({
      status: 'done',
      evidence: 'Document on file: Bank letter (final).pdf',
      recordedBy: 'Key Individual',
    });
    expect(res.body.record.requirements.addr.documents).toHaveLength(1);

    // A second file is added beside the first and the bucket is not made twice.
    const second = await attach('addr', { filename: 'page2.png', type: 'image/png' });
    expect(second.body.record.requirements.addr.documents).toHaveLength(2);
    expect(storage.buckets).toHaveLength(1);
  });

  it('leaves the status alone when asked to, and never marks done what a report proves', async () => {
    await approveRmcp();
    const kept = await attach('addr', { fields: { kind: 'individual', markDone: 'false' } });
    expect(kept.body.record.requirements.addr).toMatchObject({ status: 'todo', evidence: '' });
    expect(kept.body.record.requirements.addr.documents).toHaveLength(1);

    const id = await attach('id', { filename: 'ID_front.pdf' });
    expect(id.status).toBe(201);
    expect(id.body.record.requirements.id).toMatchObject({ status: 'todo', evidence: '' });
  });

  it('does not change a status that was already recorded, and recording by hand keeps the files', async () => {
    await approveRmcp();
    await call(app, '/subjects/client-1', {
      method: 'PATCH',
      body: {
        kind: 'individual',
        requirement: { id: 'addr', state: { status: 'waiting', evidence: 'Asked the client' } },
      },
    });
    const res = await attach('addr');
    expect(res.body.record.requirements.addr).toMatchObject({
      status: 'waiting',
      evidence: 'Asked the client',
    });
    const saved = await call(app, '/subjects/client-1', {
      method: 'PATCH',
      body: {
        kind: 'individual',
        requirement: { id: 'addr', state: { status: 'done', evidence: 'Municipal account' } },
      },
    });
    expect(saved.body.record.requirements.addr.documents).toHaveLength(1);
  });

  it('refuses the wrong type, a file over 6 MB, an empty or missing file and an unknown requirement', async () => {
    await approveRmcp();
    const wrong = await attach('addr', { filename: 'notes.txt', type: 'text/plain' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toMatch(/PDF, JPG or PNG/);

    const big = await attach('addr', { value: 'x'.repeat(MAX_EVIDENCE_BYTES + 1) });
    expect(big.status).toBe(413);
    expect(big.body.error).toMatch(/6 MB/);

    expect((await attach('addr', { value: '' })).status).toBe(400);
    expect((await attach('addr', { noFile: true })).status).toBe(400);
    expect((await attach('addr', { fields: {} })).status).toBe(400);
    expect((await attach('no-such-requirement')).status).toBe(404);
    expect((await attach('bad.id')).status).toBe(404);
    expect(storage.objects.size).toBe(0);
    expect(kvStore.get('compliance:subject:client-1')).toBeUndefined();
  });

  it('says so and saves nothing when the bucket cannot be created or the upload fails', async () => {
    await approveRmcp();
    storage.failCreateBucket = true;
    const noBucket = await attach('addr');
    expect(noBucket.status).toBe(500);
    expect(noBucket.body.error).toMatch(/could not be set up/);

    storage.failCreateBucket = false;
    storage.failUpload = true;
    const failed = await attach('addr');
    expect(failed.status).toBe(500);
    expect(failed.body.error).toMatch(/could not be stored/);
    expect(kvStore.get('compliance:subject:client-1')).toBeUndefined();
  });

  it('needs the edit capability, and approval evidence needs an approver', async () => {
    await approveRmcp();
    expect((await attach('addr', { auth: reader() })).status).toBe(403);
    expect((await attach('addr', { auth: asUser('none', 'admin', []) })).status).toBe(403);
    expect((await attach('addr', { auth: asUser('c1', 'client') })).status).toBe(403);
    expect((await attach('approve', { auth: adviser() })).status).toBe(403);
    expect((await attach('approve')).status).toBe(201);
    expect((await attach('addr', { auth: adviser() })).status).toBe(201);
  });

  it('caps how many documents one requirement holds', async () => {
    await approveRmcp();
    for (let i = 0; i < 20; i += 1) expect((await attach('addr')).status).toBe(201);
    const full = await attach('addr');
    expect(full.status).toBe(409);
  });
});

describe('opening an evidence document', () => {
  it('gives a ten-minute signed link to the stored path, to anyone who may view', async () => {
    await approveRmcp();
    const { body } = await attach('addr');
    const res = await call(
      app,
      `/subjects/client-1/requirements/addr/documents/${body.document.id}/url`,
      { auth: reader() },
    );
    expect(res.status).toBe(200);
    expect(res.body.url).toBe(`https://signed.example/${body.document.path}`);
    expect(storage.signed).toEqual([{ path: body.document.path, seconds: 600 }]);

    const refused = await call(
      app,
      `/subjects/client-1/requirements/addr/documents/${body.document.id}/url`,
      { auth: asUser('none', 'admin', []) },
    );
    expect(refused.status).toBe(403);
  });

  it('refuses a document id from another person or another requirement', async () => {
    await approveRmcp();
    const mine = (await attach('addr')).body.document;
    const theirs = (await attach('addr', { subject: 'client-2' })).body.document;
    const url = (subject: string, requirement: string, doc: string) =>
      call(app, `/subjects/${subject}/requirements/${requirement}/documents/${doc}/url`);

    expect((await url('client-1', 'addr', theirs.id)).status).toBe(404);
    expect((await url('client-2', 'addr', mine.id)).status).toBe(404);
    expect((await url('client-1', 'sofdoc', mine.id)).status).toBe(404);
    expect((await url('client-1', 'addr', 'no-such-document')).status).toBe(404);
    expect((await url('nobody', 'addr', mine.id)).status).toBe(404);
    expect(storage.signed).toEqual([]);
  });

  it('will not sign a stored path that sits outside the person’s own folder', async () => {
    await approveRmcp();
    const doc = (await attach('addr')).body.document;
    const record = kvStore.get('compliance:subject:client-1') as any;
    record.requirements.addr.documents[0].path = 'client-2/addr/someone-elses.pdf';
    kvStore.set('compliance:subject:client-1', record);
    const res = await call(app, `/subjects/client-1/requirements/addr/documents/${doc.id}/url`);
    expect(res.status).toBe(404);
    expect(storage.signed).toEqual([]);
  });
});

describe('removing an evidence document', () => {
  const remove = (subject: string, requirement: string, doc: string, auth?: string) =>
    call(app, `/subjects/${subject}/requirements/${requirement}/documents/${doc}`, {
      method: 'DELETE',
      auth,
    });

  it('deletes the stored file and its entry, and reopens an item the file alone had completed', async () => {
    await approveRmcp();
    const doc = (await attach('addr')).body.document;
    const res = await remove('client-1', 'addr', doc.id);
    expect(res.status).toBe(200);
    expect(storage.objects.has(doc.path)).toBe(false);
    expect(res.body.record.requirements.addr.status).toBe('todo');
    expect(res.body.record.requirements.addr.documents ?? []).toEqual([]);
  });

  it('reopens the item when the last of several files goes, whichever completed it', async () => {
    await approveRmcp();
    const first = (await attach('addr')).body.document;
    const second = (await attach('addr')).body.document;
    const afterFirst = await remove('client-1', 'addr', first.id);
    expect(afterFirst.body.record.requirements.addr.status).toBe('done');
    const afterSecond = await remove('client-1', 'addr', second.id);
    expect(afterSecond.body.record.requirements.addr.status).toBe('todo');
    expect(afterSecond.body.record.requirements.addr.evidence).toBe('');
  });

  it('keeps a status that was recorded by hand', async () => {
    await approveRmcp();
    await call(app, '/subjects/client-1', {
      method: 'PATCH',
      body: {
        kind: 'individual',
        requirement: { id: 'addr', state: { status: 'done', evidence: 'Municipal account' } },
      },
    });
    const doc = (await attach('addr')).body.document;
    const res = await remove('client-1', 'addr', doc.id);
    expect(res.body.record.requirements.addr).toMatchObject({
      status: 'done',
      evidence: 'Municipal account',
    });
  });

  it('refuses another person’s or requirement’s document, and anyone who may not edit', async () => {
    await approveRmcp();
    const mine = (await attach('addr')).body.document;
    const theirs = (await attach('addr', { subject: 'client-2' })).body.document;
    expect((await remove('client-1', 'addr', theirs.id)).status).toBe(404);
    expect((await remove('client-1', 'sofdoc', mine.id)).status).toBe(404);
    expect((await remove('client-1', 'addr', mine.id, reader())).status).toBe(403);
    const approval = (await attach('approve')).body.document;
    expect((await remove('client-1', 'approve', approval.id, adviser())).status).toBe(403);
    expect(storage.objects.size).toBe(3);
  });

  it('keeps what was recorded on the person while the file was being deleted', async () => {
    await approveRmcp();
    const doc = (await attach('addr')).body.document;
    const key = 'compliance:subject:client-1';
    storage.meanwhile = () => {
      const record = structuredClone(kvStore.get(key)) as any;
      record.requirements.sofdoc = { status: 'done', evidence: 'Payslip seen' };
      kvStore.set(key, record);
    };
    const res = await remove('client-1', 'addr', doc.id);
    expect(res.status).toBe(200);
    expect(res.body.record.requirements.sofdoc).toMatchObject({ evidence: 'Payslip seen' });
    expect(kvStore.get(key)).toEqual(res.body.record);
  });

  it('keeps the entry when the stored file could not be deleted', async () => {
    await approveRmcp();
    const doc = (await attach('addr')).body.document;
    storage.failRemove = true;
    const res = await remove('client-1', 'addr', doc.id);
    expect(res.status).toBe(500);
    const record = kvStore.get('compliance:subject:client-1') as any;
    expect(record.requirements.addr.documents).toHaveLength(1);
  });
});

describe('safeEvidenceFileName', () => {
  it('keeps only what is safe in a storage path', () => {
    expect(safeEvidenceFileName('../../etc/passwd')).toBe('_.._etc_passwd');
    expect(safeEvidenceFileName('ID front (1).PDF')).toBe('ID_front__1_.PDF');
    expect(safeEvidenceFileName('')).toBe('document');
  });
});

describe('the relationship block of a risk report', () => {
  it('blocks finalising until the purpose and source of funds are recorded', async () => {
    const report = await draftWithoutRelationship();
    const first = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(first.status).toBe(422);
    expect(first.body.error).toMatch(/purpose of the relationship/i);

    await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { relationship: { purpose: 'Retirement planning' } },
    });
    const second = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(second.status).toBe(422);
    expect(second.body.error).toMatch(/source of funds/i);

    // A later patch adds to the block; it does not wipe what was saved before.
    const patched = await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { relationship: { sourceOfFunds: 'Salary or wages' } },
    });
    expect(patched.body.report.relationship).toMatchObject({
      purpose: 'Retirement planning',
      sourceOfFunds: 'Salary or wages',
      sourceOfWealth: '',
    });
    const done = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(done.body.report.status).toBe('finalised');
  });

  it('copies what was recorded to the person’s record and marks the requirements it proves', async () => {
    const report = await draftWithoutRelationship();
    // A file attached earlier survives the requirement being marked by the report.
    await attach('sof', { fields: { kind: 'individual', markDone: 'false' } });
    await call(app, `/reports/${report.id}`, { method: 'PATCH', body: { relationship } });
    await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });

    const { body } = await call(app, '/subjects/client-1?kind=individual');
    expect(body.record).toMatchObject({
      purpose: 'Retirement planning',
      expectedPayments: 'Monthly debit order from own account',
      expectedValue: 'Under R250 000',
    });
    const evidence = `Recorded in ${report.number}`;
    expect(body.record.requirements.purpose).toMatchObject({ status: 'done', evidence });
    expect(body.record.requirements.sof).toMatchObject({ status: 'done', evidence });
    expect(body.record.requirements.sof.documents).toHaveLength(1);
    expect(body.record.requirements.sow).toBeUndefined();
  });

  it('asks for the source of wealth when the rating is High', async () => {
    const report = await draftWithoutRelationship(highest);
    await call(app, `/reports/${report.id}`, { method: 'PATCH', body: { relationship } });
    const blocked = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error).toMatch(/source of wealth/i);

    await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { relationship: { sourceOfWealth: 'Sale of a business in 2019' } },
    });
    const sent = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(sent.body.report.status).toBe('awaiting_approval');
    const { body } = await call(app, '/subjects/client-1?kind=individual');
    expect(body.record.requirements.sow).toMatchObject({
      status: 'done',
      evidence: `Recorded in ${report.number}`,
    });
  });

  it('refuses a relationship block on a finalised report', async () => {
    const report = await draftWithoutRelationship();
    await call(app, `/reports/${report.id}`, { method: 'PATCH', body: { relationship } });
    await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    const late = await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { relationship: { purpose: 'Something else' } },
    });
    expect(late.status).toBe(409);
  });
});

describe('the frozen copy on a finished report', () => {
  it('keeps the requirements, relationship and document names as they stood at sign-off', async () => {
    const report = await draftWithoutRelationship();
    await attach('iddoc', { filename: 'ID_front.pdf' });
    await call(app, `/reports/${report.id}`, { method: 'PATCH', body: { relationship } });
    const done = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    const snapshot = done.body.report.snapshot;
    expect(snapshot.takenAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(snapshot.rmcpVersion).toBe(done.body.report.rmcpVersion);
    expect(snapshot.retentionYears).toBeGreaterThanOrEqual(5);
    expect(snapshot.relationship).toMatchObject(relationship);
    const row = (id: string) => snapshot.requirements.find((r: any) => r.id === id);
    expect(row('id').status).toBe('done');
    expect(row('purpose')).toMatchObject({
      status: 'done',
      evidence: `Recorded in ${report.number}`,
    });
    expect(row('iddoc')).toMatchObject({
      status: 'done',
      evidence: 'Document on file: ID_front.pdf',
    });
    expect(row('iddoc').documents).toEqual([
      { name: 'ID_front.pdf', uploadedAt: expect.any(String) },
    ]);
    // Names only: the stored path stays on the person's record.
    expect(JSON.stringify(snapshot)).not.toContain('client-1/iddoc/');

    // Evidence added afterwards changes the live record, not the report.
    await attach('iddoc', { filename: 'ID_back.pdf' });
    await call(app, '/subjects/client-1', {
      method: 'PATCH',
      body: {
        kind: 'individual',
        requirement: { id: 'tax', state: { status: 'done', evidence: 'Added a year later' } },
      },
    });
    const later = await call(app, `/reports/${report.id}`);
    expect(later.body.report.snapshot).toEqual(snapshot);
  });

  it('is taken again on approval, for the rating the approver gave, and dropped when sent back', async () => {
    const report = await draftWithoutRelationship(highest);
    await call(app, `/reports/${report.id}`, {
      method: 'PATCH',
      body: { relationship: { ...relationship, sourceOfWealth: 'Sale of a business' } },
    });
    const sent = await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    expect(sent.body.report.status).toBe('awaiting_approval');
    const atSignOff = sent.body.report.snapshot;
    expect(atSignOff.requirements.find((r: any) => r.id === 'approve').status).toBe('waiting');

    const back = await call(app, `/reports/${report.id}/send-back`, {
      body: { note: 'Check the address' },
    });
    expect(back.body.report.snapshot).toBeUndefined();

    await call(app, `/reports/${report.id}/finalise`, { method: 'POST' });
    await attach('addr', { filename: 'Proof of address.pdf' });
    const approved = await call(app, `/reports/${report.id}/approve`, {
      body: { note: 'Source of wealth confirmed from the sale agreement' },
    });
    expect(approved.body.report.status).toBe('finalised');
    const atApproval = approved.body.report.snapshot;
    expect(atApproval.requirements.find((r: any) => r.id === 'approve').status).toBe('done');
    expect(atApproval.requirements.find((r: any) => r.id === 'addr').documents).toHaveLength(1);
    expect(approved.body.report.history.at(-1).what).toMatch(/same person who prepared/);
  });
});
