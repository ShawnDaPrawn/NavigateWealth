/**
 * Pages 3 to 5 of the policy summary (design Report-3, -4 and -5): the risk
 * schedules, retirement and investments with beneficiaries and goals, the
 * wills from either system, and where each policy pays on death. The figures
 * are the design's.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});
vi.mock('../../server/stderr-logger.ts', () => {
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() };
  return { logger: quiet, createModuleLogger: () => quiet };
});
const kv = vi.hoisted(() => ({ rows: [] as Array<{ key: string; value: unknown }> }));
vi.mock('../../server/kv_store.tsx', () => ({
  listByPrefix: vi.fn(async (prefix: string) =>
    kv.rows.filter((row) => row.key.startsWith(prefix)),
  ),
}));

import type { PolicySummaryInput, SummaryField } from '../policy-summary-model';
import { buildPolicySummaryDetail, waitingText } from '../policy-summary-detail';
import { buildPolicySummary, PolicyReader, premiumOf } from '../policy-summary-model';
import { renderPolicySummaryPdf } from '../policy-summary-pdf';
import { importantInformation } from '../policy-summary-pdf-detail';
import { builderWill, goalLinksFrom, olderWill, readWills } from '../policy-summary-sources';

/** The product structures as production stores them (2026-12). */
const fields = (spec: string): SummaryField[] =>
  spec
    .trim()
    .split('\n')
    .map((line) => {
      const [id, name, type, keyId] = line.trim().split('|');
      return { id, name, type, ...(keyId ? { keyId } : {}) };
    });
const RISK = fields(`
  rp_1|Policy number|text|
  rp_purpose|Purpose|dropdown|risk_policy_purpose
  inc|Date of Inception|date|risk_date_of_inception
  rp_2|Life Cover|currency|risk_life_cover
  rp_3|Severe Illness|currency|risk_severe_illness
  rp_4|Capital Disability|currency|risk_disability
  rp_5|Temporary ICB|currency|risk_temporary_icb
  picb|Permanent ICB|currency|risk_permanent_icb
  wait|ICB Waiting Period|dropdown|risk_icb_waiting_period
  rp_6|Premium|currency|risk_monthly_premium
  rp_beneficiaries|Beneficiaries|beneficiary_table|
  rp_7|Notes|long_text|`);
const PRE = fields(`
  ret_pre_1|Policy Number|text|
  inc|Date of Inception|date|retirement_date_of_inception
  ret_pre_2|Product Type|dropdown|retirement_product_type
  ret_pre_3|Current Value|currency|retirement_fund_value
  ret_pre_4|Projected Maturity Value|currency|retirement_estimated_maturity_value
  ret_pre_5|Retirement Age|number|retirement_age
  ret_pre_6|Premium|currency|retirement_monthly_contribution
  ret_pre_beneficiaries|Beneficiaries|beneficiary_table|`);
const INV = fields(`
  inv_vol_1|Policy Number|text|
  inc|Date of Inception|date|invest_date_of_inception
  inv_vol_2|Product Type|dropdown|invest_product_type
  inv_vol_3|Current Value|currency|invest_current_value
  inv_vol_6|Premium|currency|invest_monthly_contribution
  ben|Beneficiaries|beneficiary_table|`);

