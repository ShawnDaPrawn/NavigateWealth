/**
 * The two routes of scheduled campaigns: an admin cancels, and only the
 * scheduled job, with its own token, runs the sends.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const scheduler = vi.hoisted(() => ({
  cancelScheduledCampaign: vi.fn(),
  processScheduledCampaigns: vi.fn(),
}));
vi.mock('../communication-scheduler.ts', () => scheduler);
vi.mock('../communication-service.ts', () => ({ CommunicationService: class {} }));
vi.mock('../communication-repo.ts', () => ({}));
vi.mock('../communication-history-unified.ts', () => ({}));
vi.mock('../email-delivery-log.ts', () => ({}));

const auditRecord = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: auditRecord } }));
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  const requireAdmin = makeRoleGate(['admin'], 'FORBIDDEN_ADMIN');
  return { requireAuth: requireAdmin, requireAdmin };
});
// The real gate asks Postgres to compare the token.
vi.mock('../cron-auth.ts', () => ({
  requireCronAuth: async (
    c: {
      req: { header: (name: string) => string | undefined };
      json: (body: unknown, status: number) => unknown;
    },
    next: () => Promise<void>,
  ) => {
    if (c.req.header('x-nw-cron-auth') !== 'cron-token') return c.json({ error: 'no' }, 401);
    await next();
  },
}));

const app = (await import('../communication-routes.ts')).default;

beforeEach(() => {
  vi.clearAllMocks();
  scheduler.cancelScheduledCampaign.mockResolvedValue({ id: 'cmp-1', status: 'cancelled' });
  scheduler.processScheduledCampaigns.mockResolvedValue({ campaignId: null });
});

describe('POST /cron/process-scheduled', () => {
  it('refuses an admin session', async () => {
    const res = await request(app, '/cron/process-scheduled', {
      as: 'admin',
      method: 'POST',
      body: {},
    });
    expect(res.status).toBe(401);
    expect(scheduler.processScheduledCampaigns).not.toHaveBeenCalled();
  });

  it('runs for the scheduled job', async () => {
    const res = await app.request('/cron/process-scheduled', {
      method: 'POST',
      headers: { 'x-nw-cron-auth': 'cron-token' },
    });
    expect(res.status).toBe(200);
    expect(scheduler.processScheduledCampaigns).toHaveBeenCalledTimes(1);
  });
});

describe('POST /campaigns/:id/cancel', () => {
  const cancel = (as: string) =>
    request(app, '/campaigns/cmp-1/cancel', { as, method: 'POST', body: {} });

  it('cancels and records who did it', async () => {
    expect((await cancel('admin')).status).toBe(200);
    expect(scheduler.cancelScheduledCampaign).toHaveBeenCalledWith('cmp-1');
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'campaign_cancelled', entityId: 'cmp-1' }),
    );
  });

  it('is closed to a client', async () => {
    expect((await cancel('client')).status).toBe(403);
    expect(scheduler.cancelScheduledCampaign).not.toHaveBeenCalled();
  });
});
