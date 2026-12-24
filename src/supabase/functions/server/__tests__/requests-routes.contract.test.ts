/** Staff request management, including access checks and persistence. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request, type RequestOptions } from './helpers/contract-harness.ts';
import { seedAuthUser, supa, USER_ID } from './helpers/auth-routes-harness.ts';
import app from '../requests-routes.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/auth-routes-harness.ts')).makeSupabaseMock(),
);

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  seedAuthUser();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function success(path: string, options: RequestOptions = {}, status = 200) {
  const res = await request(app, path, options);
  expect(res.status).toBe(status);
  const json = await res.json();
  expect(json.success).toBe(true);
  return json;
}

// Use the title-case status and priority of an existing, active template in storage.
function seedTemplate(signOff = false, status = 'Active', defaultPriority = 'High') {
  kvStore.set('requests:template:transfer', {
    id: 'transfer',
    name: 'Transfer',
    status,
    version: 3,
    category: 'Retirement',
    defaultPriority,
    complianceApprovalConfig: { enabled: true, checklistItems: [{ id: 'identity' }] },
    complianceSignOffConfig: { enabled: signOff },
  });
}

const details = {
  templateId: 'transfer',
  clientId: 'client-1',
  requestDetails: { fund: 'Income' },
};

describe('requests access', () => {
  it.each([
    ['GET', '/recent'],
    ['GET', '/templates'],
    ['GET', '/templates/transfer'],
    ['POST', '/templates'],
    ['PUT', '/templates/transfer'],
    ['POST', '/templates/transfer/duplicate'],
    ['DELETE', '/templates/transfer'],
    ['GET', '/'],
    ['POST', '/'],
    ['GET', '/one'],
    ['PUT', '/one'],
    ['DELETE', '/one'],
    ['PATCH', '/one/lifecycle'],
    ['PATCH', '/one/compliance'],
    ['PATCH', '/one/sign-off'],
    ['PATCH', '/one/finalise'],
    ['GET', '/one/audit-log'],
  ])('protects %s %s from both anonymous and client access', async (method, path) => {
    const anon = await request(app, path, { method, auth: false });
    expect(anon.status).toBe(401);
    expect(await anon.json()).toMatchObject({ code: 'AUTH_REQUIRED' });
    seedAuthUser({ role: 'client' });
    const client = await request(app, path, { method });
    expect(client.status).toBe(403);
    expect(await client.json()).toMatchObject({ code: 'FORBIDDEN_ADMIN' });
    expect(kvStore.size).toBe(0);
  });

  it('keeps the health probe public', async () => {
    const res = await request(app, '/health', { auth: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ service: 'requests', status: 'ok' });
  });

  it('limits the internal record to staff and retains its audit log after deletion', async () => {
    seedTemplate();
    const { data: created } = await success(
      '/',
      { method: 'POST', body: { ...details, createdBy: 'ignored' } },
      201,
    );
    expect(created).toMatchObject({
      ...details,
      createdBy: USER_ID,
      templateVersion: 3,
      status: 'New',
      priority: 'High',
      complianceApproval: {
        required: true,
        checklistStatus: [{ itemId: 'identity', completed: false }],
      },
    });
    const path = `/${created.id}`;
    supa.getUser.mockClear();
    expect((await request(app, path, { auth: false })).status).toBe(401);
    const read = await success(path);
    expect(read.data).toEqual(created);
    expect(supa.getUser).toHaveBeenCalled();
    await success(path, { method: 'DELETE' });
    const missing = await request(app, path);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ success: false, error: 'Request not found' });
    expect(await success(`${path}/audit-log`)).toMatchObject({
      count: 2,
      data: expect.arrayContaining([
        expect.objectContaining({ action: 'Created', performedBy: USER_ID }),
        expect.objectContaining({ action: 'Deleted', performedBy: USER_ID }),
      ]),
    });
  });
});

describe('requests validation', () => {
  it.each([
    ['POST', '/templates', { name: '' }, 'name'],
    ['POST', '/templates', { name: 'Review', status: 'enabled' }, 'status'],
    ['POST', '/templates', { name: 'Review', defaultPriority: 'critical' }, 'defaultPriority'],
    ['PUT', '/templates/transfer', { status: false }, 'status'],
    ['PUT', '/templates/transfer', { fields: [{ id: 'q', type: 'text' }] }, 'fields.0.label'],
    ['POST', '/', { templateId: 'transfer' }, 'clientId'],
    ['POST', '/', { ...details, priority: 'critical' }, 'priority'],
    ['PUT', '/one', { priority: 'invalid' }, 'priority'],
    ['PATCH', '/one/lifecycle', { targetStageId: '' }, 'targetStageId'],
    ['PATCH', '/one/sign-off', { outcome: 'invalid' }, 'outcome'],
  ] as const)(
    'reports the invalid field on %s %s before writing',
    async (method, path, body, field) => {
      const res = await request(app, path, { method, body });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        success: false,
        error: 'Validation failed',
        errors: { [field]: [expect.any(String)] },
      });
      expect(kvStore.size).toBe(0);
    },
  );
});

describe('request templates', () => {
  it('reports an unknown template to the staff editor', async () => {
    const res = await request(app, '/templates/missing');
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ success: false, error: 'Template not found' });
  });

  it('creates a draft, duplicates it independently and archives only the original', async () => {
    const { data: draft } = await success(
      '/templates',
      { method: 'POST', body: { name: 'Review', category: 'Risk' } },
      201,
    );
    expect(draft).toMatchObject({ name: 'Review', status: 'Draft', owner: USER_ID, version: 1 });
    const path = `/templates/${draft.id}`;
    const { data: copy } = await success(`${path}/duplicate`, { method: 'POST' }, 201);
    expect(copy.id).not.toBe(draft.id);
    expect(copy).toMatchObject({ name: 'Review (Copy)', category: 'Risk', status: 'Draft' });
    await success(path, { method: 'DELETE' });
    expect((await success(path)).data).toMatchObject({ status: 'Archived' });
    seedTemplate();
    expect(await success('/templates?status=Draft,Active&category=Risk')).toEqual({
      success: true,
      data: [copy],
      count: 1,
    });
  });

  it.each(['active', 'Active'])(
    'opens a request against a template created as %s',
    async (status) => {
      const { data: template } = await success(
        '/templates',
        { method: 'POST', body: { name: 'Review', status, defaultPriority: 'high' } },
        201,
      );
      const { data: created } = await success(
        '/',
        { method: 'POST', body: { ...details, templateId: template.id } },
        201,
      );
      expect(created).toMatchObject({ templateId: template.id, templateVersion: 1, status: 'New' });
      expect(created.priority).toBe('High');
      expect(template.defaultPriority).toBe('High');
      expect(kvStore.get(`requests:template:${template.id}`)).toMatchObject({ status: 'Active' });
      expect((await success('/templates?status=active')).data).toEqual([template]);
    },
  );

  it.each(['draft', 'archived'])(
    'keeps %s templates unavailable until activated',
    async (status) => {
      seedTemplate();
      await success('/templates/transfer', { method: 'PUT', body: { status } });
      const blocked = await request(app, '/', { method: 'POST', body: details });
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toMatchObject({ code: 'INACTIVE_TEMPLATE' });
      expect(kvStore.size).toBe(1);
      await success('/templates/transfer', { method: 'PUT', body: { status: 'active' } });
      await success('/', { method: 'POST', body: details }, 201);
    },
  );

  it('reads an older lowercase status consistently without rewriting the stored template', async () => {
    seedTemplate(false, 'active');
    expect((await success('/templates/transfer')).data).toMatchObject({ status: 'Active' });
    expect(await success('/templates?status=Active')).toMatchObject({
      count: 1,
      data: [{ id: 'transfer', status: 'Active' }],
    });
    await success('/', { method: 'POST', body: details }, 201);
    expect(kvStore.get('requests:template:transfer')).toMatchObject({ status: 'active' });
  });

  it('versions an active template without migrating requests raised against its previous version', async () => {
    seedTemplate();
    const { data: existing } = await success('/', { method: 'POST', body: details }, 201);
    const { data: updated } = await success('/templates/transfer', {
      method: 'PUT',
      body: { createNewVersion: true, name: 'Updated transfer' },
    });
    expect(updated).toMatchObject({
      version: 4,
      previousVersionId: 'transfer',
      name: 'Updated transfer',
    });
    expect(updated.id).not.toBe('transfer');
    expect(updated).not.toHaveProperty('createNewVersion');
    expect((await success('/templates/transfer')).data).toMatchObject({
      status: 'Archived',
      version: 3,
    });
    expect((await success(`/${existing.id}`)).data).toMatchObject({
      templateId: 'transfer',
      templateVersion: 3,
    });
  });
});

describe('request workflow', () => {
  it('round-trips priority overrides when staff create and update a request', async () => {
    seedTemplate();
    const { data: created } = await success(
      '/',
      { method: 'POST', body: { ...details, priority: 'urgent' } },
      201,
    );
    const path = `/${created.id}`;
    const key = `requests:request:${created.id}`;
    expect(created.priority).toBe('Urgent');
    expect(kvStore.get(key)).toMatchObject({ priority: 'Urgent' });
    expect((await success(path)).data.priority).toBe('Urgent');

    const updated = await success(path, { method: 'PUT', body: { priority: 'low' } });
    expect(updated.data.priority).toBe('Low');
    expect(kvStore.get(key)).toMatchObject({ priority: 'Low' });
    expect((await success(path)).data.priority).toBe('Low');
  });

  it('normalizes legacy priorities on read without rewriting the stored records', async () => {
    seedTemplate(false, 'active', 'urgent');
    const templateKey = 'requests:template:transfer';
    const { data: created } = await success('/', { method: 'POST', body: details }, 201);
    expect(created.priority).toBe('Urgent');
    expect(kvStore.get(templateKey)).toMatchObject({ defaultPriority: 'urgent' });

    const key = `requests:request:${created.id}`;
    kvStore.set(key, { ...created, priority: 'high' });
    expect((await success(`/${created.id}`)).data.priority).toBe('High');
    expect(kvStore.get(key)).toMatchObject({ priority: 'high' });
  });

  it('preserves edits and the stage history through completion and attributes each audit event', async () => {
    seedTemplate();
    const { data: created } = await success('/', { method: 'POST', body: details }, 201);
    const path = `/${created.id}`;
    seedAuthUser({ id: 'reviewer' });
    await success(path, { method: 'PUT', body: { requestDetails: { fund: 'Growth' } } });
    const complianceApproval = {
      required: true,
      checklistStatus: [{ itemId: 'identity', completed: true }],
    };
    await success(`${path}/compliance`, { method: 'PATCH', body: { complianceApproval } });
    for (const targetStageId of ['review', 'release']) {
      await success(`${path}/lifecycle`, {
        method: 'PATCH',
        body: { targetStageId, notes: 'Checked' },
      });
    }
    const { data: inProgress } = await success(path);
    expect(inProgress).toMatchObject({
      status: 'In Lifecycle',
      requestDetails: { fund: 'Growth' },
      complianceApproval,
      lifecycle: {
        currentStageId: 'release',
        stageHistory: [{ stageId: 'review', exitedAt: expect.any(String) }, { stageId: 'release' }],
      },
    });
    await success(`${path}/finalise`, { method: 'PATCH' });
    expect((await success(path)).data).toMatchObject({
      status: 'Completed',
      finalised: true,
      finalisedBy: 'reviewer',
    });
    expect((await success(`${path}/audit-log`)).data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'Stage Moved Forward',
          performedBy: 'reviewer',
          details: { targetStageId: 'release', notes: 'Checked' },
        }),
        expect.objectContaining({ action: 'Finalised', performedBy: 'reviewer' }),
      ]),
    );
  });

  it('audits an approval against the reviewer and allows finalisation by another admin', async () => {
    seedTemplate(true);
    const { data } = await success('/', { method: 'POST', body: details }, 201);
    const path = `/${data.id}`;
    seedAuthUser({ id: 'reviewer' });
    await success(`${path}/sign-off`, { method: 'PATCH', body: { outcome: 'approved' } });
    expect((await success(path)).data).toMatchObject({
      finalised: false,
      status: 'In Sign-Off',
      complianceSignOff: { required: true, outcome: 'Approved', approvedBy: 'reviewer' },
    });
    seedAuthUser({ id: 'closer' });
    const { data: done } = await success(`${path}/finalise`, { method: 'PATCH' });
    expect(done).toMatchObject({ status: 'Completed', finalised: true, finalisedBy: 'closer' });
    const { data: audit } = await success(`${path}/audit-log`);
    expect(audit).toContainEqual(
      expect.objectContaining({
        action: 'Compliance Approved',
        performedBy: 'reviewer',
        details: { outcome: 'Approved' },
      }),
    );
    expect(audit).not.toContainEqual(expect.objectContaining({ action: 'Compliance Rejected' }));
  });

  it.each([
    ['rejected', 'Rejected', 'Compliance Rejected'],
    ['deferred', 'Pending', 'Compliance Deferred'],
  ])('audits %s sign-off and blocks finalisation', async (outcome, stored, action) => {
    seedTemplate(true);
    const { data } = await success('/', { method: 'POST', body: details }, 201);
    const path = `/${data.id}`;
    seedAuthUser({ id: 'reviewer' });
    await success(`${path}/sign-off`, { method: 'PATCH', body: { outcome } });
    const blocked = await request(app, `${path}/finalise`, { method: 'PATCH' });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ code: 'COMPLIANCE_APPROVAL_REQUIRED' });
    expect((await success(path)).data).toMatchObject({
      finalised: false,
      status: 'New',
      complianceSignOff: { required: true, outcome: stored },
    });
    const { data: audit } = await success(`${path}/audit-log`);
    expect(audit).toContainEqual(expect.objectContaining({ action, performedBy: 'reviewer' }));
    expect(audit).not.toContainEqual(expect.objectContaining({ action: 'Finalised' }));
  });

  // The old route logged even 'approved' as a rejection. Never retroactively grant it.
  it.each([
    ['approved', 'Pending'],
    ['rejected', 'Rejected'],
    ['deferred', 'Pending'],
  ])('requires fresh sign-off for a historical %s outcome', async (outcome, stored) => {
    seedTemplate(true);
    kvStore.set('requests:request:old', {
      ...details,
      id: 'old',
      complianceSignOff: { required: true, outcome },
    });
    expect((await success('/old')).data).toMatchObject({
      clientId: 'client-1',
      complianceSignOff: { required: true, outcome: stored },
    });
    const blocked = await request(app, '/old/finalise', { method: 'PATCH' });
    expect(blocked.status).toBe(409);
    await success('/old/sign-off', { method: 'PATCH', body: { outcome: 'approved' } });
    await success('/old/finalise', { method: 'PATCH' });
    expect((await success('/old')).data).toMatchObject({ finalised: true, clientId: 'client-1' });
  });

  it('excludes completed and cancelled records before taking the newest active requests', async () => {
    for (const [id, status, day] of [
      ['current', 'On Hold', 2],
      ['older', 'New', 1],
      ['cancelled', 'Cancelled', 3],
      ['done', 'Completed', 4],
    ]) {
      kvStore.set(`requests:request:${id}`, {
        id,
        templateId: 'transfer',
        status,
        createdAt: `2026-01-0${day}T00:00:00Z`,
      });
    }
    expect(await success('/recent?limit=1')).toMatchObject({ count: 1, data: [{ id: 'current' }] });
  });

  it('combines client, assignee, template and comma-separated status filters', async () => {
    const assignee = {
      userId: 'reviewer',
      userName: 'Reviewer',
      role: 'Admin',
      assignedBy: USER_ID,
      assignedAt: '2026-01-01T00:00:00Z',
    };
    const defaults = { ...details, status: 'On Hold', assignees: [assignee] };
    for (const [id, fields] of Object.entries({
      match: {},
      unassigned: { assignees: [] },
      other: { clientId: 'client-2' },
      different: { templateId: 'another' },
      closed: { status: 'Completed' },
    })) {
      kvStore.set(`requests:request:${id}`, { ...defaults, id, ...fields });
    }
    expect(
      await success(
        '/?status=New,On%20Hold&clientId=client-1&assigneeId=reviewer&templateId=transfer',
      ),
    ).toMatchObject({ count: 1, data: [{ id: 'match' }] });
  });
});
