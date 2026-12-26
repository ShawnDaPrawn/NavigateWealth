/** The activity total must never require any message content or recipient data. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get, read, respondFor, result } from './helpers/reporting-contract.ts';

vi.mock('../repositories/reporting-analyses.ts', () => ({
  readDashboardAnalyses: async () => ({ total: 0, published: 0, draft: 0 }),
}));

vi.mock('../repositories/reporting-profiles-repository.ts', () => ({
  readDashboardProfiles: async () => ({ total: 0, recent: 0 }),
}));
vi.mock('../repositories/reporting-applications-repository.ts', () => ({
  readDashboardApplications: async () => ({
    total: 0,
    pending: 0,
    approved: 0,
    recent: 0,
    previous: 0,
  }),
}));

const answer = respondFor('communication_history:');

beforeEach(() => {
  read.mockReset();
});

describe('Reporting communication history', () => {
  it.each([0, 1, 1000, 1001, 2137])(
    'counts %i history records without fetching messages',
    async (total) => {
      answer((q, method) => {
        expect(method).toBe('HEAD');
        expect(q.get('select')).toBe('key');
        expect(q.getAll('key')).toEqual([
          'gte.communication_history:',
          'lt.communication_history:\uffff',
        ]);
        expect(q.get('limit')).toBe('0');
        expect([...q.keys()].sort()).toEqual(['key', 'key', 'limit', 'select']);
        return result(total);
      });
      const response = await get('/dashboard');
      expect(response.status).toBe(200);
      expect((await response.json()).activity).toEqual({ communications: total });
      expect(read).toHaveBeenCalledTimes(1);
    },
  );
  it('denies a client before counting communications', async () => {
    expect((await get('/dashboard', 'client')).status).toBe(403);
    expect(read).not.toHaveBeenCalled();
  });
  it('reports missing counts and read failures as errors, then recovers on retry', async () => {
    for (const fail of [
      () => Response.json([]),
      () => Response.json({ message: 'internal message' }, { status: 400 }),
    ]) {
      answer(fail);
      const response = await get('/dashboard');
      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body).not.toHaveProperty('activity');
      expect(JSON.stringify(body)).not.toContain('internal message');
    }
    answer(() => result(1001));
    const retry = await get('/dashboard');
    expect(retry.status).toBe(200);
    expect((await retry.json()).activity.communications).toBe(1001);
  });
});
