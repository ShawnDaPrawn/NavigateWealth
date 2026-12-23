/**
 * client-portal-service.ts — the needs analyses behind the portfolio summary.
 *
 * Which analysis the client sees per planning area, and the score built from
 * them. Split from the contract file, which keeps the money and isolation
 * properties.
 *
 * WHAT IS REAL: everything except KV.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { CLIENT, seedFna } from './helpers/client-portal-seed.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { getPortfolioSummary } = await import('../client-portal-service.ts');

function seedProfile(over: Record<string, unknown> = {}, clientId = CLIENT) {
  kvStore.set(`user_profile:${clientId}:personal_info`, {
    personalInformation: { firstName: 'Thabo', lastName: 'Mokoena', ...over },
  });
}

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
});

describe('financial score', () => {
  it('is zero when no pillar has been assessed', async () => {
    seedProfile();
    expect((await getPortfolioSummary(CLIENT)).clientData.financialScore).toBe(0);
  });

  it.each([
    [1, 17],
    [3, 50],
    [6, 100],
  ])('is %i pillars out of six -> %i', async (pillars, expected) => {
    seedProfile();
    const namespaces = [
      'risk-planning-fna',
      'medical-fna',
      'retirement-fna',
      'investment-ina',
      'tax-planning-fna',
      'estate-planning-fna',
    ];
    for (const ns of namespaces.slice(0, pillars)) seedFna(ns, 'f1', {});
    expect((await getPortfolioSummary(CLIENT)).clientData.financialScore).toBe(expected);
  });

  it('never exceeds one hundred', async () => {
    // Several FNAs per pillar must not inflate the score past full marks.
    seedProfile();
    for (const ns of [
      'risk-planning-fna',
      'medical-fna',
      'retirement-fna',
      'investment-ina',
      'tax-planning-fna',
      'estate-planning-fna',
    ]) {
      seedFna(ns, 'a', {});
      seedFna(ns, 'b', {});
      seedFna(ns, 'c', {});
    }
    expect((await getPortfolioSummary(CLIENT)).clientData.financialScore).toBe(100);
  });
});

describe('picking the latest assessment', () => {
  it('reads risk and retirement from where those modules keep them', async () => {
    // These were read from `risk-planning-fna:client:` and
    // `retirement-fna:client:`. Risk planning never wrote there and retirement
    // stopped, so a client with a published analysis read "Not Yet Assessed".
    seedProfile();
    seedFna('risk-planning-fna', 'r1', { results: { deathCover: 5_000_000 } });
    seedFna('retirement-fna', 't1', { results: { currentValue: 750_000 } });
    const { financialOverview } = await getPortfolioSummary(CLIENT);
    expect(financialOverview.risk).toMatchObject({ deathCover: 5_000_000, status: 'on-track' });
    expect(financialOverview.retirement).toMatchObject({
      currentValue: 750_000,
      status: 'on-track',
    });
  });

  it('reads cover from the record risk planning writes', async () => {
    // The risk route stores `inputData` and `calculations`, never `results`
    // or `inputs`. Read only those, a published analysis showed no cover.
    seedProfile();
    seedFna('risk-planning-fna', 'r2', {
      inputData: { existingCover: { life: { personal: 1, group: 2 } } },
      calculations: {
        life: { existingCover: { personal: 2_000_000, group: 1_500_000, total: 3_500_000 } },
        disability: { existingCover: { personal: 800_000, group: 400_000, total: 1_200_000 } },
        severeIllness: { existingCover: { personal: 300_000, group: 0, total: 300_000 } },
      },
    });
    const { financialOverview } = await getPortfolioSummary(CLIENT);
    expect(financialOverview.risk).toMatchObject({
      deathCover: 3_500_000,
      disabilityCover: 1_200_000,
      criticalIllnessCover: 300_000,
      status: 'on-track',
    });
  });

  it('falls back to the cover entered when a risk record has no calculations', async () => {
    seedProfile();
    seedFna('risk-planning-fna', 'r3', {
      inputData: {
        existingCover: {
          life: { personal: 1_000_000, group: 500_000 },
          disability: { personal: '250000', group: 0 },
          severeIllness: { personal: 100_000 },
        },
      },
    });
    const { financialOverview } = await getPortfolioSummary(CLIENT);
    expect(financialOverview.risk).toMatchObject({
      deathCover: 1_500_000,
      disabilityCover: 250_000,
      criticalIllnessCover: 100_000,
    });
  });

  it('ignores the retired namespaces', async () => {
    seedProfile();
    kvStore.set(`retirement-fna:client:${CLIENT}:v1`, {
      id: 'v1',
      status: 'published',
      results: { currentValue: 123 },
    });
    expect((await getPortfolioSummary(CLIENT)).financialOverview.retirement.status).toBe(
      'not-assessed',
    );
  });

  it('reads new-style medical analyses', async () => {
    seedProfile();
    seedFna('medical-fna', 'v1', { inputs: { schemeName: 'Scheme A' } });
    expect((await getPortfolioSummary(CLIENT)).financialOverview.medicalAid).toMatchObject({
      scheme: 'Scheme A',
      status: 'on-track',
    });
  });

  it('uses the most recently published analysis, not the first found', async () => {
    // The dashboard shows one figure per pillar; showing a superseded
    // assessment means advising off stale numbers.
    seedProfile();
    seedFna('investment-ina', 'old', {
      updatedAt: '2020-01-01T00:00:00.000Z',
      results: { totalValue: 100 },
    });
    seedFna('investment-ina', 'new', {
      updatedAt: '2026-06-01T00:00:00.000Z',
      results: { totalValue: 900_000 },
    });
    expect((await getPortfolioSummary(CLIENT)).financialOverview.investment.totalValue).toBe(
      900_000,
    );
  });

  it('never shows a draft, even one newer than the published analysis', async () => {
    // A draft is the adviser's working copy. The client sees what was published.
    seedProfile();
    seedFna('investment-ina', 'pub', {
      updatedAt: '2026-01-01T00:00:00.000Z',
      results: { totalValue: 500_000 },
    });
    seedFna('investment-ina', 'wip', {
      status: 'draft',
      updatedAt: '2026-09-01T00:00:00.000Z',
      results: { totalValue: 1 },
    });
    expect((await getPortfolioSummary(CLIENT)).financialOverview.investment.totalValue).toBe(
      500_000,
    );
  });

  it.each([
    ['published', 'on-track', 'Assessment Complete'],
    ['draft', 'not-assessed', 'Not Yet Assessed'],
    ['in_progress', 'not-assessed', 'Not Yet Assessed'],
  ])('maps a %s assessment to %s', async (status, expected, statusText) => {
    seedProfile();
    seedFna('retirement-fna', 'f1', { status });
    expect((await getPortfolioSummary(CLIENT)).financialOverview.retirement).toMatchObject({
      status: expected,
      statusText,
    });
  });

  it('reports an unassessed pillar as not-assessed', async () => {
    seedProfile();
    expect((await getPortfolioSummary(CLIENT)).financialOverview.retirement).toMatchObject({
      status: 'not-assessed',
      statusText: 'Not Yet Assessed',
    });
  });

  it('schedules the next review a year after the last assessment', async () => {
    seedProfile();
    seedFna('retirement-fna', 'f1', { updatedAt: '2026-03-15T00:00:00.000Z' });
    expect((await getPortfolioSummary(CLIENT)).financialOverview.retirement.nextReview).toBe(
      '2027-03-15',
    );
  });
});

describe('portal insights use only recorded facts', () => {
  it('does not invent missing dates, targets, filing information or estate gaps', async () => {
    seedProfile();
    seedFna('retirement-fna', 'r', { results: { currentValue: 300000 } });
    const { financialOverview: f } = await getPortfolioSummary(CLIENT);
    expect(f.retirement).toMatchObject({ progressToGoal: null, projectedValue: null });
    expect(f.retirement.deductionRoom).toBeUndefined();
    expect(f.tax.returnStatus).toBe('unknown');
    expect(f.estate.willStatus).toBe('unknown');
    expect(f.risk.nextReview).toBe('');
  });
  it('distinguishes a dated risk assessment from a scheduled review', async () => {
    seedProfile();
    seedFna('risk-planning-fna', 'r', { updatedAt: '2026-01-01T00:00:00Z' });
    expect((await getPortfolioSummary(CLIENT)).financialOverview.risk.nextReview).toBe('');
    seedFna('risk-planning-fna', 'r2', {
      updatedAt: '2026-09-01T00:00:00Z',
      nextReviewDate: '2027-03-01',
    });
    expect((await getPortfolioSummary(CLIENT)).financialOverview.risk.nextReview).toBe(
      '2027-03-01',
    );
  });
  it('does not compare a current balance with a future target without a projection', async () => {
    seedProfile();
    seedFna('retirement-fna', 'r', { results: { targetValue: 900000, currentValue: 300000 } });
    expect(
      (await getPortfolioSummary(CLIENT)).financialOverview.retirement.progressToGoal,
    ).toBeNull();
  });
  it('reads linked investments and medical details from the current questionnaires', async () => {
    seedProfile();
    seedFna('investment-ina', 'i', {
      inputs: {
        totalDiscretionaryCapitalCurrent: 12000,
        totalDiscretionaryMonthlyContributions: 100,
        goals: [{ linkedInvestmentIds: ['x'] }, { linkedInvestmentIds: [] }],
      },
    });
    seedFna('medical-fna', 'm', {
      inputs: { existingPlanType: 'Hospital', existingTotalPremium: 950, existingDependents: 2 },
    });
    const { financialOverview: f } = await getPortfolioSummary(CLIENT);
    expect(f.investment).toMatchObject({
      totalValue: 12000,
      monthlyContribution: 100,
      goalsLinked: 1,
    });
    expect(f.medicalAid).toMatchObject({ plan: 'Hospital', monthlyPremium: 950, dependants: 2 });
  });
  it('uses comparable projections, the published combined deduction and current estate fields', async () => {
    seedProfile();
    seedFna('retirement-fna', 'r', {
      results: { currentValue: 300000, requiredCapital: 1000000, projectedCapital: 710000 },
    });
    seedFna('tax-planning-fna', 't', {
      finalResults: {
        raGap: 6000,
        totalRetirementContributions: 60000,
        retirementDeductionBase: 240000,
      },
    });
    seedFna('estate-planning-fna', 'e', {
      inputs: { willInfo: { hasValidWill: 'yes', dateOfLastWill: '2022-10-12' }, hasTrusts: true },
      results: { deathBalanceSheet: { estateDuty: { estimatedEstateDuty: 12000 } } },
    });
    const { financialOverview: f } = await getPortfolioSummary(CLIENT);
    expect(f.retirement).toMatchObject({
      progressToGoal: 71,
      projectedValue: 710000,
      deductionRoom: 6000,
    });
    expect(f.estate).toMatchObject({
      willStatus: 'drafted',
      trustStatus: 'established',
      willDate: '2022-10-12',
      estimatedEstateDuty: 12000,
    });
  });
});
