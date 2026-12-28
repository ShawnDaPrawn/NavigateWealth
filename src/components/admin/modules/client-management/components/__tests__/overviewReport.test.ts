/** What the PDF of a client's overview says: the page's figures, in the page's words. */
import { describe, expect, it } from 'vitest';
import type { Client, ProfileData } from '../../types';
import { type OverviewReportInput, overviewReport } from '../clientOverview/overviewReport';

const client = {
  id: 'c1',
  firstName: 'Thandi',
  lastName: 'Mokoena',
  preferredName: 'Thandi',
  email: 't@example.com',
  accountStatus: 'approved',
  applicationStatus: 'approved',
  createdAt: '2026-01-01',
  deleted: false,
  suspended: false,
} as Client;

const NOTHING = {
  actionItems: [],
  age: 46,
  allPolicies: [],
  assetAllocationData: { assets: [], retirementValue: 0, investmentValue: 0 },
  cashflowData: { grossIncome: 0, netIncome: 0, netIncomeEstimated: false, debtPayments: 0 },
  categoryKPIs: [],
  documentChecklist: [],
  fnaStatuses: [],
  gapAnalysis: [],
  healthScore: 41,
  insuranceCoverageItems: [],
  kpiValues: [],
  totalAllPremiums: 0,
};

/** The report of an overview that holds what a test gives it and nothing else. */
function report(
  profile: Partial<ProfileData> | null,
  {
    overview,
    ...rest
  }: { overview?: object } & Partial<Omit<OverviewReportInput, 'overview'>> = {},
) {
  return overviewReport({
    client,
    fieldsByCategory: {},
    netWorthHistory: [],
    now: new Date('2026-12-28T08:00:00Z'),
    ...rest,
    overview: { ...NOTHING, p: profile, ...overview } as unknown as OverviewReportInput['overview'],
  });
}

describe('the client and the family', () => {
  it('names every member of the family, with the relationship in words', () => {
    const { dependants } = report({
      familyMembers: [
        { fullName: 'Sipho Mokoena', relationship: 'Spouse', dateOfBirth: '1984-03-02' },
        { fullName: 'Lerato Mokoena', relationship: 'child', isFinanciallyDependent: true },
      ],
    } as unknown as Partial<ProfileData>);
    expect(dependants).toEqual([
      {
        name: 'Sipho Mokoena',
        relationship: 'Spouse',
        dateOfBirth: '1984-03-02',
        isFinanciallyDependent: false,
      },
      { name: 'Lerato Mokoena', relationship: 'Child', isFinanciallyDependent: true },
    ]);
  });

  it('prints the answers of the record in words', () => {
    const { profile } = report({
      gender: 'female',
      maritalStatus: 'married',
      maritalRegime: 'in_community',
      employmentStatus: 'contract',
      residentialCity: 'Durban',
      residentialProvince: 'kwazulu-natal',
    } as Partial<ProfileData>);
    expect(profile).toMatchObject({
      gender: 'Female',
      maritalStatus: 'Married',
      maritalRegime: 'In Community of Property',
      employmentStatus: 'Contract Worker',
      address: 'Durban, KwaZulu-Natal',
    });
  });

  it('leaves out the regime of a marriage that has ended', () => {
    const { profile } = report({
      maritalStatus: 'Divorced',
      maritalRegime: 'in_community',
    } as Partial<ProfileData>);
    expect(profile?.maritalStatus).toBe('Divorced');
    expect(profile?.maritalRegime).toBeUndefined();
  });

  it('gives the main employer, as the page does, not the first on the list', () => {
    const { profile } = report({
      employers: [
        { employerName: 'Old Mill', jobTitle: 'Clerk', industry: 'Retail', isPrimary: false },
        { employerName: 'City Clinic', jobTitle: 'Nurse', industry: 'Health', isPrimary: true },
      ],
    } as unknown as Partial<ProfileData>);
    expect(profile).toMatchObject({
      employer: 'City Clinic',
      position: 'Nurse',
      industry: 'Health',
    });
  });

  it('states the risk score out of the 30 points there are', () => {
    const { profile } = report({
      riskAssessment: { riskCategory: 'Moderate', totalScore: 19 },
    } as unknown as Partial<ProfileData>);
    expect(profile?.riskProfile).toBe('Moderate (score 19 of 30)');
  });

  it('says nothing of smoking until somebody has answered', () => {
    const smokes = (answers: Partial<ProfileData>) => report(answers).profile?.smokerStatus;
    expect(smokes({})).toBeUndefined();
    // Stored by the approval of an application, which does not ask.
    expect(smokes({ smokerStatus: false })).toBeUndefined();
    expect(smokes({ smokerStatus: false, formerSmoker: false })).toBe(false);
    expect(smokes({ smokerStatus: false, formerSmoker: true })).toBe(false);
    expect(smokes({ smokerStatus: true, formerSmoker: false })).toBe(true);
  });

  it.each([
    ['an ID number', '7902021234088', '790202****88'],
    // A passport number is shorter: its first six characters are most of it.
    ['a passport number', 'A1234567', '****67'],
    ['nothing', '  ', undefined],
  ])('hides %s', (_what, idNumber, shown) => {
    const sent = report({}, { client: { ...client, idNumber } });
    expect(sent.profile?.maskedIdNumber).toBe(shown);
    if (shown) expect(JSON.stringify(sent)).not.toContain(idNumber);
  });

  it('states the account as the page header does', () => {
    expect(report({}).client.applicationStatus).toBe('Active');
    expect(
      report({}, { client: { ...client, suspended: true } }).client.applicationStatus,
    ).toContain('Suspended');
  });

  it('is made without a profile too', () => {
    expect(report(null)).toMatchObject({ profile: null, assets: [], dependants: [] });
  });
});

