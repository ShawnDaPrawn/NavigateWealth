// The calculation and prefill endpoints run the same access checks as the
// session routes. Keep the prefill resolver and the investment math real.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { fnaAssignments, resetFnaHarness, seedFnaUser } from './helpers/fna-routes-harness.ts';
import * as kv from '../kv_store.tsx';
import app from '../investment-ina-routes.ts';
import type { INAGoal, INAInputs } from '../investment-ina-calculations.ts';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => 'test' } }));
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeFnaSupabaseMock(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../fna-intake-adviser-resolver.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAdviserResolverMock(),
);

const goal: INAGoal = {
  id: 'tuition',
  goalName: 'Tuition',
  goalAmountToday: 10_000,
  targetYear: 2028,
  useClientRiskProfile: true,
  priorityLevel: 'high',
};
const inputs: INAInputs = {
  goals: [goal],
  longTermInflationRate: 0.06,
  clientRiskProfile: 'growth',
  expectedRealReturns: { growth: 0.1, balanced: 0.05 },
  discretionaryInvestments: [
    {
      id: 'fund',
      productName: 'Unit trust',
      provider: 'Provider A',
      currentValue: 1000,
      monthlyContribution: 0,
      riskCategory: 'balanced',
      isDiscretionary: true,
    },
  ],
};
const prefill = '/client/alice/auto-populate';
const calculate = '/client/alice/calculate';

async function project(...goals: INAGoal[]) {
  const response = await request(app, calculate, { method: 'POST', body: { ...inputs, goals } });
  expect(response.status).toBe(200);
  const { data } = await response.json();
  return data;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
  kvStore.clear();
  resetFnaHarness();
  seedFnaUser('t', { id: 'adviser-1', role: 'adviser' });
  fnaAssignments.set('alice', 'adviser-1');
});

afterEach(() => vi.useRealTimers());

describe('investment analysis access and prefill', () => {
  it.each([prefill, calculate])(
    'checks the assignment for %s before returning client data',
    async (path) => {
      const options = path === calculate ? { method: 'POST', body: inputs } : {};
      const anonymous = await request(app, path, { ...options, auth: false });
      expect(anonymous.status).toBe(401);
      fnaAssignments.set('alice', 'other-adviser');
      const unassigned = await request(app, path, options);
      expect(unassigned.status).toBe(403);
      expect(await unassigned.json()).toMatchObject({ code: 'FORBIDDEN_CLIENT' });
    },
  );

  // The register Policy Details writes. The analysis used to read
  // `policies:{clientId}`, a key nothing writes, so it found no investments.
  it('loads profile data and the investments in the client’s policy register', async () => {
    kvStore.set('user_profile:alice:personal_info', { dateOfBirth: '1990-09-01' });
    kvStore.set('policies:client:alice', [
      {
        id: 'a',
        categoryId: 'investments_voluntary',
        providerName: 'Provider A',
        data: { inv_vol_2: 'Unit Trust', inv_vol_3: 1500.25, inv_vol_6: '50', inv_3: '900' },
      },
      {
        id: 'b',
        categoryId: 'investments_guaranteed',
        providerName: 'Provider B',
        data: { inv_gua_2: 'Fixed Term', inv_gua_3: 500 },
      },
      { id: 'c', categoryId: 'retirement_pre', data: { ret_pre_3: 100_000, ret_pre_6: 2500 } },
      { id: 'd', categoryId: 'investments_voluntary', archived: true, data: { inv_vol_3: 7 } },
      // No value captured yet: listed, so the adviser can see it needs one.
      { id: 'e', categoryId: 'investments_voluntary', data: { inv_vol_1: 'POL-1' } },
      null,
    ]);
    kvStore.set('policies:client:bob', [
      { id: 'x', categoryId: 'investments_voluntary', data: { inv_vol_3: 400 } },
    ]);
    const response = await request(app, prefill);
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data).toMatchObject({
      currentAge: 35,
      goals: [],
      totalDiscretionaryCapitalCurrent: 2000.25,
      totalDiscretionaryMonthlyContributions: 50,
    });
    // The id is the policy's own: the policy tables mark a goal's investments by it.
    expect(data.discretionaryInvestments).toMatchObject([
      {
        id: 'a',
        productName: 'Provider A Unit Trust',
        provider: 'Provider A',
        currentValue: 1500.25,
        monthlyContribution: 50,
      },
      { id: 'b', productName: 'Provider B Fixed Term', currentValue: 500, monthlyContribution: 0 },
      { id: 'e', productName: 'Investment', currentValue: 0, monthlyContribution: 0 },
    ]);
  });

  it('says so when the client’s records cannot be read, instead of finding none', async () => {
    const read = vi.mocked(kv.get).getMockImplementation()!;
    vi.mocked(kv.get).mockImplementation(async (key: string) => {
      if (key === 'policies:client:alice') throw new Error('store unavailable');
      return read(key);
    });
    const response = await request(app, prefill);
    vi.mocked(kv.get).mockImplementation(read);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ success: false });
  });

  it('starts a client with no profile or policies with editable defaults', async () => {
    const response = await request(app, prefill);
    expect(await response.json()).toMatchObject({
      data: {
        clientRiskProfile: 'balanced',
        discretionaryInvestments: [],
        totalDiscretionaryCapitalCurrent: 0,
        totalDiscretionaryMonthlyContributions: 0,
        expectedRealReturns: { balanced: 0.05 },
        longTermInflationRate: 0.06,
      },
    });
  });
});

