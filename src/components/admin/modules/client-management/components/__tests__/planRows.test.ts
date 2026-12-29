import { describe, expect, it } from 'vitest';
import { planRows, type PlanInputs } from '../clientOverview/planRows';
import { deriveGapAnalysis } from '../clientOverview/gapAnalysis';
import type { Policy } from '../clientOverview/policyFields';

const R = (n: number) => `R\u00a0${n.toLocaleString('en-ZA')}`;

const riskPolicy = (data: Record<string, unknown>): Policy => ({
  id: Math.random().toString(36),
  providerName: 'Insurer',
  categoryId: 'risk',
  data,
  updatedAt: '2026-09-02',
});

function inputs(over: Partial<PlanInputs> & { published?: string[] } = {}): PlanInputs {
  const published = over.published ?? [];
  const fnaResultsMap = over.fnaResultsMap ?? {};
  const fnaStatuses =
    over.fnaStatuses ??
    ['risk', 'medical', 'retirement', 'investment', 'tax', 'estate'].map((key) => ({
      key,
      status: published.includes(key) ? 'published' : 'not_started',
      publishedAt: published.includes(key) ? '2026-09-03T10:00:00Z' : undefined,
    }));
  const policies = over.policies ?? { risk: [], medical: [], estate: [] };
  const gapAnalysis =
    over.gapAnalysis ??
    deriveGapAnalysis({
      fnaResultsMap,
      riskFnaPublished: published.includes('risk'),
      retirementFnaPublished: published.includes('retirement'),
      medicalFnaPublished: published.includes('medical'),
      estateFnaPublished: published.includes('estate'),
      medicalPolicies: policies.medical,
      estatePolicies: policies.estate,
    });
  return {
    fnaResultsMap,
    fnaStatuses,
    gapAnalysis,
    policies,
    retirementValue: over.retirementValue ?? 0,
    investmentValue: over.investmentValue ?? 0,
    hasTaxNumber: over.hasTaxNumber ?? false,
  };
}

const row = (rows: ReturnType<typeof planRows>, need: string) => {
  const found = rows.find((r) => r.need === need);
  if (!found) throw new Error(`no ${need} row`);
  return found;
};

