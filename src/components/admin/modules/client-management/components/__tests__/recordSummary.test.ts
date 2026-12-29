import { describe, expect, it } from 'vitest';
import {
  glanceFacts,
  overviewFigures,
} from '@/components/admin/modules/client-management/components/clientOverview/recordSummary';
import type { ProfileData } from '@/components/admin/modules/client-management/types';

const EMPTY = {
  netWorth: 0,
  totalAssets: 0,
  totalLiabilities: 0,
  portfolioValue: 0,
  monthlyPremiums: 0,
  policyCount: 0,
  grossMonthly: 0,
  premiumToIncomeRatio: 0,
};

const value = (figures: ReturnType<typeof overviewFigures>, label: string) =>
  figures.find((f) => f.label === label);

describe('overviewFigures', () => {
  it('says what is missing instead of showing zeros as values', () => {
    const figures = overviewFigures(EMPTY);
    expect(value(figures, 'Net worth')).toMatchObject({
      value: '—',
      meta: 'No assets or debt recorded',
    });
    expect(value(figures, 'Monthly premiums')?.meta).toBe('No policies on record');
    expect(value(figures, 'Premiums / income')).toMatchObject({
      value: '—',
      meta: 'No income recorded',
    });
  });

  it('rounds money and the premium share, and counts the policies', () => {
    const figures = overviewFigures({
      ...EMPTY,
      netWorth: 3_180_000,
      totalAssets: 4_820_000,
      totalLiabilities: 1_640_000,
      portfolioValue: 2_310_000,
      monthlyPremiums: 9_480.4,
      policyCount: 1,
      grossMonthly: 95_000,
      premiumToIncomeRatio: 9.979,
    });
    expect(figures.map((f) => f.label)).toEqual([
      'Net worth',
      'Portfolio value',
      'Monthly premiums',
      'Premiums / income',
    ]);
    expect(value(figures, 'Net worth')?.meta).toMatch(/^Assets R\u00a0.* less debt R\u00a0/);
    expect(value(figures, 'Monthly premiums')?.value).toBe(
      `R\u00a0${(9480).toLocaleString('en-ZA')}`,
    );
    expect(value(figures, 'Monthly premiums')?.meta).toBe('1 policy');
    expect(value(figures, 'Premiums / income')?.value).toBe('10%');
  });
});

describe('glanceFacts', () => {
  it('reads "Not recorded" for an empty profile', () => {
    const facts = glanceFacts(null, null);
    expect(facts.map((f) => f.label)).toEqual([
      'Age',
      'Marital status',
      'Occupation',
      'Dependants',
      'Gross income',
      'Net income',
      'Risk profile',
      'Smoker',
    ]);
    const byLabel = Object.fromEntries(facts.map((f) => [f.label, f.value]));
    expect(byLabel).toMatchObject({
      Age: 'Not recorded',
      'Marital status': 'Not recorded',
      Occupation: 'Not recorded',
      Dependants: 'Not recorded',
      'Gross income': 'Not recorded',
      'Risk profile': 'Not completed',
      Smoker: 'Not recorded',
    });
  });

  it('uses the primary employer, readable statuses and financial dependants only', () => {
    const profile = {
      maritalStatus: 'domestic-partnership',
      employmentStatus: 'employed',
      employers: [
        { id: 'a', jobTitle: 'Clerk', employerName: 'A', industry: '' },
        { id: 'b', jobTitle: 'Attorney', employerName: 'B', industry: '', isPrimary: true },
      ],
      familyMembers: [
        { id: '1', isFinanciallyDependent: true },
        { id: '2', isFinanciallyDependent: false },
        { id: '3', isFinanciallyDependent: true },
      ],
      grossMonthlyIncome: 95_000,
      riskAssessment: { riskCategory: 'Moderate' },
      smokerStatus: false,
      formerSmoker: false,
    } as unknown as Partial<ProfileData>;
    const byLabel = Object.fromEntries(glanceFacts(profile, 41).map((f) => [f.label, f.value]));
    expect(byLabel).toMatchObject({
      Age: '41',
      'Marital status': 'Domestic partnership',
      Occupation: 'Attorney',
      Dependants: '2',
      'Gross income': `R\u00a0${(95000).toLocaleString('en-ZA')} pm`,
      'Net income': 'Not recorded',
      'Risk profile': 'Moderate',
      Smoker: 'No',
    });
  });

  it('says that nobody depends on the client only when their family is on file', () => {
    const spouse = { id: '1', isFinanciallyDependent: false };
    const facts = glanceFacts({ familyMembers: [spouse] } as Partial<ProfileData>, null);
    expect(facts.find((f) => f.label === 'Dependants')?.value).toBe('None');
  });

  it('falls back to the employment status when no job title is held', () => {
    const facts = glanceFacts({ employmentStatus: 'self-employed', employers: [] }, 50);
    expect(facts.find((f) => f.label === 'Occupation')?.value).toBe('Self-Employed');
  });
});