const input = (over: Partial<PolicySummaryInput> = {}): PolicySummaryInput => ({
  client: { name: 'Shawn Francisco', clientNumber: 'NAV-ZA-0001', email: '', adviserName: '' },
  fieldsByCategory: { risk_planning: RISK, retirement_pre: PRE, investments_voluntary: INV },
  policies: [
    {
      id: 'brightrock',
      categoryId: 'risk_planning',
      providerName: 'BrightRock',
      integrationSyncHistory: [
        { publishedAt: '2026-04-01' },
        { publishedAt: '2026-05-15T09:00:00Z' },
      ],
      data: {
        rp_1: '700056377',
        inc: '2026-07-05',
        rp_purpose: 'Personal',
        rp_2: 4988289,
        rp_3: 2851522,
        rp_4: 2851522,
        rp_5: 28515,
        wait: '1 - Month',
        rp_6: 2486,
        rp_beneficiaries: [
          { name: 'Maria Francisco', relationship: 'Spouse', share: 60 },
          { name: 'Noah Francisco', relationship: 'Son', share: 40 },
        ],
        rp_7: 'Cover and premium increase by 6% each July.',
      },
    },
    {
      id: 'hollard',
      categoryId: 'risk_planning',
      providerName: 'Hollard ',
      data: { rp_1: '7445565', inc: '2026-07-05', rp_purpose: 'Personal', rp_2: 500000, rp_6: 312 },
    },
    {
      id: 'oldmutual',
      categoryId: 'risk_planning',
      providerName: 'Old Mutual',
      data: {
        rp_1: '014277831',
        rp_purpose: 'Buy and sell',
        rp_2: 3000000,
        rp_4: 3000000,
        rp_6: 1140,
        rp_beneficiaries: [{ name: 'Co-shareholders', relationship: 'Business', share: 100 }],
      },
    },
    {
      id: 'allangray',
      categoryId: 'retirement_pre',
      providerName: 'Allan Gray',
      data: {
        ret_pre_1: 'AGRA678002',
        ret_pre_2: 'Retirement annuity',
        ret_pre_3: 569366.18,
        ret_pre_4: 4120000,
        ret_pre_5: 65,
        ret_pre_6: 3000,
        ret_pre_beneficiaries: [{ name: 'Maria Francisco', relationship: 'Spouse', share: 100 }],
      },
    },
    {
      id: 'ninetyone',
      categoryId: 'investments_voluntary',
      providerName: 'Ninety One',
      data: {
        inv_vol_1: 'NO-88213',
        inv_vol_2: 'Unit trust',
        inv_vol_3: 184250,
        inv_vol_6: 1500,
        ben: [{ name: 'The estate', relationship: '', share: 100 }],
      },
    },
    {
      id: 'gone',
      categoryId: 'risk_planning',
      providerName: 'Archived Life',
      archived: true,
      data: { rp_2: 9999999 },
    },
  ],
  riskNeeds: null,
  goalLinks: { ninetyone: { name: 'Education fund', status: 'On track' } },
  wills: {
    last: { state: 'Draft, not signed', label: 'Updated', day: '2026-12-02', signed: false },
    living: null,
  },
  asAt: '2026-12-12',
  ...over,
});

describe('policy summary, risk schedules (page 3)', () => {
  it('lists each risk policy with its benefits, beneficiaries and notes, personal first', () => {
    const { schedules } = buildPolicySummaryDetail(input());
    expect(schedules.map((s) => `${s.provider} · ${s.purpose}`)).toEqual([
      'BrightRock · Personal',
      'Hollard · Personal',
      'Old Mutual · Buy and sell',
    ]);
    const [brightrock, hollard, oldMutual] = schedules;
    expect(brightrock.updatedFromProvider).toBe('2026-05-15T09:00:00Z');
    expect(brightrock.benefits).toEqual([
      { label: 'Life cover', amount: 4988289, monthly: false, terms: '' },
      { label: 'Severe illness', amount: 2851522, monthly: false, terms: '' },
      { label: 'Capital disability', amount: 2851522, monthly: false, terms: '' },
      {
        label: 'Income protection, temporary',
        amount: 28515,
        monthly: true,
        terms: '1 month wait',
      },
    ]);
    expect(brightrock.beneficiaries.map((b) => b.share)).toEqual([60, 40]);
    expect(brightrock.notes).toBe('Cover and premium increase by 6% each July.');
    expect(hollard.beneficiaries).toEqual([]);
    expect(hollard.updatedFromProvider).toBe('');
    expect(oldMutual.business).toBe(true);
  });

  it('words a waiting period the way the design does', () => {
    expect(waitingText('1 - Month')).toBe('1 month wait');
    expect(waitingText('3 Months')).toBe('3 months wait');
    expect(waitingText('14 days')).toBe('14 days wait');
    expect(waitingText('Immediate')).toBe('Immediate wait');
    expect(waitingText('')).toBe('');
  });
});