describe('investment goal projections in today’s money', () => {
  it.each([
    { monthly: 0, capital: 0, gap: 4800, extra: 200 },
    { monthly: 100, capital: 2400, gap: 2400, extra: 100 },
    { monthly: 200, capital: 4800, gap: 0, extra: 0 },
  ])(
    'projects 24 contributions of R$monthly at zero real growth',
    async ({ monthly, capital, gap, extra }) => {
      const response = await request(app, calculate, {
        method: 'POST',
        body: {
          ...inputs,
          expectedRealReturns: { growth: 0 },
          goals: [{ ...goal, goalAmountToday: 4800, currentContributionToGoal: monthly }],
        },
      });
      expect(response.status).toBe(200);
      const { data } = await response.json();
      expect(data.goalResults[0]).toMatchObject({
        projectedCapital: { totalProjectedCapital: capital },
        fundingGap: { gapAmount: gap, hasShortfall: gap > 0 },
        requiredContributions: { requiredAdditionalMonthly: extra },
      });
    },
  );

  it('combines linked investments, recurring contributions and a later lump sum exactly once', async () => {
    const result = await project({
      ...goal,
      linkedInvestmentIds: ['closed', 'fund'],
      currentContributionToGoal: 100,
      expectedLumpSums: [{ id: 'bonus', amount: 500, expectedDate: '2027-06-15' }],
    });
    const [tuition] = result.goalResults;
    const capital = tuition.projectedCapital;
    // R1,000 earns 10% for two years, the R500 bonus for one year. The 24
    // end-of-month deposits earn (1.1 ** (1/12) - 1) for 23 to zero months.
    expect(capital.existingCapital.linkedInvestments).toHaveLength(1);
    expect(capital.existingCapital.totalExistingFutureValue).toBeCloseTo(1210);
    expect(capital.monthlyContributions.futureValueOfContributions).toBeCloseTo(2633.51);
    expect(capital.totalLumpSumFutureValue).toBeCloseTo(550);
    expect(capital.totalProjectedCapital).toBeCloseTo(4393.51);
    expect(tuition.fundingGap.gapAmount).toBeCloseTo(5606.49);
    expect(tuition.requiredContributions.requiredAdditionalMonthly).toBeCloseTo(212.89);
    expect(tuition.requiredContributions.recommendedTotalMonthly).toBeCloseTo(312.89);
    expect(tuition.requiredContributions.alternativeLumpSumToday).toBeCloseTo(4633.46);
    expect(result.recommendations).toMatchObject([
      expect.objectContaining({
        goalId: 'tuition',
        priority: 'high',
        type: 'funding',
        action: expect.stringContaining('R213'),
        impact: expect.stringContaining('R5,606'),
      }),
      expect.objectContaining({ goalId: 'tuition', type: 'suitability' }),
    ]);
  });

  it('uses the goal-specific return and never offsets another goal’s shortfall with surplus capital', async () => {
    const result = await project(
      {
        ...goal,
        goalAmountToday: 1000,
        useClientRiskProfile: false,
        goalSpecificRiskProfile: 'balanced',
        linkedInvestmentIds: ['fund'],
      },
      {
        ...goal,
        id: 'travel',
        goalName: 'Travel',
        goalAmountToday: 1200,
      },
    );
    const [tuition] = result.goalResults;
    expect(tuition).toMatchObject({
      applicableRealReturn: 0.05,
      goalStatus: 'on-track',
      projectedCapital: { totalProjectedCapital: 1102.5 },
      requiredContributions: { requiredAdditionalMonthly: 0, alternativeLumpSumToday: 0 },
    });
    expect(result.portfolioSummary).toMatchObject({
      totalGoals: 2,
      goalsOnTrack: 1,
      goalsOverfunded: 1,
      goalsUnderfunded: 1,
      totalRequiredCapital: 2200,
      totalProjectedCapital: 1102.5,
      totalFundingGap: 1200,
      overallPortfolioHealth: 'critical',
    });
    expect(
      result.recommendations.filter((r: { type: string }) => r.type === 'funding'),
    ).toMatchObject([{ goalId: 'travel' }]);
  });

  it.each([
    [6999, 'significant-shortfall'],
    [7000, 'moderate-shortfall'],
    [8999, 'moderate-shortfall'],
    [9000, 'slight-shortfall'],
    [9999, 'slight-shortfall'],
    [10_000, 'on-track'],
  ])('classifies R%i against a R10,000 target as %s before rounding', async (amount, status) => {
    const result = await project({
      ...goal,
      expectedLumpSums: [{ amount, expectedDate: '2028-06-15' }],
    });
    expect(result.goalResults[0].goalStatus).toBe(status);
    expect(
      result.recommendations.filter((r: { type: string }) => r.type === 'funding'),
    ).toHaveLength(amount === 10_000 ? 0 : 1);
  });

  it.each([2025, 2026])(
    'does not recommend monthly payments for a goal due in %i',
    async (targetYear) => {
      const result = await project({ ...goal, targetYear, currentContributionToGoal: 500 });
      expect(result.goalResults[0]).toMatchObject({
        timeHorizon: { isValidTimeHorizon: false },
        projectedCapital: { totalProjectedCapital: 0 },
        requiredContributions: {
          canMeetGoal: false,
          requiredAdditionalMonthly: 0,
          alternativeLumpSumToday: 10_000,
        },
      });
      expect(result.recommendations[0]).toMatchObject({
        type: 'timeline',
        action: expect.stringContaining('Set a new target date'),
      });
    },
  );
});

