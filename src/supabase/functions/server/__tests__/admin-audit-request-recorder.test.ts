/**
 * The audit trail's request recorder — `recordStaffRequest` in
 * admin-audit-service.ts, called by create-app.ts after every request.
 *
 * About a third of the route files call `AdminAuditService.record`. The rest
 * changed things without a trace, so the audit trail was not a record of what
 * staff did. These tests boot the real app factory with small routers in place
 * of the production ones and send requests through it.
 *
 * Pinned here:
 *   1. A staff write that no handler recorded gets one entry, attributed to
 *      the verified person, named from the path, carrying no body.
 *   2. A handler that recorded its own entry is not recorded twice.
 *   3. Reads, failed requests, clients and unverified callers are not recorded.
 *   4. Write-verb requests that change nothing are not recorded.
 *   5. A router that marks its requests restricted has every entry restricted:
 *      the recorder's, and a handler's own that forgot to say so.
 *   6. Recording cannot fail or delay the request it records.
 *   7. Every file that verifies a token tells the request context who it was.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PREFIX = '/make-server-91ed8379';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(async () => {}),
  recordRuntimeServerIssue: vi.fn(async () => {}),
  readErrorBody: vi.fn(async (response: Response) => response.text()),
  RUNTIME_SERVER_ISSUES_KEY: 'quality_issues:runtime_server',
}));

const store = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  insertError: null as Error | null,
}));
vi.mock('../repositories/admin-audit-repository.ts', () => ({
  insertAuditRow: vi.fn(async (row: Record<string, unknown>) => {
    if (store.insertError) throw store.insertError;
    store.rows.push(row);
  }),
  pageAuditRows: vi.fn(async () => ({ rows: [], total: 0 })),
  listAuditActors: vi.fn(async () => []),
}));

import { kvStore } from './helpers/contract-harness.ts';
import { createApp } from '../create-app.ts';
import { noteRequestActor, noteRestrictedRequest } from '../request-context.ts';
import { AdminAuditService, __resetAdminAuditNamesForTests } from '../admin-audit-service.ts';

const THANDI = '237f11af-71d5-4c74-80c1-ff7bd78eb03f';
const NOTE = '5b0c7a52-1111-4222-8333-444455556666';

/** Stands in for the auth guards: the caller is whoever `x-test-role` says. */
const signIn = async (c: { req: { header: (name: string) => string | undefined } }) => {
  const role = c.req.header('x-test-role');
  if (role) noteRequestActor({ id: THANDI, role, email: 'thandi@example.test' });
};

function buildApp() {
  return createApp({
    mounts: [
      {
        name: 'test',
        register: (app: Hono) => {
          const routes = new Hono();
          routes.use('*', async (c, next) => {
            await signIn(c);
            await next();
          });
          routes.post('/notes', (c) => c.json({ ok: true }, 201));
          routes.get('/notes', (c) => c.json({ notes: [] }));
          routes.patch('/clients/:id/profile', (c) => c.json({ ok: true }));
          routes.put('/task-comments/:id', (c) => c.json({ ok: true }));
          routes.delete('/documents/:id', (c) => c.json({ ok: true }));
          routes.post('/tasks/:id/complete', (c) => c.json({ ok: true }));
          routes.post('/clients/:id/suspend', async (c) => {
            await AdminAuditService.record({
              actorId: 'body-supplied',
              actorRole: 'admin',
              category: 'client_lifecycle',
              action: 'client_suspended',
              summary: 'Client suspended',
              entityType: 'client',
              entityId: c.req.param('id'),
            });
            return c.json({ ok: true });
          });
          routes.post('/notes/invalid', (c) => c.json({ error: 'Bad request' }, 400));
          routes.post('/notes/broken', () => {
            throw new Error('boom');
          });
          // Everything else answers 200, so a test can name any production path.
          routes.on(['POST', 'PUT', 'PATCH', 'DELETE'], '/*', (c) => c.json({ ok: true }));

          const vault = new Hono();
          vault.use('*', async (c, next) => {
            noteRestrictedRequest();
            await signIn(c);
            await next();
          });
          vault.post('/open', (c) => c.json({ ok: true }));
          vault.post('/move', async (c) => {
            // A handler that records without saying the entry is restricted.
            await AdminAuditService.record({
              actorId: THANDI,
              actorRole: 'super_admin',
              category: 'security',
              action: 'vault_moved',
              summary: 'Moved',
            });
            return c.json({ ok: true });
          });

          app.route(`${PREFIX}/vault`, vault);
          app.route(PREFIX, routes);
        },
      },
    ],
  });
}