describe('policy summary, retirement and investments (page 4)', () => {
  it('totals the funds and links each investment to its goal', () => {
    const { retirement, investments } = buildPolicySummaryDetail(input());
    expect(retirement.rows[0]).toMatchObject({
      provider: 'Allan Gray',
      product: 'Retirement annuity',
      value: 569366.18,
      contribution: 3000,
      retirementAge: '65',
      projected: 4120000,
    });
    expect(retirement.totals).toEqual({ value: 569366.18, contribution: 3000, projected: 4120000 });
    expect(investments.rows[0].goal).toEqual({ name: 'Education fund', status: 'On track' });
    expect(investments.totals.value).toBe(184250);
  });

  it('shows a guaranteed investment at maturity, and keeps it out of the totals', () => {
    const base = input();
    const { investments } = buildPolicySummaryDetail(
      input({
        fieldsByCategory: {
          ...base.fieldsByCategory,
          investments_guaranteed: fields(`
            g_1|Policy Number|text|invest_guaranteed_policy_number
            g_3|Guaranteed Capital|currency|invest_guaranteed_capital
            g_6|Maturity Value|currency|invest_guaranteed_maturity_value
          `),
        },
        policies: [
          ...base.policies,
          {
            id: 'g',
            categoryId: 'investments_guaranteed',
            providerName: 'Sanlam',
            data: { g_1: 'G1', g_3: 100000, g_6: 200000 },
          },
        ],
      }),
    );
    const guaranteed = investments.rows.find((row) => row.id === 'g');
    expect(guaranteed).toMatchObject({ value: null, maturity: 200000 });
    expect(investments.totals.value).toBe(184250);
  });
});

describe('policy summary, estate (page 5)', () => {
  it('splits each death benefit by share and totals where it goes, as the design does', () => {
    const { estate } = buildPolicySummaryDetail(input());
    expect(
      estate.proceeds.map((row) => [row.policy, row.purpose, row.paidTo, row.share, row.amount]),
    ).toEqual([
      ['BrightRock life cover · 700056377', 'Personal', 'Maria Francisco, spouse', 60, 2992973.4],
      ['BrightRock life cover · 700056377', 'Personal', 'Noah Francisco, son', 40, 1995315.6],
      ['Old Mutual life cover · 014277831', 'Buy and sell', 'Co-shareholders', 100, 3000000],
      ['Allan Gray retirement annuity · AGRA678002', '', 'Maria Francisco, spouse', 100, 569366.18],
      ['Ninety One unit trust · NO-88213', '', 'The estate', 100, 184250],
      // What the summary cannot place goes last.
      ['Hollard life cover · 7445565', 'Personal', 'No beneficiary on record', null, 500000],
    ]);
    expect(estate.totals).toEqual({
      beneficiary: 5557655.18,
      estate: 184250,
      business: 3000000,
      none: 500000,
      all: 9241905.18,
    });
    expect(estate.businessPurposes).toEqual(['Buy and sell']);
    expect(estate.policyCounts).toEqual({ beneficiary: 2, estate: 1, business: 1, none: 1 });
    expect(estate.wills.living).toBeNull();
  });

  it('shows the part no share covers, and splits equally when no shares are given', () => {
    const base = input();
    const policies = base.policies.filter((p) => p.id === 'brightrock' || p.id === 'hollard');
    policies[0] = {
      ...policies[0],
      data: {
        ...policies[0].data,
        rp_beneficiaries: [{ name: 'Maria Francisco', relationship: 'Spouse', share: 70 }],
      },
    };
    policies[1] = {
      ...policies[1],
      data: {
        ...policies[1].data,
        rp_beneficiaries: [
          { name: 'Noah', relationship: 'Son', share: null },
          { name: 'Ava', relationship: 'Daughter', share: null },
        ],
      },
    };
    const { estate } = buildPolicySummaryDetail(input({ policies }));
    expect(estate.proceeds.map((row) => [row.paidTo, row.share, row.amount])).toEqual([
      ['Maria Francisco, spouse', 70, 3491802.3],
      ['Noah, son', 50, 250000],
      ['Ava, daughter', 50, 250000],
      ['No beneficiary on record', 30, 1496486.7],
    ]);
    expect(estate.totals.all).toBe(5488289);
  });

  it('prints the important information with the day the summary is for', () => {
    const text = importantInformation('2026-12-12');
    expect(text).toHaveLength(4);
    expect(text[0]).toBe(
      "This summary shows the policies Navigate Wealth has on record for you on 12 December 2026. It is not a policy contract. Where it differs from a provider's policy schedule, the schedule applies.",
    );
    expect(text[3]).toContain('section 37C of the Pension Funds Act');
  });
});