describe('investment session history', () => {
  const root = '/client/alice';
  const save = (body: object) => request(app, root + '/save', { method: 'POST', body });
  const get = async (path: string) => {
    const response = await request(app, root + path);
    expect(response.status).toBe(200);
    return (await response.json()).data;
  };

  it('lists drafts and publications by version while showing only the latest published result', async () => {
    expect((await save({ inputs, status: 'invalid' })).status).toBe(400);
    expect(await get('/latest-published')).toBeNull();
    for (const status of ['published', 'published', undefined]) {
      expect((await save({ inputs, results: {}, status })).status).toBe(200);
    }
    const history = await get('/sessions');
    expect(history).toMatchObject([
      { version: 3, status: 'draft' },
      { version: 2, publishedBy: 'adviser-1' },
      { version: 1, status: 'published' },
    ]);
    expect(history[0]).not.toHaveProperty('publishedAt');
    // The list adds the names of its author and publisher; the rest is the same record.
    expect(history[1]).toMatchObject(await get('/latest-published'));
  });

  it('reports invalid return assumptions to the adviser before saving', async () => {
    const response = await request(app, calculate, {
      method: 'POST',
      body: { ...inputs, expectedRealReturns: {} },
    });
    expect(response.status).toBe(400);
    expect((await response.json()).problems.length).toBeGreaterThan(0);
    expect(await get('/sessions')).toEqual([]);
  });
});