describe('the figures', () => {
  it('names assets and debts as the balance sheet on the page does', () => {
    const { assets, liabilities } = report({
      assets: [
        { name: 'House in Hatfield', type: 'Property', value: 2350000 },
        { type: 'Other', customType: 'Krugerrands', value: '80000' },
      ],
      liabilities: [{ type: 'Home Loan', outstandingBalance: 1450000, monthlyPayment: 15200.5 }],
    } as unknown as Partial<ProfileData>);
    expect(assets).toEqual([
      { description: 'House in Hatfield', value: 2350000 },
      { description: 'Krugerrands', value: 80000 },
    ]);
    expect(liabilities).toEqual([
      { description: 'Home Loan', outstandingBalance: 1450000, monthlyPayment: 15200.5 },
    ]);
  });

  it('lists the policies as the portfolio on the page does: an estate fee by the month', () => {
    const policy = (categoryId: string, data: Record<string, unknown>) => ({
      id: categoryId,
      categoryId,
      providerName: 'Made-up Life',
      updatedAt: '2026-12-01',
      data,
    });
    const { policySummary } = report(
      {},
      {
        fieldsByCategory: { risk_planning: [{ id: 'no', name: 'Policy Number', type: 'text' }] },
        overview: {
          allPolicies: [
            policy('risk_planning', {
              no: 'LIFE-0001/A',
              risk_life_cover: 2000000,
              risk_monthly_premium: 1250.5,
            }),
            policy('estate_planning', { estate_annual_fee: 1200 }),
          ],
        },
      },
    );
    expect(policySummary).toHaveLength(2);
    expect(policySummary[0]).toMatchObject({
      provider: 'Made-up Life',
      number: 'LIFE-0001/A',
      premium: 1250.5,
    });
    expect(policySummary[0].coverOrValue).toMatch(/2\s?000\s?000/);
    expect(policySummary[1].premium).toBe(100);
  });

  it('sorts the assets into the kinds of the chart, with what the policies are worth', () => {
    const { assetAllocation } = report(
      {},
      {
        overview: {
          assetAllocationData: {
            assets: [
              { type: 'Property', value: 700 },
              { type: 'Cash', value: 0 },
            ],
            retirementValue: 200,
            investmentValue: 100,
          },
        },
      },
    );
    expect(assetAllocation).toEqual([
      { type: 'Property', value: 700 },
      { type: 'Retirement Funds', value: 200 },
      { type: 'Investments', value: 100 },
    ]);
  });

  it('says when the net income is worked out, and gives the premiums and the debt', () => {
    const { cashflow } = report(
      {},
      {
        overview: {
          totalAllPremiums: 3000,
          cashflowData: {
            grossIncome: 50000,
            netIncome: 36000,
            netIncomeEstimated: true,
            debtPayments: 8000,
          },
        },
      },
    );
    expect(cashflow).toEqual({
      grossIncome: 50000,
      netIncome: 36000,
      netIncomeEstimated: true,
      totalPremiums: 3000,
      debtPayments: 8000,
    });
  });

  it('counts the documents that apply, and names the kind of each point to act on', () => {
    const document = (label: string, status: string) => ({ label, category: 'identity', status });
    const sent = report(
      {},
      {
        overview: {
          documentChecklist: [
            document('ID', 'available'),
            document('Proof of address', 'missing'),
            document('Marriage certificate', 'not-applicable'),
          ],
          actionItems: [{ priority: 'urgent', category: 'fna', title: 'Risk — review overdue' }],
        },
      },
    );
    expect(sent.documentsChecklist).toMatchObject({ total: 2, available: 1, missing: 1 });
    expect(sent.actionItems).toEqual([
      { priority: 'urgent', category: 'Needs analysis', title: 'Risk — review overdue' },
    ]);
  });

  it('says which of the two income benefits is short', () => {
    const gap = { status: 'gap', current: 'None', recommended: 'R 45 000 a month' };
    const { gapAnalysis } = report(
      {},
      {
        overview: {
          gapAnalysis: [
            { ...gap, label: 'Life Cover' },
            { ...gap, label: 'Income Protection', benefit: 'Permanent' },
          ],
        },
      },
    );
    expect(gapAnalysis.map((g) => g.label)).toEqual([
      'Life Cover',
      'Income Protection (Permanent)',
    ]);
  });

  it('gives the health score its label, and the net worth history only when there is one', () => {
    expect(report({})).toMatchObject({ healthScore: 41, healthLabel: 'Needs Work' });
    expect(report({}, { overview: { healthScore: null } })).toMatchObject({
      healthScore: undefined,
      healthLabel: 'Not enough on file yet',
    });
    expect(report({}).netWorthHistory).toBeUndefined();
    const netWorthHistory = [
      { date: '2026-03-01', totalAssets: 50, totalLiabilities: 0, netWorth: 50 },
    ];
    expect(report({}, { netWorthHistory }).netWorthHistory).toEqual(netWorthHistory);
  });
});