describe('policy summary sources', () => {
  it('links each investment to its goal, the worst goal when it funds several', () => {
    const links = goalLinksFrom({
      inputs: {
        goals: [
          { id: 'g1', goalName: 'Education fund', linkedInvestmentIds: ['p1', 'p2'] },
          { id: 'g2', goalName: 'House deposit', linkedInvestmentIds: ['p2'] },
          { id: 'g3', goalName: 'No result yet', linkedInvestmentIds: ['p3'] },
        ],
      },
      results: {
        goalResults: [
          { goalId: 'g1', goalStatus: 'overfunded' },
          { goalId: 'g2', goalStatus: 'significant-shortfall' },
        ],
      },
    });
    expect(links).toEqual({
      p1: { name: 'Education fund', status: 'On track' },
      p2: { name: 'House deposit', status: 'Critical' },
    });
    expect(goalLinksFrom(null)).toEqual({});
  });

  it('reads a will builder draft, an issued will, and skips a failed draft', () => {
    expect(
      builderWill([
        { status: 'failed', updated_at: '2026-12-10T08:00:00Z', issued_at: null },
        { status: 'ready', updated_at: '2026-12-02T08:00:00Z', issued_at: null },
      ]),
    ).toEqual({ state: 'Draft, not signed', label: 'Updated', day: '2026-12-02', signed: false });
    expect(
      builderWill([
        { status: 'issued', updated_at: '2026-12-03', issued_at: '2026-12-04T10:00:00Z' },
      ]),
    ).toEqual({ state: 'Issued for signing', label: 'Issued', day: '2026-12-04', signed: false });
    expect(
      builderWill([{ status: 'failed', updated_at: '2026-12-03', issued_at: null }]),
    ).toBeNull();
  });

  it('reads the newest version of an older will record', () => {
    expect(
      olderWill([
        { status: 'draft', version: 1, updatedAt: '2026-01-01' },
        { status: 'signed', version: 2, updatedAt: '2026-03-01', signedAt: '2026-02-28T09:00:00Z' },
      ]),
    ).toEqual({ state: 'Signed', label: 'Signed', day: '2026-02-28', signed: true });
    expect(olderWill([{ status: 'finalized', version: 1, finalizedAt: '2026-05-05' }])).toEqual({
      state: 'Final, not signed',
      label: 'Finalised',
      day: '2026-05-05',
      signed: false,
    });
    expect(olderWill([])).toBeNull();
  });

  it('takes the last will from the will builder first, the living will from the older records', async () => {
    kv.rows = [
      {
        key: 'will:c1:last_will:w1',
        value: { status: 'signed', version: 1, signedAt: '2025-01-01' },
      },
      {
        key: 'will:c1:living_will:w2',
        value: { status: 'draft', version: 1, updatedAt: '2026-06-01' },
      },
      {
        key: 'will:c2:living_will:w3',
        value: { status: 'signed', version: 1, signedAt: '2026-01-01' },
      },
    ];
    const builder = vi.fn(async () => [
      { status: 'ready', updated_at: '2026-12-02T08:00:00Z', issued_at: null },
    ]);
    expect(await readWills('c1', builder)).toEqual({
      last: { state: 'Draft, not signed', label: 'Updated', day: '2026-12-02', signed: false },
      living: { state: 'Draft, not signed', label: 'Updated', day: '2026-06-01', signed: false },
    });
    expect(builder).toHaveBeenCalledWith('c1');

    // No will builder will: the older last will.
    expect((await readWills('c1', async () => [])).last).toEqual({
      state: 'Signed',
      label: 'Signed',
      day: '2025-01-01',
      signed: true,
    });
  });
});

/** The input with one policy's data changed. */
const withData = (id: string, data: Record<string, unknown>) => {
  const base = input();
  return input({
    policies: base.policies.map((policy) =>
      policy.id === id ? { ...policy, data: { ...policy.data, ...data } } : policy,
    ),
  });
};

