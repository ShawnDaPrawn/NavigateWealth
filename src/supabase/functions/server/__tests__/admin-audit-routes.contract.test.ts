/**
 * admin-audit-routes.ts — the audit trail's endpoints.
 *
 * Pinned here:
 *   1. Every data route is admin-only, and there is no route that writes.
 *   2. /log passes search, person, category, severity, record and date filters
 *      to the service, bounded and cleaned, and answers the page with the
 *      total that matches.
 *   3. A value it does not know is ignored rather than refused, so an old
 *      link still opens.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const audit = vi.hoisted(() => ({
  page: vi.fn(),
  actors: vi.fn(),
}));
vi.mock('../admin-audit-service.ts', () => ({
  AdminAuditService: audit,
  AUDIT_CATEGORIES: [
    'client_lifecycle',
    'kv_cleanup',
    'configuration',
    'bulk_operation',
    'security',
    'permissions',
    'communication',
    'compliance',
    'system',
  ],
  AUDIT_SEVERITIES: ['info', 'warning', 'critical'],
}));

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin', 'super_admin'],
    'FORBIDDEN_ADMIN',
  ),
}));

import app from '../admin-audit-routes.ts';
import { routeRegistrations } from './helpers/contract-harness.ts';

const get = (path: string, headers: Record<string, string> = { Authorization: 'Bearer t' }) =>
  app.request(path, { headers });

beforeEach(() => {
  vi.clearAllMocks();
  audit.page.mockResolvedValue({ entries: [], total: 0 });
  audit.actors.mockResolvedValue([]);
});

describe('who may read the audit trail', () => {
  it.each(['/log', '/actors'])('%s needs a signed-in admin', async (path) => {
    expect((await get(path, {})).status).toBe(401);
    expect((await get(path, { Authorization: 'Bearer t', 'x-test-role': 'client' })).status).toBe(
      403,
    );
    expect((await get(path, { Authorization: 'Bearer t', 'x-test-role': 'adviser' })).status).toBe(
      403,
    );
    expect((await get(path)).status).toBe(200);
  });

  it('has no route that writes, edits or deletes an entry', () => {
    const methods = new Set(routeRegistrations(app).map((route) => route.method));
    expect([...methods].filter((method) => method !== 'GET' && method !== 'ALL')).toEqual([]);
  });
});

describe('GET /log', () => {
  it('asks for the first 50 of everything by default', async () => {
    const res = await get('/log');
    expect(audit.page).toHaveBeenCalledWith({
      search: undefined,
      category: undefined,
      severity: undefined,
      actorId: undefined,
      entityType: undefined,
      entityId: undefined,
      since: undefined,
      until: undefined,
      limit: 50,
      offset: 0,
    });
    expect(await res.json()).toEqual({
      success: true,
      count: 0,
      total: 0,
      limit: 50,
      offset: 0,
      entries: [],
    });
  });

  it('passes every filter through', async () => {
    audit.page.mockResolvedValue({ entries: [{ id: 'e1' }], total: 1390 });
    const res = await get(
      '/log?search=%20consent%20&category=security&severity=warning&actor=u1' +
        '&entityType=envelope&entityId=0ec8ed39&from=2026-11-01T00:00:00.000Z' +
        '&to=2026-12-01T00:00:00.000Z&limit=25&offset=75',
    );
    expect(audit.page).toHaveBeenCalledWith({
      search: 'consent',
      category: 'security',
      severity: 'warning',
      actorId: 'u1',
      entityType: 'envelope',
      entityId: '0ec8ed39',
      since: '2026-11-01T00:00:00.000Z',
      until: '2026-12-01T00:00:00.000Z',
      limit: 25,
      offset: 75,
    });
    expect(await res.json()).toMatchObject({ count: 1, total: 1390, limit: 25, offset: 75 });
  });

  it('still accepts the older "since" parameter', async () => {
    await get('/log?since=2026-11-01T00:00:00.000Z');
    expect(audit.page.mock.calls[0][0].since).toBe('2026-11-01T00:00:00.000Z');
  });

  it('ignores values it does not know instead of refusing the request', async () => {
    const res = await get(
      '/log?category=everything&severity=loud&from=yesterday&to=&limit=abc&offset=-3',
    );
    expect(res.status).toBe(200);
    expect(audit.page.mock.calls[0][0]).toMatchObject({
      category: undefined,
      severity: undefined,
      since: undefined,
      until: undefined,
      limit: 50,
      offset: 0,
    });
  });

  it('caps the page size and the length of what it searches for', async () => {
    await get(`/log?limit=100000&search=${'x'.repeat(1000)}`);
    const filters = audit.page.mock.calls[0][0];
    expect(filters.limit).toBe(500);
    expect(filters.search).toHaveLength(200);
  });
});

describe('GET /actors', () => {
  it('lists the people with entries', async () => {
    audit.actors.mockResolvedValue([{ actorId: 'u1', actorName: 'Thandi Mokoena', entries: 3 }]);
    expect(await (await get('/actors')).json()).toEqual({
      success: true,
      actors: [{ actorId: 'u1', actorName: 'Thandi Mokoena', entries: 3 }],
    });
  });
});
