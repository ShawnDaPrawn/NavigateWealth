/** Profile counts, read failures and authorisation through the real reporting routes. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get, read, respondFor, result, service } from './helpers/reporting-contract.ts';
import { personalProfilePage } from '../repositories/reporting-profiles-repository.ts';

vi.mock('../repositories/reporting-analyses.ts', () => ({
  readDashboardAnalyses: async () => ({ total: 0, published: 0, draft: 0 }),
}));

vi.mock('../repositories/reporting-communications-repository.ts', () => ({
  countCommunicationHistory: async () => 0,
}));

vi.mock('../repositories/reporting-applications-repository.ts', () => ({
  readDashboardApplications: async () => ({
    total: 0,
    recent: 0,
    previous: 0,
    pending: 0,
    approved: 0,
  }),
}));

const answer = respondFor('user_profile:');
const cutoff = '2026-11-13T10:00:00.000Z';
const prior = '2026-11-13T09:59:59.999Z';
function dashboard(total: number, recent: number, legacy: unknown[] = []) {
  answer((q, method) => {
    if (method === 'HEAD') {
      expect(q.get('select')).toBe('key');
      const filter = q.get('or');
      if (!filter) return result(total);
      expect(filter).toContain('value->>createdAt.gte.' + cutoff);
      expect(filter).toContain('value->>created_at.gte.' + cutoff);
      expect(filter).toContain('or(value->>createdAt.is.null,value->>createdAt.eq.)');
      return result(recent);
    }
    expect(q.get('select')).toBe('current:value->createdAt,legacy:value->created_at');
    expect(q.get('or')).toContain('not.match.');
    expect(q.get('limit')).toBe('1000');
    return result(legacy.length, legacy);
  });
}
function types(personal: number, firstKey: string, ...responses: [number, string, string][]) {
  const total = personal + (responses[0]?.[0] ?? 0);
  const filters = ['neq.', 'neq.personal'];
  answer((q, method) => {
    if (method === 'HEAD') return result(total);
    expect(q.get('limit')).toBe('1');
    expect(q.get('order')).toBe('key.asc');
    if (q.get('select') === 'key') {
      expect(q.get('or')).toBe(
        '(value->>accountType.is.null,value->>accountType.eq.,value->>accountType.eq.personal)',
      );
      return result(personal, personal ? [{ key: firstKey }] : []);
    }
    expect(q.get('select')).toBe('key,kind:value->>accountType');
    expect(q.getAll('value->>accountType')).toEqual(filters);
    const [count, kind, key] = responses.shift() ?? [0, '', ''];
    filters.push('neq.' + kind);
    return result(count, count ? [{ key, kind }] : []);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T10:00:00Z'));
  read.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('Reporting profile contract', () => {
  it.each(['/clients', '/dashboard'])(
    'denies a client before reading profiles on %s',
    async (path) => {
      expect((await get(path, 'client')).status).toBe(403);
      expect(read).not.toHaveBeenCalled();
    },
  );
  it.each([0, 1, 1000, 1001, 2137])(
    'retains the full denominator for %i profile keys',
    async (size) => {
      dashboard(size, size ? 1 : 0);
      const response = await get('/dashboard');
      expect(response.status).toBe(200);
      expect((await response.json()).clients).toEqual({
        total: size,
        recent: size ? 1 : 0,
        growth: size > 1 ? (1 / (size - 1)) * 100 : size ? 100 : 0,
      });
      if (size) types(size - 1, 'a', [1, 'business', 'b']);
      else types(0, '');
      const demographics = await get('/clients');
      expect(demographics.status).toBe(200);
      expect(await demographics.json()).toEqual({
        total: size,
        byAccountType: [
          ...(size > 1
            ? [{ type: 'personal', count: size - 1, percentage: ((size - 1) / size) * 100 }]
            : []),
          ...(size ? [{ type: 'business', count: 1, percentage: (1 / size) * 100 }] : []),
        ],
      });
    },
  );
  it('keeps first-key order, custom types and personal defaults across profile facets', async () => {
    types(3, 'b', [2, 'trust', 'a']);
    expect(await service.getClientDemographicsReport()).toEqual({
      total: 5,
      byAccountType: [
        { type: 'trust', count: 2, percentage: 40 },
        { type: 'personal', count: 3, percentage: 60 },
      ],
    });
  });
  it('keeps a personal group between two custom groups and escapes the labels', async () => {
    types(1, 'b', [3, 'trust,(test)', 'a'], [1, 'company', 'c']);
    expect((await service.getClientDemographicsReport()).byAccountType).toEqual([
      { type: 'trust,(test)', count: 2, percentage: 50 },
      { type: 'personal', count: 1, percentage: 25 },
      { type: 'company', count: 1, percentage: 25 },
    ]);
  });
  it('rejects mismatched or missing account groups', async () => {
    for (const rows of [[], [{ key: 'a' }]]) {
      answer((q, method) =>
        method === 'HEAD' ? result(2) : q.get('or') ? result(1, rows) : result(0),
      );
      await expect(service.getClientDemographicsReport()).rejects.toThrow(
        /Incomplete|Inconsistent/,
      );
    }
  });
  it('uses the first nonempty spelling, inclusive cutoff and actual instants for legacy dates', async () => {
    dashboard(7, 2, [
      { current: '2026-11-13T12:00:00+02:00' },
      { legacy: '2026-11-13T11:59:59.999+02:00' },
      { current: 'unknown', legacy: cutoff },
    ]);
    expect((await service.getDashboardReport()).clients).toEqual({
      total: 7,
      recent: 3,
      growth: 75,
    });
  });
  it('uses complete UTC days at midnight and excludes the prior whole second at a fractional boundary', async () => {
    for (const [now, cutoff, exclusion] of [
      ['2026-12-13T00:00:00.000Z', '2026-11-13', ''],
      ['2026-12-13T10:00:00.001Z', '2026-11-13T10:00:00.001Z', '2026-11-13T10:00:00Z'],
    ]) {
      vi.setSystemTime(new Date(now));
      answer((q, method) => {
        if (method !== 'HEAD') return result(0);
        const filter = q.get('or');
        if (!filter) return result(1001);
        for (const field of ['createdAt', 'created_at']) {
          expect(filter).toContain(`value->>${field}.gte.${cutoff},`);
          if (exclusion) expect(filter).toContain(`value->>${field}.neq.${exclusion}`);
        }
        return result(1000);
      });
      expect((await service.getDashboardReport()).clients.recent).toBe(1000);
    }
  });
  it('retains the service projections for growth, retention and personal clients', async () => {
    answer((q) => result(q.get('value->>inactive') === 'eq.true' ? 1 : 2));
    expect(await service.getClientRetentionReport()).toEqual({
      totalClients: 2,
      activeClients: 1,
      retentionRate: 0,
    });
    answer((q) => {
      const select = q.get('select');
      if (select === 'key') return result(2);
      if (select?.startsWith('current:')) return result(0);
      const field = select?.slice('stamp:'.length);
      expect(q.get('order')).toBe(field + '.asc');
      expect(q.get('limit')).toBe('1');
      const first = field === 'value->>createdAt';
      if (q.getAll(field!).some((f) => f.startsWith('gte.'))) {
        expect(q.getAll(field!)).toContain(first ? 'gte.2026-12-01' : 'gte.2027-01-01');
        return result(0);
      }
      return result(1, [{ stamp: first ? prior : '2026-12-01T00:00:00.000Z' }]);
    });
    expect(await service.getClientGrowthReport('month')).toEqual({
      total: 2,
      data: [
        { period: '2026-11', count: 1 },
        { period: '2026-12', count: 1 },
      ],
    });
    answer(() => result(1, [{ userId: 'a', personalInformation: { firstName: 'Test' } }]));
    expect(await service.getPersonalClientsReport()).toEqual([
      expect.objectContaining({ 'Client ID': 'a', 'First Name': 'Test' }),
    ]);
  });

  it('continues exclusively after the last returned key at the server cap', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => ({
      key: 'user_profile:' + String(i).padStart(4, '0'),
      userId: String(i),
    }));
    answer((q) => {
      expect(q.get('order')).toBe('key.asc');
      expect(q.get('limit')).toBe('1000');
      expect(q.get('or')).toContain('value->>accountType.eq.personal');
      if (q.getAll('key').length === 2) return result(1001, rows.slice(0, 1000));
      expect(q.getAll('key')[2]).toBe('gt.user_profile:0999');
      return result(1, rows.slice(1000));
    });
    const first = await personalProfilePage();
    const last = await personalProfilePage(first.nextCursor!);
    expect(last.nextCursor).toBeNull();
    expect([...first.items, ...last.items].map((item) => item.userId)).toEqual(
      rows.map((r) => r.userId),
    );
    await expect(service.getPersonalClientsReport()).rejects.toThrow('requires pagination');
  });
  it.each(['/dashboard', '/clients'])(
    'fails closed for missing counts and read errors on %s',
    async (path) => {
      for (const response of [
        () => Response.json([]),
        () => Response.json({ message: 'backend error' }, { status: 400 }),
      ]) {
        answer(response);
        const res = await get(path);
        expect(res.status).toBe(500);
        expect(await res.json()).not.toHaveProperty('total');
      }
    },
  );
  it('rejects incomplete legacy projections and impossible concurrent counts', async () => {
    answer((_, method) =>
      method === 'HEAD' ? result(1050) : result(1001, [{ current: '2026-11-13' }]),
    );
    await expect(service.getDashboardReport()).rejects.toThrow('Incomplete');
    dashboard(1, 2);
    await expect(service.getDashboardReport()).rejects.toThrow('Inconsistent');
    types(1, 'a', [2, 'trust', 'b'], [3, 'other', 'c']);
    await expect(service.getClientDemographicsReport()).rejects.toThrow('Inconsistent');
  });
});
