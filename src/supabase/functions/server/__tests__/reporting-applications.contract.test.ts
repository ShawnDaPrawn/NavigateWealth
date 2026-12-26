/** Exact application totals and both rolling windows through the real dashboard. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get, read, respondFor, result, service } from './helpers/reporting-contract.ts';

vi.mock('../repositories/reporting-analyses.ts', () => ({
  readDashboardAnalyses: async () => ({ total: 0, published: 0, draft: 0 }),
}));

vi.mock('../repositories/reporting-communications-repository.ts', () => ({
  countCommunicationHistory: async () => 0,
}));

vi.mock('../repositories/reporting-profiles-repository.ts', () => ({
  readDashboardProfiles: async () => ({ total: 0, recent: 0 }),
}));

const answer = respondFor('application:');
const cutoff = '2026-11-13T10:00:00.001Z';
const previous = '2026-10-14T10:00:00.001Z';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T10:00:00.001Z'));
  read.mockReset();
});
afterEach(() => vi.useRealTimers());

function summary(total: number, recent: number, prior: number, legacy: unknown[] = []) {
  answer((q, method) => {
    const filter = q.get('or');
    if (method !== 'HEAD') {
      expect(filter).toContain('value->>created_at.not.match.');
      expect(q.get('select')).toBe(
        'key,status:value->>status,primary:value->created_at,fallback:value->createdAt',
      );
      expect(q.get('limit')).toBe('1000');
      return result(legacy.length, legacy);
    }
    expect(q.get('select')).toBe('key');
    const status = q.get('value->>status');
    if (status) {
      expect(['eq.pending', 'eq.approved']).toContain(status);
      return result(status === 'eq.pending' ? Math.max(total - 1, 0) : Math.min(total, 1));
    }
    if (!filter) return result(total);
    expect(filter).toContain('or(value->>created_at.is.null,value->>created_at.eq.)');
    if (filter.includes('.lt.')) {
      expect(filter).toContain('value->>created_at.gte.' + previous);
      expect(filter).toContain('value->>createdAt.gte.' + previous);
      expect(filter).toContain(
        'or(value->>created_at.lt.' + cutoff + ',value->>created_at.eq.2026-11-13T10:00:00Z)',
      );
      return result(prior);
    }
    expect(filter).toContain('value->>created_at.gte.' + cutoff);
    expect(filter).toContain('value->>createdAt.neq.2026-11-13T10:00:00Z');
    return result(recent);
  });
}

describe('Reporting applications', () => {
  it('denies clients before querying applications', async () => {
    expect((await get('/dashboard', 'client')).status).toBe(403);
    expect(read).not.toHaveBeenCalled();
  });
  it.each([0, 1, 1000, 1001, 2137])('counts the last application in %i keys', async (total) => {
    const recent = total ? 1 : 0;
    const older = total - recent;
    summary(total, recent, older ? 1 : 0);
    const response = await get('/dashboard');
    expect(response.status).toBe(200);
    expect((await response.json()).applications).toEqual({
      total,
      pending: older,
      approved: recent,
      recent,
      growth: older ? (recent / older) * 100 : recent * 100,
      recentGrowth: total === 1 ? 100 : 0,
    });
    expect(read).toHaveBeenCalledTimes(6);
  });
  it('uses the first nonempty date, converts offsets, and counts each boundary once', async () => {
    summary(10, 1, 0, [
      { primary: '2026-11-13T12:00:00.001+02:00' },
      { primary: '', fallback: '2026-10-14T12:00:00.001+02:00' },
      { primary: '2026-10-14T12:00:00.000+02:00' },
      { primary: 'unparseable', fallback: cutoff },
    ]);
    expect((await service.getDashboardReport()).applications).toEqual({
      total: 10,
      pending: 9,
      approved: 1,
      recent: 2,
      growth: 25,
      recentGrowth: 100,
    });
  });
  it('keeps undated records and the unknown group when there is no filter', async () => {
    let group = 0;
    answer((q, method) => {
      if (method === 'HEAD') return result(1001);
      expect(q.get('limit')).toBe('1');
      expect(q.get('order')).toBe('key.asc');
      if (q.get('select') === 'key') {
        expect(q.get('or')).toBe(
          '(value->>status.is.null,value->>status.eq.,value->>status.eq.unknown)',
        );
        return result(1, [{ key: 'b' }]);
      }
      expect(q.get('select')).toBe('key,kind:value->>status');
      if (!group++) return result(1000, [{ key: 'a', kind: 'pending' }]);
      expect(q.getAll('value->>status')).toContain('neq.pending');
      return result(1, [{ key: 'c', kind: 'approved' }]);
    });
    expect(await service.getApplicationsReport()).toEqual({
      total: 1001,
      byStatus: [
        { status: 'pending', count: 999, percentage: (999 / 1001) * 100 },
        { status: 'unknown', count: 1, percentage: (1 / 1001) * 100 },
        { status: 'approved', count: 1, percentage: (1 / 1001) * 100 },
      ],
    });
  });
  it('includes exactly the end instant and preserves first-key order across formats', async () => {
    answer((q, method) => {
      if (q.get('limit') === '1000')
        return result(3, [
          { key: 'a', status: 'approved', primary: '2026-11-13T12:00:00.001+02:00' },
          { key: 'b', status: 'before', primary: '2026-11-13T12:00:00+02:00' },
          { key: 'c', status: 'after', fallback: '2026-11-14T02:00:00.001+02:00' },
        ]);
      const filter = q.getAll('or').at(-1);
      expect(filter).toContain('value->>created_at.gte.' + cutoff);
      expect(filter).toContain('value->>createdAt.lt.2026-11-14T00:00:00.001Z');
      if (method === 'HEAD') return result(2);
      if (q.get('select') === 'key') return result(1, [{ key: 'd' }]);
      return result(1, [{ key: 'e', kind: 'approved' }]);
    });
    expect(
      await service.getApplicationsReport({ startDate: cutoff, endDate: '2026-11-14' }),
    ).toEqual({
      total: 3,
      byStatus: [
        { status: 'approved', count: 2, percentage: (2 / 3) * 100 },
        { status: 'unknown', count: 1, percentage: (1 / 3) * 100 },
      ],
    });
  });
  it('preserves the empty result for invalid and inverted ranges', async () => {
    for (const input of [
      { startDate: 'invalid' },
      { endDate: 'invalid' },
      { startDate: cutoff, endDate: previous },
    ]) {
      expect(await service.getApplicationsReport(input)).toEqual({ total: 0, byStatus: [] });
    }
    expect(read).not.toHaveBeenCalled();
  });
  it('rejects missing counts, partial dates and database errors, then retries', async () => {
    for (const bad of [
      () => Response.json([]),
      () => result(1001, [{ key: 'lost' }]),
      () => Response.json({ message: 'error' }, { status: 400 }),
    ]) {
      answer((_, method) => (method === 'HEAD' ? result(0) : bad()));
      expect((await get('/dashboard')).status).toBe(500);
      await expect(service.getApplicationsReport({ startDate: cutoff })).rejects.toThrow();
    }
    summary(2, 2, 1);
    await expect(service.getDashboardReport()).rejects.toThrow('Inconsistent');
    summary(1, 1, 0);
    expect((await get('/dashboard')).status).toBe(200);
  });
});