const send = (app: Hono, method: string, path: string, role: string | null = 'admin') =>
  app.request(`${PREFIX}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(role ? { 'x-test-role': role } : {}),
    },
    body: method === 'GET' ? undefined : JSON.stringify({ idNumber: '8001015009087' }),
  });

/** The recorder does not hold the response for its write; let the write finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  kvStore.clear();
  kvStore.set(`personnel:profile:${THANDI}`, { firstName: 'Thandi', lastName: 'Mokoena' });
  store.rows = [];
  store.insertError = null;
  __resetAdminAuditNamesForTests();
});

describe('a staff write that no handler recorded', () => {
  it('gets one entry, attributed to the verified person and named from the path', async () => {
    const app = buildApp();
    const response = await send(app, 'PATCH', `/clients/${NOTE}/profile`, 'super_admin');
    await settle();

    expect(response.status).toBe(200);
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({
      actor_id: THANDI,
      actor_type: 'staff',
      actor_role: 'super_admin',
      actor_name: 'Thandi Mokoena',
      category: 'activity',
      action: 'request_patch',
      summary: 'Clients: update profile',
      severity: 'info',
      entity_type: 'clients',
      entity_id: NOTE,
      metadata: { status: 200 },
      route: `PATCH ${PREFIX}/clients/${NOTE}/profile`,
      restricted: false,
    });
    expect(store.rows[0].request_id).toBe(response.headers.get('x-request-id'));
  });

  it('never stores anything from the request body', async () => {
    const app = buildApp();
    await send(app, 'POST', '/notes');
    await settle();
    expect(JSON.stringify(store.rows)).not.toContain('8001015009087');
  });

  it.each([
    ['POST', '/notes', 'Notes: add', 'request_post', 'notes'],
    ['POST', `/tasks/${NOTE}/complete`, 'Tasks: complete', 'request_post', 'tasks'],
    ['PUT', `/task-comments/${NOTE}`, 'Task comments: update', 'request_put', 'task-comments'],
    ['DELETE', '/documents/doc_4411', 'Documents: delete', 'request_delete', 'documents'],
  ])('%s %s is "%s"', async (method, path, summary, action, entityType) => {
    const app = buildApp();
    await send(app, method, path);
    await settle();
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ summary, action, entity_type: entityType });
  });

  it('keeps an id that is not a UUID out of the summary and the record id', async () => {
    const app = buildApp();
    await send(app, 'DELETE', '/documents/doc_4411');
    await settle();
    expect(store.rows[0].summary).toBe('Documents: delete');
    expect(store.rows[0].entity_id).toBeNull();
  });
});

describe('what is not recorded', () => {
  it('a handler that wrote its own entry is not recorded a second time', async () => {
    const app = buildApp();
    await send(app, 'POST', `/clients/${NOTE}/suspend`);
    await settle();
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ action: 'client_suspended', actor_id: THANDI });
  });

  it('a read', async () => {
    const app = buildApp();
    await send(app, 'GET', '/notes');
    await settle();
    expect(store.rows).toHaveLength(0);
  });

  it('a request the server refused or that failed', async () => {
    const app = buildApp();
    expect((await send(app, 'POST', '/notes/invalid')).status).toBe(400);
    expect((await send(app, 'POST', '/notes/broken')).status).toBe(500);
    await settle();
    expect(store.rows).toHaveLength(0);
  });

  it('a client', async () => {
    const app = buildApp();
    await send(app, 'POST', '/notes', 'client');
    await settle();
    expect(store.rows).toHaveLength(0);
  });

  it('a caller nobody verified', async () => {
    const app = buildApp();
    await send(app, 'POST', '/notes', null);
    await settle();
    expect(store.rows).toHaveLength(0);
  });

  it.each([
    ['POST', '/ai-intelligence/search-clients'],
    ['POST', '/communication/groups/preview'],
    ['POST', `/form-templates/${NOTE}/preview`],
    ['POST', `/ina/investment/client/${NOTE}/calculate`],
    ['POST', `/fna/tax-planning/client/${NOTE}/auto-populate`],
    ['POST', `/tax-planning-fna/client/${NOTE}/auto-populate`],
    ['POST', '/prefill/resolve'],
    ['POST', '/ai-advisor/chat'],
    ['POST', '/ai-advisor/admin/chat/stream'],
    ['POST', `/tax-agent/sessions/${NOTE}/send`],
    ['POST', '/publications-ai/generate-article'],
    ['POST', `/communication/read/${NOTE}`],
    ['POST', '/esign/me/notifications/read-all'],
    ['POST', '/quality-issues/runtime-client'],
    ['PUT', `/advice-engine/roa/drafts/${NOTE}`],
  ])('%s %s, which changes nothing or is sent by the screen itself', async (method, path) => {
    const app = buildApp();
    expect((await send(app, method, path)).status).toBe(200);
    await settle();
    expect(store.rows).toHaveLength(0);
  });

  // The same words on routes that do store or send something. A word list
  // would have hidden every one of these.
  it.each([
    ['POST', `/fna/retirement/${NOTE}/calculate`],
    ['POST', `/advice-engine/roa/drafts/${NOTE}/generate`],
    ['POST', `/advice-engine/roa/drafts/${NOTE}/validate`],
    ['POST', `/newsletter-studio/campaigns/${NOTE}/test`],
    ['POST', `/esign/envelopes/${NOTE}/materialize-preview`],
    ['POST', `/notes/${NOTE}/summarise`],
    ['POST', '/prefill/apply-audit'],
    ['POST', '/advice-engine/roa/drafts'],
    ['DELETE', `/advice-engine/roa/drafts/${NOTE}`],
    ['DELETE', '/ai-advisor/history'],
    ['POST', `/password-vault/${NOTE}/otp`],
    ['POST', '/reporting/client-overview-pdf'],
  ])('but %s %s is recorded', async (method, path) => {
    const app = buildApp();
    await send(app, method, path);
    await settle();
    expect(store.rows).toHaveLength(1);
  });
});

describe('a router that marks its requests restricted', () => {
  it('has the recorder write a restricted entry', async () => {
    const app = buildApp();
    await send(app, 'POST', '/vault/open', 'super_admin');
    await settle();
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ entity_type: 'vault', restricted: true });
  });

  it('restricts a handler’s own entry that did not say so', async () => {
    const app = buildApp();
    await send(app, 'POST', '/vault/move', 'super_admin');
    await settle();
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ action: 'vault_moved', restricted: true });
  });

  it('does not leak the mark into the next request', async () => {
    const app = buildApp();
    await send(app, 'POST', '/vault/open', 'super_admin');
    await send(app, 'POST', '/notes');
    await settle();
    expect(store.rows.map((row) => row.restricted)).toEqual([true, false]);
  });
});

describe('recording cannot hurt the request', () => {
  it('answers normally when the entry cannot be written', async () => {
    store.insertError = new Error('database unavailable');
    const app = buildApp();
    const response = await send(app, 'POST', '/notes');
    await settle();
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe('every place that verifies a token names the person', () => {
  // The recorder attributes a request to whoever `noteRequestActor` named. A
  // router that checks the token itself and does not call it has writes that
  // are never recorded, silently. Four of the five verifiers were like that.
  const SERVER_DIR = join(process.cwd(), 'src/supabase/functions/server');
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (entry.isDirectory()) {
        return entry.name === '__tests__' ? [] : sources(join(dir, entry.name));
      }
      return /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [];
    });
  const verifiers = sources(SERVER_DIR)
    .map((file) => ({
      file: file.slice(SERVER_DIR.length + 1),
      code: readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''),
    }))
    .filter(({ code }) => /\.auth\.getUser\(/.test(code));

  it('finds the verifiers it is meant to check', () => {
    expect(verifiers.map((verifier) => verifier.file).sort()).toEqual([
      'ai-advisor.ts',
      'ai-intelligence.ts',
      'auth-mw.ts',
      'fna-auth.ts',
      'tasks-digest-routes.ts',
    ]);
  });

  it.each(verifiers)('$file calls noteRequestActor', ({ code }) => {
    expect(code).toMatch(/noteRequestActor\(/);
  });
});
