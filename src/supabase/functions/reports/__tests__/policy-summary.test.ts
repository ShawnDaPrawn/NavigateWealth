/**
 * The policy summary (design Report-1, Report-2): what it says about a
 * client's policies, worked out from stored records, and the route that
 * makes, keeps and returns it.
 *
 * Run: npx vitest run src/supabase/functions/reports
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MiddlewareHandler } from 'hono';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

vi.mock('../../server/stderr-logger.ts', () => {
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() };
  return { logger: quiet, createModuleLogger: () => quiet };
});
vi.mock('../../server/quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(async () => undefined),
  readErrorBody: vi.fn(async (response: Response) => response.text()),
}));
const audit = vi.hoisted(() => ({ record: vi.fn(async () => ({})) }));
vi.mock('../../server/admin-audit-service.ts', () => ({ AdminAuditService: audit }));
const kv = vi.hoisted(() => ({ store: new Map<string, unknown>() }));
vi.mock('../../server/kv_store.tsx', () => ({
  get: vi.fn(async (key: string) => kv.store.get(key) ?? null),
  set: vi.fn(async (key: string, value: unknown) => {
    kv.store.set(key, value);
  }),
}));

import { DEFAULT_SCHEMAS } from '../../server/default-schemas';
import { buildPolicySummary, type PolicySummaryInput } from '../policy-summary-model';
import { rand, shortDay } from '../policy-summary-pdf';
import { createReportsApp, southAfricanDay } from '../app';

const fields = (categoryId: string) =>
  (DEFAULT_SCHEMAS[categoryId] as { fields: PolicySummaryInput['fieldsByCategory'][string] })
    .fields;

const input = (over: Partial<PolicySummaryInput> = {}): PolicySummaryInput => ({
  client: {
    name: 'Thandi Mokoena',
    clientNumber: 'NAV-ZA-0001',
    email: 'thandi@example.com',
    adviserName: 'Sam Adviser',
  },
  fieldsByCategory: {
    risk_planning: fields('risk_planning'),
    retirement_pre: fields('retirement_pre'),
    investments_voluntary: fields('investments_voluntary'),
  },
  policies: [
    {
      id: 'a',
      categoryId: 'risk_planning',
      providerName: 'BrightRock',
      data: {
        rp_1: '700056377',
        rp_inception: '2026-07-05',
        rp_purpose: 'Personal',
        rp_2: 4988289,
        rp_3: 2851522,
        rp_4: 2851522,
        rp_5: 28515,
        rp_6: 2486,
      },
    },
    {
      id: 'b',
      categoryId: 'risk_planning',
      providerName: 'Hollard',
      data: { rp_1: '7445565', rp_2: '500 000', rp_6: 312 },
    },
    {
      id: 'c',
      categoryId: 'risk_planning',
      providerName: 'Old Mutual',
      data: {
        rp_1: '014277831',
        rp_purpose: 'Buy and sell',
        rp_2: 3000000,
        rp_4: 3000000,
        rp_6: 1140,
      },
    },
    {
      id: 'd',
      categoryId: 'retirement_pre',
      providerName: 'Allan Gray',
      data: {
        ret_pre_1: 'AGRA678002',
        ret_pre_2: 'Retirement annuity',
        ret_pre_3: 569366.18,
        ret_pre_6: 3000,
      },
    },
    {
      id: 'e',
      categoryId: 'investments_voluntary',
      providerName: 'Ninety One',
      data: { inv_vol_1: 'NO-88213', inv_vol_2: 'Unit trust', inv_vol_3: 184250, inv_vol_6: 1500 },
    },
    {
      id: 'gone',
      categoryId: 'risk_planning',
      providerName: 'Archived Life',
      archived: true,
      data: { rp_1: 'X1', rp_2: 9999999, rp_6: 999 },
    },
  ],
  riskNeeds: {
    publishedAt: '2026-11-24T10:00:00Z',
    needs: [
      { riskType: 'life', grossNeed: 6200000 },
      { riskType: 'severeIllness', grossNeed: 2500000 },
      { riskType: 'disability', grossNeed: 3400000 },
      { riskType: 'incomeProtectionTemporary', grossNeed: 32000 },
    ],
  },
  asAt: '2026-12-16',
  ...over,
});

describe('buildPolicySummary', () => {
  it('totals personal cover apart from business cover, and every premium', () => {
    const { overview } = buildPolicySummary(input());
    expect(overview).toEqual({
      policies: 5,
      providers: 5,
      monthlyPremiums: 8438,
      cover: {
        life: 5488289,
        severeIllness: 2851522,
        disability: 2851522,
        incomeProtection: 28515,
      },
      businessCover: 3000000,
      retirementSavings: 569366.18,
      investments: 184250,
    });
  });

  it('lists every policy on record by section, with what it is and what it costs', () => {
    const rows = buildPolicySummary(input()).policies.map((row) => [
      row.section,
      row.provider,
      row.purpose,
      row.product,
      row.policyNumber,
      row.coverOrValue,
      row.premium,
    ]);
    expect(rows).toEqual([
      [
        'Risk planning',
        'BrightRock',
        'Personal',
        'Life, illness, disability, income',
        '700056377',
        { amount: 4988289, kind: 'life' },
        2486,
      ],
      [
        'Risk planning',
        'Hollard',
        '',
        'Life cover',
        '7445565',
        { amount: 500000, kind: 'life' },
        312,
      ],
      [
        'Risk planning',
        'Old Mutual',
        'Buy and sell',
        'Life and disability cover',
        '014277831',
        { amount: 3000000, kind: 'life' },
        1140,
      ],
      [
        'Retirement planning',
        'Allan Gray',
        '',
        'Retirement annuity',
        'AGRA678002',
        { amount: 569366.18, kind: 'value' },
        3000,
      ],
      [
        'Investments',
        'Ninety One',
        '',
        'Unit trust',
        'NO-88213',
        { amount: 184250, kind: 'value' },
        1500,
      ],
    ]);
  });

  it('compares personal cover with the published needs analysis', () => {
    const { risk } = buildPolicySummary(input());
    expect(risk.personal.map((row) => row.provider)).toEqual(['BrightRock', 'Hollard']);
    expect(risk.business.map((row) => row.provider)).toEqual(['Old Mutual']);
    expect(risk.personalTotals.premium).toBe(2798);
    expect(risk.needs).toEqual({
      publishedAt: '2026-11-24T10:00:00Z',
      need: { life: 6200000, severeIllness: 2500000, disability: 3400000, incomeProtection: 32000 },
      difference: {
        life: -711711,
        severeIllness: 351522,
        disability: -548478,
        incomeProtection: -3485,
      },
    });
  });

  it('says nothing about needs when none is published, and leaves out a need it was not given', () => {
    expect(buildPolicySummary(input({ riskNeeds: null })).risk.needs).toBeNull();
    const partial = buildPolicySummary(
      input({
        riskNeeds: { publishedAt: '2026-11-24', needs: [{ riskType: 'life', grossNeed: 1 }] },
      }),
    );
    expect(partial.risk.needs?.need.severeIllness).toBeNull();
    expect(partial.risk.needs?.difference.severeIllness).toBeNull();
  });

  it('reads a value from a retired parent field id when the structure has no field for it', () => {
    const summary = buildPolicySummary(
      input({
        policies: [
          {
            id: 'old',
            categoryId: 'retirement_pre',
            providerName: 'Sanlam',
            data: { ret_pre_1: 'S1', ret_3: '250000' },
          },
        ],
      }),
    );
    expect(summary.overview.retirementSavings).toBe(250000);
  });

  it("adds a group retirement policy's employee and employer contributions together", () => {
    const summary = buildPolicySummary(
      input({
        fieldsByCategory: {
          employee_benefits_retirement: [
            { id: 'eb_1', name: 'Policy Number', type: 'text', keyId: 'eb_policy_number' },
            {
              id: 'eb_2',
              name: 'Employee Contribution',
              type: 'currency',
              keyId: 'eb_retirement_contribution_employee',
            },
            {
              id: 'eb_3',
              name: 'Employer Contribution',
              type: 'currency',
              keyId: 'eb_retirement_contribution_employer',
            },
          ],
        },
        policies: [
          {
            id: 'eb',
            categoryId: 'employee_benefits_retirement',
            providerName: 'Momentum',
            data: { eb_1: 'GRP-1', eb_2: 1000, eb_3: 2000 },
          },
        ],
      }),
    );
    expect(summary.policies[0].premium).toBe(3000);
    expect(summary.overview.monthlyPremiums).toBe(3000);
  });

  it("shows a guaranteed investment at maturity, and leaves it out of today's total", () => {
    const summary = buildPolicySummary(
      input({
        fieldsByCategory: { investments_guaranteed: fields('investments_guaranteed') },
        policies: [
          {
            id: 'g',
            categoryId: 'investments_guaranteed',
            providerName: 'Sanlam',
            data: { inv_gua_1: 'G1', inv_gua_3: 100000, inv_gua_6: 200000 },
          },
        ],
      }),
    );
    expect(summary.overview.investments).toBe(0);
    expect(summary.policies[0].coverOrValue).toEqual({ amount: 200000, kind: 'maturity' });
  });
});

describe('formatting', () => {
  it('prints rand with spaces, and cents only when asked', () => {
    expect(rand(5488289)).toBe('R 5 488 289');
    expect(rand(8438, true)).toBe('R 8 438.00');
    expect(rand(-711711)).toBe('R 711 711');
  });

  it('prints a day the way the design does, and anything else as it is', () => {
    expect(shortDay('2026-07-05')).toBe('05 Jul 2026');
    expect(shortDay('')).toBe('–');
    expect(shortDay('soon')).toBe('soon');
    expect(southAfricanDay(new Date('2026-12-16T22:30:00Z'))).toBe('2026-12-17');
  });
});

describe('POST /reports/policy-summary/:clientId', () => {
  const signedIn: MiddlewareHandler = async (c, next) => {
    c.set('userId' as never, 'admin-1' as never);
    c.set('userRole' as never, 'admin' as never);
    c.set('user' as never, { id: 'admin-1' } as never);
    await next();
  };
  const pass: MiddlewareHandler = async (_c, next) => next();
  const uploads: Array<{ path: string; bytes: Uint8Array }> = [];
  const app = (over: Parameters<typeof createReportsApp>[0] = {}) =>
    createReportsApp({
      guard: signedIn,
      adminGuard: pass,
      clientAccess: async () => null,
      readInput: async () => input(),
      upload: async (path, bytes) => {
        uploads.push({ path, bytes });
      },
      now: () => new Date('2026-12-16T09:00:00Z'),
      ...over,
    });

  beforeEach(() => {
    uploads.length = 0;
    kv.store.clear();
    audit.record.mockClear();
  });

  it('makes the PDF, keeps it in the client documents and records who made it', async () => {
    const res = await app().request('/reports/policy-summary/client-1', { method: 'POST' });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toBe(
      'attachment; filename="Policy_summary_Thandi_Mokoena_2026-12-16.pdf"',
    );
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    // Overview, risk, schedules, retirement and investments, estate.
    expect(new TextDecoder('latin1').decode(bytes)).toContain('Page 5 of 5');

    expect(uploads).toHaveLength(1);
    expect(uploads[0].path).toBe(
      `client-1/${Date.parse('2026-12-16T09:00:00Z')}_Policy_summary_Thandi_Mokoena_2026-12-16.pdf`,
    );
    const id = res.headers.get('X-Document-Id');
    expect(kv.store.get(`document:client-1:${id}`)).toMatchObject({
      userId: 'client-1',
      title: 'Policy summary, values as at 2026-12-16',
      filePath: uploads[0].path,
      fileSize: uploads[0].bytes.byteLength,
      uploadedBy: 'admin-1',
      subcategory: 'Policy summary',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'policy_summary_made',
        entityType: 'client',
        entityId: 'client-1',
      }),
    );
  });

  it('lets the admin page read the file name and the stored copy across origins', async () => {
    const res = await app().request('/reports/policy-summary/client-1', {
      method: 'POST',
      headers: { Origin: 'https://www.navigatewealth.co' },
    });
    const exposed = (res.headers.get('Access-Control-Expose-Headers') ?? '').toLowerCase();
    expect(exposed).toContain('content-disposition');
    expect(exposed).toContain('x-document-id');
  });

  it('refuses a caller who may not see the client, before reading anything', async () => {
    const readInput = vi.fn(async () => input());
    const res = await app({
      readInput,
      clientAccess: async (c) => c.json({ error: 'No access', code: 'FORBIDDEN' }, 403),
    }).request('/reports/policy-summary/client-1', { method: 'POST' });
    expect(res.status).toBe(403);
    expect(readInput).not.toHaveBeenCalled();
    expect(uploads).toHaveLength(0);
  });

  it('answers 404 for no such client and 400 for an id that is not one', async () => {
    const none = await app({ readInput: async () => null }).request(
      '/reports/policy-summary/client-1',
      { method: 'POST' },
    );
    expect(none.status).toBe(404);
    const bad = await app().request('/reports/policy-summary/a%20b', { method: 'POST' });
    expect(bad.status).toBe(400);
  });

  it('keeps nothing and says so when the PDF cannot be stored', async () => {
    const res = await app({
      upload: async () => {
        throw new Error('bucket down');
      },
    }).request('/reports/policy-summary/client-1', { method: 'POST' });
    expect(res.status).toBe(500);
    expect([...kv.store.keys()]).toEqual([]);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('answers where each policy pays on death, for the Estate planning view', async () => {
    const res = await app().request('/reports/proceeds/client-1');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      estate: { totals: { all: number }; proceeds: unknown[]; policyCounts: unknown };
    };
    expect(body.estate.proceeds.length).toBeGreaterThan(0);
    expect(body.estate.totals.all).toBeGreaterThan(0);
    // A read, not an export: nothing kept, nothing audited.
    expect(uploads).toHaveLength(0);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('refuses the proceeds to a caller who may not see the client', async () => {
    const readInput = vi.fn();
    const denied = app({
      clientAccess: async () => new Response('no', { status: 403 }),
      readInput,
    });
    expect((await denied.request('/reports/proceeds/client-1')).status).toBe(403);
    expect(readInput).not.toHaveBeenCalled();
    expect((await app().request('/reports/proceeds/not%20a%20client')).status).toBe(400);
  });

  it('answers the health probe without a session, and nothing else', async () => {
    const open = createReportsApp();
    expect((await open.request('/reports/health')).status).toBe(200);
  });
});