describe('policy summary, review fixes', () => {
  it('shows a benefit once, as not captured, when its shares add up to more than the whole', () => {
    const { estate } = buildPolicySummaryDetail(
      withData('hollard', {
        rp_beneficiaries: [
          { name: 'Ann', relationship: 'Sister', share: 100 },
          { name: 'Ben', relationship: 'Brother', share: 100 },
        ],
      }),
    );
    const hollard = estate.proceeds.filter((row) => row.policy.startsWith('Hollard'));
    expect(hollard).toEqual([
      expect.objectContaining({
        paidTo: 'Shares on record add up to 200%',
        amount: 500000,
        destination: 'none',
      }),
    ]);
    expect(estate.totals.all).toBe(9241905.18);
  });

  it('reads a will only from a builder row that holds one, else the older record', () => {
    expect(
      builderWill([
        { status: 'needs_adviser', updated_at: '2026-12-10T08:00:00Z', issued_at: null },
        { status: 'ready', updated_at: '2026-12-02T08:00:00Z', issued_at: null },
      ]),
    ).toEqual({
      state: 'Draft, not signed',
      label: 'Updated',
      day: '2026-12-02',
      signed: false,
    });
    for (const status of ['needs_adviser', 'drafting', 'failed']) {
      expect(builderWill([{ status, updated_at: '2026-12-03', issued_at: null }])).toBeNull();
    }
    expect(
      builderWill([{ status: 'held_for_review', updated_at: '2026-12-03', issued_at: null }]),
    ).toEqual({
      state: 'Draft, not signed',
      label: 'Updated',
      day: '2026-12-03',
      signed: false,
    });
  });

  it('lists a fixed annuity under retirement, with its income and never its price as a value', () => {
    const base = input();
    const { retirement } = buildPolicySummaryDetail(
      input({
        fieldsByCategory: {
          ...base.fieldsByCategory,
          retirement_post_fixed: fields(`
            fx_1|Policy Number|text|
            fx_2|Annuity Type|dropdown|post_retirement_fixed_annuity_type
            fx_3|Purchase Price|currency|post_retirement_fixed_annuity_purchase_price
            fx_4|Monthly Income|currency|post_retirement_fixed_annuity_income
            fx_8|Beneficiaries|beneficiary_table|
          `),
        },
        policies: [
          ...base.policies,
          {
            id: 'fixed',
            categoryId: 'retirement_post_fixed',
            providerName: 'Just',
            data: {
              fx_1: 'JA-1',
              fx_2: 'Life annuity',
              fx_3: 1500000,
              fx_4: 9800,
              fx_8: [{ name: 'Maria Francisco', relationship: 'Spouse', share: 100 }],
            },
          },
        ],
      }),
    );
    const fixed = retirement.rows.find((row) => row.id === 'fixed');
    expect(fixed).toMatchObject({
      product: 'Life annuity',
      value: null,
      income: 9800,
      beneficiaries: [expect.objectContaining({ name: 'Maria Francisco' })],
    });
    expect(retirement.totals.value).toBe(569366.18);
  });

  it('carries long notes on to the next page instead of printing them through the footer', () => {
    const notes = Array.from(
      { length: 120 },
      (_, index) => `Clause ${index + 1}: the benefit is paid as the policy wording says.`,
    ).join(' ');
    const data = withData('brightrock', { rp_7: notes });
    const pdf = new TextDecoder('latin1').decode(
      renderPolicySummaryPdf(buildPolicySummary(data), buildPolicySummaryDetail(data)),
    );
    // jsPDF writes each line as "x y Td (text) Tj", y in points from the foot.
    const lines = [...pdf.matchAll(/([\d.]+) ([\d.-]+) Td\s*\(([^)]*Clause[^)]*)\) Tj/g)];
    const footerTop = (20 * 72) / 25.4;
    expect(lines.length).toBeGreaterThan(10);
    for (const [, , y] of lines) expect(Number(y)).toBeGreaterThan(footerTop);
    expect(pdf).toContain('Clause 120:');
  });
});

describe('a group retirement policy', () => {
  const premium = (type: string) =>
    premiumOf(
      new PolicyReader(
        { id: 'g', categoryId: 'eb', data: { own: '7.5', firm: '7.5' } } as never,
        fields(`
          own|Employee Contribution|${type}|eb_retirement_contribution_employee
          firm|Employer Contribution|${type}|eb_retirement_contribution_employer`),
      ),
    );

  it('has no premium when its contributions are percentages of salary', () => {
    expect(premium('percentage')).toBeNull();
    expect(premium('currency')).toBe(15);
  });
});
