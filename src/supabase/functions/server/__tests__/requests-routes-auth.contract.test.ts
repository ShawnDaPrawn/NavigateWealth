/**
 * requests-routes.ts — every route is admin-only but the health probe.
 *
 * GET /requests/:id used to be public: the client request page read it as a
 * capability link, and it returned the whole internal record (assignees,
 * compliance checklist, audit fields) to anyone holding the id. The page now
 * loads through /form-requests, which returns only the form's questions, so
 * this read is closed like its siblings.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const service = vi.hoisted(() => ({
  getRequestById: vi.fn(async (id: string) => (id === 'req_1' ? { id, status: 'New' } : null)),
}));
vi.mock('../requests-service.ts', () => ({
  RequestsService: class {
    getRequestById = service.getRequestById;
  },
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

import app from '../requests-routes.ts';

beforeEach(() => vi.clearAllMocks());

describe('GET /requests/:id', () => {
  it('refuses a caller with no session, without reading the record', async () => {
    const res = await app.request('/req_1');
    expect(res.status).toBe(401);
    expect(service.getRequestById).not.toHaveBeenCalled();
  });

  it('refuses a signed-in client', async () => {
    const res = await app.request('/req_1', {
      headers: { Authorization: 'Bearer t', 'x-test-role': 'client' },
    });
    expect(res.status).toBe(403);
  });

  it('returns the record to an admin', async () => {
    const res = await app.request('/req_1', { headers: { Authorization: 'Bearer t' } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { id: 'req_1', status: 'New' } });
  });

  it('keeps the health probe public', async () => {
    expect((await app.request('/health')).status).toBe(200);
  });
});