describe('planRows', () => {
  it('lists every need, in the board order', () => {
    expect(planRows(inputs()).map((r) => r.need)).toEqual([
      'Life cover',
      'Severe illness',
      'Disability',
      'Income protection',
      'Medical aid',
      'Retirement',
      'Investments',
      'Estate',
      'Tax',
    ]);
  });

  it('with no analysis, shows what the policies hold and recommends nothing', () => {
    const rows = planRows(
      inputs({
        policies: {
          risk: [
            riskPolicy({ risk_life_cover: 3_000_000 }),
            riskPolicy({ risk_life_cover: 1_200_000 }),
          ],
          medical: [],
          estate: [],
        },
        retirementValue: 1_310_000,
        hasTaxNumber: true,
      }),
    );
    expect(row(rows, 'Life cover')).toMatchObject({
      status: 'unmeasured',
      statusLabel: 'No analysis',
      inPlace: R(4_200_000),
      recommended: '—',
      gap: '—',
      analysis: 'Risk, not started',
    });
    expect(row(rows, 'Life cover').coverRatio).toBeUndefined();
    expect(row(rows, 'Disability').inPlace).toBe('None');
    expect(row(rows, 'Income protection').inPlace).toBe('None');
    expect(row(rows, 'Medical aid').inPlace).toBe('No medical aid on record');
    expect(row(rows, 'Retirement').inPlace).toBe(`${R(1_310_000)} saved`);
    expect(row(rows, 'Estate').inPlace).toBe('No will on record');
    expect(row(rows, 'Tax').inPlace).toBe('Tax number on file');
  });

  it('takes the amounts from a published risk analysis and the status from the gap analysis', () => {
    const fnaResultsMap = {
      risk: {
        finalNeeds: [
          {
            riskType: 'life',
            grossNeed: 6_000_000,
            existingCoverTotal: 4_200_000,
            netShortfall: 1_800_000,
          },
          {
            riskType: 'severeIllness',
            grossNeed: 1_000_000,
            existingCoverTotal: 1_000_000,
            netShortfall: 0,
          },
          {
            riskType: 'disability',
            grossNeed: 2_400_000,
            existingCoverTotal: 2_000_000,
            netShortfall: 400_000,
          },
          {
            riskType: 'incomeProtectionTemporary',
            grossNeed: 20_000,
            existingCoverTotal: 20_000,
            netShortfall: 0,
          },
          {
            riskType: 'incomeProtectionPermanent',
            grossNeed: 18_000,
            existingCoverTotal: 15_000,
            netShortfall: 3_000,
          },
        ],
      },
    };
    const rows = planRows(inputs({ published: ['risk'], fnaResultsMap }));
    expect(row(rows, 'Life cover')).toMatchObject({
      status: 'shortfall',
      statusLabel: 'Shortfall',
      inPlace: R(4_200_000),
      recommended: R(6_000_000),
      gap: R(1_800_000),
      coverRatio: 0.7,
      analysis: 'Risk, published 3 Sep 2026',
    });
    expect(row(rows, 'Severe illness')).toMatchObject({ status: 'healthy', gap: 'None' });
    // The gap analysis marks any disability shortfall as a gap, and so does the table.
    expect(row(rows, 'Disability')).toMatchObject({ status: 'shortfall', gap: R(400_000) });
    // Two monthly benefits, one after the other: a row and a verdict each.
    expect(rows.map((r) => r.need)).not.toContain('Income protection');
    expect(row(rows, 'Income protection, temporary')).toMatchObject({
      status: 'healthy',
      inPlace: `${R(20_000)} a month`,
      recommended: `${R(20_000)} a month`,
      gap: 'None',
    });
    expect(row(rows, 'Income protection, permanent')).toMatchObject({
      status: 'shortfall',
      inPlace: `${R(15_000)} a month`,
      recommended: `${R(18_000)} a month`,
      gap: `${R(3_000)} a month`,
    });
    // A payload that carries no adviser recommendation is not read as one.
    expect(row(rows, 'Life cover').gapNote).toBeUndefined();
  });

  it('says what income protection pays without adding the two benefits up', () => {
    const pays = (...data: Array<Record<string, unknown>>) =>
      row(
        planRows(inputs({ policies: { risk: data.map(riskPolicy), medical: [], estate: [] } })),
        'Income protection',
      ).inPlace;
    expect(pays({ risk_temporary_icb: 30_000 })).toBe(`${R(30_000)} a month`);
    expect(pays({ risk_temporary_icb: 30_000, risk_permanent_icb: 30_000 })).toBe(
      `${R(30_000)} a month`,
    );
    expect(pays({ risk_temporary_icb: 30_000 }, { risk_permanent_icb: 20_000 })).toBe(
      `${R(30_000)} a month, then ${R(20_000)}`,
    );
    expect(pays({ risk_permanent_icb: 20_000 })).toBe(`${R(20_000)} a month`);
  });

  it('says how much of the cover came after the analysis', () => {
    const risk = {
      finalNeeds: [
        {
          riskType: 'life',
          grossNeed: 6_000_000,
          existingCoverTotal: 5_000_000,
          coverSince: 2_000_000,
          netShortfall: 1_000_000,
        },
      ],
    };
    expect(
      row(planRows(inputs({ published: ['risk'], fnaResultsMap: { risk } })), 'Life cover'),
    ).toMatchObject({
      inPlace: R(5_000_000),
      gap: R(1_000_000),
      analysis: `Risk, published 3 Sep 2026, plus ${R(2_000_000)} since`,
    });
  });

  it('shows the adviser’s published recommendation when it differs from the calculation', () => {
    const fnaResultsMap = {
      risk: {
        finalNeeds: [
          {
            riskType: 'life',
            grossNeed: 6_000_000,
            existingCoverTotal: 4_000_000,
            netShortfall: 2_000_000,
            finalRecommendedCover: 1_000_000,
          },
          {
            riskType: 'disability',
            grossNeed: 2_400_000,
            existingCoverTotal: 2_000_000,
            netShortfall: 400_000,
            finalRecommendedCover: 0,
          },
          {
            riskType: 'severeIllness',
            grossNeed: 1_000_000,
            existingCoverTotal: 800_000,
            netShortfall: 200_000,
            finalRecommendedCover: 200_000,
          },
        ],
      },
    };
    const rows = planRows(inputs({ published: ['risk'], fnaResultsMap }));
    // The calculated need and gap stay, so they agree with the row's status;
    // the adviser's override is said beside the gap.
    expect(row(rows, 'Life cover')).toMatchObject({
      recommended: R(6_000_000),
      gap: R(2_000_000),
      gapNote: `Adviser recommends ${R(1_000_000)} more`,
    });
    expect(row(rows, 'Disability').gapNote).toBe('Adviser recommends no more cover');
    // No override: the adviser's recommendation is the calculated gap.
    expect(row(rows, 'Severe illness').gapNote).toBeUndefined();
  });

  it('shows the monthly saving that closes a retirement shortfall', () => {
    const fnaResultsMap = {
      retirement: {
        results: {
          hasShortfall: true,
          capitalShortfall: 2_800_000,
          requiredCapital: 11_200_000,
          projectedCapital: 8_400_000,
          requiredAdditionalContribution: 1_850,
        },
      },
    };
    const r = row(planRows(inputs({ published: ['retirement'], fnaResultsMap })), 'Retirement');
    expect(r).toMatchObject({
      status: 'review',
      inPlace: `${R(8_400_000)} projected`,
      recommended: R(11_200_000),
      gap: R(2_800_000),
      gapNote: `${R(1_850)} more a month closes it`,
      coverRatio: 0.75,
    });
  });

  it('says where an unpublished analysis stands', () => {
    const rows = planRows(
      inputs({
        fnaStatuses: [
          { key: 'risk', status: 'draft' },
          { key: 'medical', status: 'submitted' },
          { key: 'retirement', status: 'error' },
          { key: 'investment', status: 'published', publishedAt: 'not a date' },
          { key: 'tax', status: 'not_started', loading: true },
        ],
      }),
    );
    expect(row(rows, 'Life cover').analysis).toBe('Risk, in progress');
    expect(row(rows, 'Medical aid').analysis).toBe('Medical aid, submitted by the client');
    expect(row(rows, 'Retirement').analysis).toBe('Retirement, could not be read');
    expect(row(rows, 'Investments')).toMatchObject({
      statusLabel: 'Not measured',
      analysis: 'Investment, published',
    });
    expect(row(rows, 'Tax').analysis).toBe('Tax, loading');
    expect(row(rows, 'Estate').analysis).toBe('Estate, not started');
  });
});
