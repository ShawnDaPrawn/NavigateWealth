/**
 * admin-audit-service.ts — the audit trail of what staff, agents and
 * scheduled jobs did.
 *
 * Pinned here:
 *   1. WHO is named: the person the request was verified as, not what the call
 *      site passed. Call sites have passed 'system', a hard-coded 'admin' and
 *      an id read from the request body.
 *   2. A service or a scheduled job stays what the call site says it is.
 *   3. The person's name is stored on the entry, from their staff record.
 *   4. `restricted: true` is written through, so the database can hide it.
 *   5. Recording never throws and never fails the action that was recorded.
 *   6. The reads map rows to the response shape the screen already uses.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const ctx = vi.hoisted(() => ({
  current: undefined as
    | undefined
    | {
        requestId: string;
        route?: string;
        actor?: { id: string; role: string; email?: string };
        audited?: boolean;
        restricted?: boolean;
      },
}));
vi.mock('../request-context.ts', () => ({ getRequestContext: () => ctx.current }));

const store = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  insertError: null as Error | null,
  page: { rows: [] as Array<Record<string, unknown>>, total: 0 },
  pageError: null as Error | null,
  pageFilters: [] as Array<Record<string, unknown>>,
  actors: [] as Array<Record<string, unknown>>,
}));
vi.mock('../repositories/admin-audit-repository.ts', () => ({
  insertAuditRow: vi.fn(async (row: Record<string, unknown>) => {
    if (store.insertError) throw store.insertError;
    store.rows.push(row);
  }),
  pageAuditRows: vi.fn(async (filters: Record<string, unknown>) => {
    store.pageFilters.push(filters);
    if (store.pageError) throw store.pageError;
    return store.page;
  }),
  listAuditActors: vi.fn(async () => store.actors),
}));

import { kvStore } from './helpers/contract-harness.ts';
import {
  AdminAuditService,
  resolveActorType,
  toAuditRow,
  __resetAdminAuditNamesForTests,
  type AuditLogInput,
} from '../admin-audit-service.ts';

const THANDI = '237f11af-71d5-4c74-80c1-ff7bd78eb03f';
const RUAN = '81425f43-0000-4000-8000-000000000000';

const input = (over: Partial<AuditLogInput> = {}): AuditLogInput => ({
  actorId: THANDI,
  actorRole: 'super_admin',
  category: 'configuration',
  action: 'article_published',
  summary: 'Article published: Two-pot, one year on',
  entityType: 'article',
  entityId: 'art-1',
  ...over,
});

beforeEach(() => {
  kvStore.clear();
  kvStore.set(`personnel:profile:${THANDI}`, { firstName: 'Thandi', lastName: 'Mokoena' });
  kvStore.set(`personnel:profile:${RUAN}`, { firstName: 'Ruan', lastName: '' });
  ctx.current = undefined;
  store.rows = [];
  store.insertError = null;
  store.page = { rows: [], total: 0 };
  store.pageError = null;
  store.pageFilters = [];
  store.actors = [];
  __resetAdminAuditNamesForTests();
});

afterEach(() => {
  delete (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime;
});

describe('who an entry is attributed to', () => {
  it('names the verified person when the call site passed "system" and a guessed role', async () => {
    ctx.current = { requestId: 'req-1', actor: { id: THANDI, role: 'super_admin' } };
    await AdminAuditService.record(input({ actorId: 'system', actorRole: 'admin' }));
    expect(store.rows[0]).toMatchObject({
      actor_id: THANDI,
      actor_role: 'super_admin',
      actor_type: 'staff',
      actor_name: 'Thandi Mokoena',
    });
  });

  it('does not take the actor from an id the request body supplied', async () => {
    ctx.current = { requestId: 'req-1', actor: { id: RUAN, role: 'admin' } };
    // e.g. `actorId: body.last_edited_by` naming somebody else.
    await AdminAuditService.record(input({ actorId: THANDI, actorRole: 'admin' }));
    expect(store.rows[0]).toMatchObject({ actor_id: RUAN, actor_name: 'Ruan' });
  });

  it('leaves a connected agent as the call site named it, even inside a staff request', async () => {
    ctx.current = { requestId: 'req-1', actor: { id: THANDI, role: 'super_admin' } };
    await AdminAuditService.record(
      input({ actorId: 'connection:822cf81d-f9ba', actorRole: 'service' }),
    );
    expect(store.rows[0]).toMatchObject({
      actor_id: 'connection:822cf81d-f9ba',
      actor_role: 'service',
      actor_type: 'service',
      actor_name: null,
    });
  });

  it('leaves a scheduled job as the call site named it', async () => {
    await AdminAuditService.record(
      input({ actorId: 'compliance-automation', actorRole: 'system' }),
    );
    expect(store.rows[0]).toMatchObject({
      actor_id: 'compliance-automation',
      actor_type: 'system',
      actor_name: null,
    });
  });

  it('uses what the call site passed when there is no verified request', async () => {
    await AdminAuditService.record(input());
    expect(store.rows[0]).toMatchObject({ actor_id: THANDI, actor_role: 'super_admin' });
  });

  it('marks a client so the audit trail can leave the entry out', async () => {
    ctx.current = { requestId: 'req-1', actor: { id: RUAN, role: 'client' } };
    await AdminAuditService.record(input({ actorId: RUAN, actorRole: 'client' }));
    expect(store.rows[0]).toMatchObject({ actor_type: 'client', actor_name: null });
  });

  it('classifies actors', () => {
    expect(resolveActorType(THANDI, 'admin')).toBe('staff');
    expect(resolveActorType(THANDI, 'adviser')).toBe('staff');
    expect(resolveActorType('system', 'admin')).toBe('staff');
    expect(resolveActorType('agent:claude', 'super_admin')).toBe('service');
    expect(resolveActorType('api:key-1', 'admin')).toBe('service');
    expect(resolveActorType('scheduled', 'admin')).toBe('system');
    expect(resolveActorType('goaml-digest-automation', 'system')).toBe('system');
    expect(resolveActorType(THANDI, 'client')).toBe('client');
  });
});

describe("the person's name", () => {
  it('falls back to the email when there is no staff record', async () => {
    const stranger = '99999999-0000-4000-8000-000000000000';
    ctx.current = {
      requestId: 'req-1',
      actor: { id: stranger, role: 'admin', email: 'new.starter@navigatewealth.co' },
    };
    await AdminAuditService.record(input());
    expect(store.rows[0].actor_name).toBe('new.starter@navigatewealth.co');
  });

  it('is null when nothing names the person', async () => {
    await AdminAuditService.record(input({ actorId: 'system', actorRole: 'admin' }));
    expect(store.rows[0].actor_name).toBeNull();
  });

  it('reads the staff record once per person, not once per entry', async () => {
    const kv = await import('../kv_store.tsx');
    vi.mocked(kv.get).mockClear();
    await AdminAuditService.record(input());
    await AdminAuditService.record(input());
    await AdminAuditService.record(input());
    const reads = vi
      .mocked(kv.get)
      .mock.calls.filter(([key]) => key === `personnel:profile:${THANDI}`);
    expect(reads).toHaveLength(1);
  });

  it('still records the entry when the staff record cannot be read', async () => {
    const kv = await import('../kv_store.tsx');
    vi.mocked(kv.get).mockRejectedValueOnce(new Error('kv down'));
    await AdminAuditService.record(input());
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ actor_id: THANDI, actor_name: null });
  });
});

describe('what is stored', () => {
  it('stores the action, the record, the request and when', async () => {
    ctx.current = {
      requestId: 'req-12345678',
      route: 'POST /make-server-91ed8379/publications/articles/art-1/publish',
      actor: { id: THANDI, role: 'super_admin' },
    };
    const row = await toAuditRow(
      input({ severity: 'warning', metadata: { notifySubscribers: true } }),
      new Date('2026-12-11T10:00:00.000Z'),
    );
    expect(row).toEqual({
      occurred_at: '2026-12-11T10:00:00.000Z',
      actor_id: THANDI,
      actor_type: 'staff',
      actor_role: 'super_admin',
      actor_name: 'Thandi Mokoena',
      category: 'configuration',
      action: 'article_published',
      summary: 'Article published: Two-pot, one year on',
      severity: 'warning',
      entity_type: 'article',
      entity_id: 'art-1',
      metadata: { notifySubscribers: true },
      route: 'POST /make-server-91ed8379/publications/articles/art-1/publish',
      request_id: 'req-12345678',
      restricted: false,
    });
  });

  it('defaults to info and to nulls, never to undefined', async () => {
    const row = await toAuditRow(
      { actorId: THANDI, actorRole: 'admin', category: 'system', action: 'x', summary: 'X' },
      new Date(),
    );
    expect(row).toMatchObject({
      severity: 'info',
      entity_type: null,
      entity_id: null,
      metadata: null,
      route: null,
      request_id: null,
      restricted: false,
    });
  });

  it('writes restricted through, and only when asked', async () => {
    await AdminAuditService.record(input({ restricted: true }));
    await AdminAuditService.record(input());
    expect(store.rows.map((row) => row.restricted)).toEqual([true, false]);
  });

  it('is restricted when the request was marked restricted, whatever the call site said', async () => {
    ctx.current = { requestId: 'req-9', restricted: true };
    await AdminAuditService.record(input());
    await AdminAuditService.record(input({ restricted: false }));
    expect(store.rows.map((row) => row.restricted)).toEqual([true, true]);
  });

  it('marks the request as recorded, so the request recorder adds no second entry', async () => {
    ctx.current = { requestId: 'req-9' };
    await AdminAuditService.record(input());
    expect(ctx.current.audited).toBe(true);
  });

  it('clips a runaway summary and drops oversized metadata', async () => {
    const row = await toAuditRow(
      input({ summary: 'x'.repeat(2000), metadata: { blob: 'y'.repeat(30_000) } }),
      new Date(),
    );
    expect(row.summary).toHaveLength(500);
    expect(row.summary.endsWith('…')).toBe(true);
    expect(row.metadata).toMatchObject({ truncated: true });
  });
});

describe('recording never breaks the action', () => {
  it('resolves when the database refuses the entry', async () => {
    store.insertError = new Error('audit insert failed: connection refused');
    const entry = await AdminAuditService.record(input());
    expect(entry).toMatchObject({ action: 'article_published', actorId: THANDI });
    expect(store.rows).toHaveLength(0);
  });

  it('keeps an un-awaited write alive past the response', async () => {
    const waitUntil = vi.fn();
    (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime = { waitUntil };
    const pending = AdminAuditService.record(input());
    expect(waitUntil).toHaveBeenCalledWith(pending);
    await pending;
  });

  it('returns the entry in the shape the routes answer with', async () => {
    const entry = await AdminAuditService.record(input({ severity: 'critical' }));
    expect(entry).toMatchObject({
      actorId: THANDI,
      actorType: 'staff',
      actorName: 'Thandi Mokoena',
      severity: 'critical',
      entityType: 'article',
      entityId: 'art-1',
    });
    expect(typeof entry.timestamp).toBe('string');
  });
});

describe('reading', () => {
  const row = {
    id: 'row-1',
    occurred_at: '2026-12-11T10:00:00.000Z',
    actor_id: THANDI,
    actor_type: 'staff',
    actor_role: 'super_admin',
    actor_name: 'Thandi Mokoena',
    category: 'security',
    action: 'password_reset_by_admin',
    summary: 'Password reset by an admin',
    severity: 'warning',
    entity_type: 'user',
    entity_id: 'client-id',
    metadata: null,
    route: null,
    request_id: 'req-1',
    total_count: 1390,
  };

  it('pages with the filters and maps rows to entries', async () => {
    store.page = { rows: [row], total: 1390 };
    const result = await AdminAuditService.page({
      search: 'reset',
      category: 'security',
      severity: 'warning',
      actorId: THANDI,
      since: '2026-11-01T00:00:00.000Z',
      until: '2026-12-01T00:00:00.000Z',
      limit: 50,
      offset: 100,
    });
    expect(store.pageFilters[0]).toEqual({
      search: 'reset',
      category: 'security',
      severity: 'warning',
      actorId: THANDI,
      entityType: undefined,
      entityId: undefined,
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-12-01T00:00:00.000Z',
      limit: 50,
      offset: 100,
    });
    expect(result.total).toBe(1390);
    expect(result.entries[0]).toEqual({
      id: 'row-1',
      timestamp: '2026-12-11T10:00:00.000Z',
      actorId: THANDI,
      actorType: 'staff',
      actorRole: 'super_admin',
      actorName: 'Thandi Mokoena',
      category: 'security',
      action: 'password_reset_by_admin',
      summary: 'Password reset by an admin',
      severity: 'warning',
      entityType: 'user',
      entityId: 'client-id',
      metadata: undefined,
      route: undefined,
      requestId: 'req-1',
    });
  });

  it('page() throws so the screen can say the log could not be read', async () => {
    store.pageError = new Error('audit page query failed: timeout');
    await expect(AdminAuditService.page()).rejects.toThrow('timeout');
  });

  it('query() answers an empty list instead, for callers that show a short list', async () => {
    store.pageError = new Error('audit page query failed: timeout');
    expect(await AdminAuditService.query({ entityType: 'legal_document' })).toEqual([]);
    store.pageError = null;
    store.page = { rows: [row], total: 1 };
    expect(await AdminAuditService.query({ limit: 25 })).toHaveLength(1);
    expect(store.pageFilters.at(-1)).toMatchObject({ limit: 25, offset: 0 });
  });

  it('lists the people with entries', async () => {
    store.actors = [
      {
        actor_id: THANDI,
        actor_type: 'staff',
        actor_role: 'super_admin',
        actor_name: 'Thandi Mokoena',
        entries: '538',
        last_at: '2026-12-11T10:00:00.000Z',
      },
      {
        actor_id: 'system',
        actor_type: 'staff',
        actor_role: 'admin',
        actor_name: null,
        entries: 626,
        last_at: '2026-11-18T10:00:00.000Z',
      },
    ];
    expect(await AdminAuditService.actors()).toEqual([
      {
        actorId: THANDI,
        actorType: 'staff',
        actorRole: 'super_admin',
        actorName: 'Thandi Mokoena',
        entries: 538,
        lastAt: '2026-12-11T10:00:00.000Z',
      },
      {
        actorId: 'system',
        actorType: 'staff',
        actorRole: 'admin',
        actorName: undefined,
        entries: 626,
        lastAt: '2026-11-18T10:00:00.000Z',
      },
    ]);
  });
});
