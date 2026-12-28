// @vitest-environment node
/**
 * AI summaries of a client's documents over HTTP: whose summaries each person
 * may see, who may make one, and who may change what it says. The routes, the
 * client access rule and the summary rules are real; the store, the sign-in
 * check and the AI service are stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Context, Next } from 'hono';
import { kvStore, request } from './helpers/contract-harness.ts';

const stub = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return { draft: vi.fn(), audit: vi.fn() };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAuth: makeRoleGate(['client', 'adviser', 'admin', 'super_admin'], 'AUTH'),
    requireSuperAdmin: makeRoleGate(['super_admin'], 'SUPER_ADMIN'),
  };
});
vi.mock('../cron-auth.ts', () => ({
  requireCronAuth: (c: Context, next: Next) =>
    c.req.header('Authorization') === 'Bearer scheduler'
      ? next()
      : c.json({ error: 'Unauthorized' }, 401),
}));
vi.mock('../ai-usage-limit.ts', () => ({ aiUsageLimit: () => (_: Context, next: Next) => next() }));
vi.mock('../fna-intake-adviser-resolver.ts', () => ({
  resolveClientAdviserUserId: async (id: string) => (id === 'client-1' ? 'adviser-1' : 'adviser-2'),
}));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: stub.audit } }));
vi.mock('../client-document-summaries-ai.ts', async (original) => ({
  ...(await original<object>()),
  generateSummaryDraft: stub.draft,
}));

import app from '../client-document-summaries-routes.ts';

type Json = Record<string, any>;
const call = (as: string, method: string, path: string, body?: unknown) => {
  const user = { client: 'client-1', adviser: 'adviser-1' }[as] ?? 'staff-1';
  return request(app, path, { as, user, method, body });
};
const view = async (as: string) => (await (await call(as, 'GET', '/client-1')).json()) as Json;
const make = async (as: string, body: Json = { documentId: 'doc-1' }) =>
  call(as, 'POST', '/client-1/generate', body);
const text = { headline: 'New life cover', summary: 'A policy was issued.' };

beforeEach(() => {
  vi.resetAllMocks();
  stub.draft.mockResolvedValue({
    ...text,
    highlights: ['Cover of R1 000 000'],
    followUps: [],
    documentsAnalysed: ['doc-1'],
    model: 'test-model',
  });
  kvStore.clear();
  kvStore.set('document:client-1:doc-1', {
    id: 'doc-1',
    userId: 'client-1',
    type: 'document',
    title: 'Policy schedule',
    uploadDate: new Date().toISOString(),
    fileName: 'schedule.pdf',
    filePath: 'client-1/schedule.pdf',
  });
});

describe('who sees what', () => {
  it('shows a client their own summaries, and nothing they may not do', async () => {
    expect((await view('client')).batches).toMatchObject([{ documentCount: 1, hasSummary: false }]);
    await make('adviser');
    expect(await view('client')).toMatchObject({
      batches: [{ hasSummary: true }],
      summaries: [text],
      canEdit: false,
      canGenerate: false,
    });
  });

  it('keeps one client’s documents from another, and from another’s adviser', async () => {
    expect((await call('client', 'GET', '/client-2')).status).toBe(403);
    expect((await call('adviser', 'GET', '/client-2')).status).toBe(403);
    expect((await request(app, '/client-1', { auth: false })).status).toBe(401);
    expect(
      (await call('adviser', 'POST', '/client-2/generate', { documentId: 'doc-1' })).status,
    ).toBe(403);
    expect(stub.draft).not.toHaveBeenCalled();
  });

  it('tells each member of staff what they may do', async () => {
    expect(await view('adviser')).toMatchObject({ canEdit: false, canGenerate: true });
    expect(await view('admin')).toMatchObject({ canEdit: false, canGenerate: true });
    expect(await view('super_admin')).toMatchObject({ canEdit: true, canGenerate: true });
  });
});

describe('making a summary', () => {
  it('is for staff, and is done once for the same documents', async () => {
    expect((await make('client')).status).toBe(403);
    expect(await (await make('adviser')).json()).toMatchObject({ created: true, summary: text });
    expect(await (await make('admin')).json()).toMatchObject({ created: false, summary: text });
    expect(stub.draft).toHaveBeenCalledOnce();
  });

  it('is only done again for a super admin', async () => {
    await make('adviser');
    const again = { documentId: 'doc-1', force: true };
    expect((await make('admin', again)).status).toBe(403);
    expect(stub.draft).toHaveBeenCalledOnce();
    expect(await (await make('super_admin', again)).json()).toMatchObject({ created: true });
    expect(stub.draft).toHaveBeenCalledTimes(2);
  });

  it.each([[{}], [{ documentId: 'doc-1', packId: 'pack-1' }]])(
    'needs one document or one pack, not %j',
    async (body) => {
      expect((await make('admin', body)).status).toBe(400);
      expect(stub.draft).not.toHaveBeenCalled();
    },
  );
});

describe('changing a summary', () => {
  const only = async () => (await view('super_admin')).summaries[0] as Json;
  beforeEach(async () => void (await make('adviser')));

  it('keeps what the AI first wrote, and who corrected it', async () => {
    const path = `/client-1/${(await only()).id}`;
    const edit = { headline: 'Life cover replaced' };
    expect((await call('admin', 'PATCH', path, edit)).status).toBe(403);
    expect((await call('super_admin', 'PATCH', path, {})).status).toBe(400);
    expect((await call('super_admin', 'PATCH', path, edit)).status).toBe(200);
    expect(await only()).toMatchObject({
      headline: 'Life cover replaced',
      summary: text.summary,
      originalHeadline: text.headline,
      editedBy: 'staff-1',
    });
    const [entry] = stub.audit.mock.calls[0];
    expect(entry).toMatchObject({ action: 'document_summary_edited', actorId: 'staff-1' });
    expect(JSON.stringify(entry)).not.toContain('Life cover');
  });

  it('removes it for a super admin only, and records that', async () => {
    const path = `/client-1/${(await only()).id}`;
    expect((await call('admin', 'DELETE', path)).status).toBe(403);
    expect((await call('super_admin', 'DELETE', path)).status).toBe(200);
    expect((await view('client')).summaries).toEqual([]);
    expect(stub.audit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ action: 'document_summary_deleted' }),
    );
  });

  it('answers 404 for one that is not there, and records nothing', async () => {
    expect((await call('super_admin', 'PATCH', '/client-1/gone', text)).status).toBe(404);
    expect((await call('super_admin', 'DELETE', '/client-1/gone')).status).toBe(404);
    expect(stub.audit).not.toHaveBeenCalled();
  });
});

describe('the weekly scan', () => {
  const scan = (body: unknown, token = 'scheduler') =>
    app.request('/maintenance/weekly-scan', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('runs for the scheduler only', async () => {
    expect((await scan({ dryRun: false }, 'somebody')).status).toBe(401);
    expect((await scan({ lookbackDays: 0 })).status).toBe(400);
    expect(stub.draft).not.toHaveBeenCalled();
  });

  it('costs nothing unless it is told to write', async () => {
    expect((await scan({})).status).toBe(200);
    expect(stub.draft).not.toHaveBeenCalled();
    expect((await scan({ dryRun: false })).status).toBe(200);
    expect(stub.draft).toHaveBeenCalledOnce();
    expect((await view('client')).summaries).toMatchObject([text]);
  });
});
