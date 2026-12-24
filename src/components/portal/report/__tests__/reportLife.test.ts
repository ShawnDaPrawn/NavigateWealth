/**
 * The report's pages on the client's own records: what they own and owe,
 * their money each month, and their family and estate. A figure on them is
 * the profile's or the published estate analysis's, never worked out here.
 */
import { describe, expect, it } from 'vitest';
import { profileBudget } from '@/shared/budget/budgetSplit';
import { derivePolicyBudgetExpenses } from '@/shared/budget/knownBudgetExpenses';
import type { HomePlan, PlanArea } from '@/components/portal/home/homePlan';
import { balancePage, familyPage, moneyPage } from '../reportLife';
import { buildReport } from '../reportModel';
import type { Block, OverviewForReport, ReportInput, ReportProfile, Table } from '../reportTypes';

const tables = (blocks: Block[] | undefined): Table[] =>
  (blocks ?? []).flatMap((b) => (b.kind === 'table' ? [b.table] : []));
const texts = (blocks: Block[] | undefined): string =>
  (blocks ?? [])
    .flatMap((b) =>
      b.kind === 'text'
        ? b.paragraphs
        : b.kind === 'notes'
          ? b.notes
          : b.kind === 'points'
            ? b.points.map((p) => `${p.lead} ${p.text}`)
            : [],
    )
    .join('\n');
const cells = (t: Table | undefined) => (t?.rows ?? []).map((r) => r.map((c) => c.text));

const profile: ReportProfile = {
  assets: [
    { name: 'Home in Durbanville', type: 'Property', value: 3_400_000 },
    { name: '', type: 'Other', customType: 'Art collection', value: 120_000 },
    { name: 'Old car', type: 'Vehicle', value: 0 },
  ],
  liabilities: [
    {
      name: 'Bond',
      type: 'Home Loan',
      provider: 'FNB',
      outstandingBalance: 1_500_000,
      monthlyPayment: 16_400,
      interestRate: 11.25,
    },
    { name: '', type: 'credit-card', outstandingBalance: 22_000, monthlyPayment: 1_200 },
  ],
  budgetExpenses: [
    { amount: 20_000, category: 'needs' },
    { amount: 4_000, category: 'needs' },
    { amount: 9_000, category: 'wants' },
    { amount: 6_000, category: 'savings' },
  ],
  grossMonthlyIncome: 62_000,
  netMonthlyIncome: 45_000,
  maritalStatus: 'married',
  maritalRegime: 'antenuptial-with-accrual',
  familyMembers: [
    { fullName: 'Sipho Mokoena', relationship: 'spouse', dateOfBirth: '1984-03-02' },
    {
      fullName: 'Lerato Mokoena',
      relationship: 'Child',
      dateOfBirth: '2016-12-17',
      isFinanciallyDependent: true,
    },
  ],
};

const overview = (over: Partial<OverviewForReport> = {}): OverviewForReport => ({
  policiesByCategory: {},
  fnaResultsMap: {},
  fnaStatuses: [],
  netWorth: 0,
  totalAssets: 0,
  totalLiabilities: 0,
  totalAllPremiums: 9_480,
  profile,
  ...over,
});

const input = (o: OverviewForReport): ReportInput => ({
  clientName: 'Thandi Mokoena',
  now: new Date('2026-12-16T08:00:00'),
  overview: o,
  holdings: [],
  plan: {
    areas: [],
    reviewedCount: 0,
    state: 'none',
    retirement: { reviewed: false, saved: 0, monthlyIn: 0 },
    lifeCover: 0,
  },
});

describe('What you own and owe', () => {
  it('lists the assets and debts the profile records, biggest first, with their totals', () => {
    const page = balancePage(profile)!;
    const [own, owe] = tables(page.blocks);
    expect(cells(own)).toEqual([
      ['Home in Durbanville', 'Property', 'R3,400,000'],
      ['Art collection', 'Art collection', 'R120,000'],
    ]);
    expect(own.foot[0][2].text).toBe('R3,520,000');
    expect(cells(owe)).toEqual([
      ['Bond\nFNB', '11.25%', 'R1,500,000', 'R16,400'],
      ['Credit card', '–', 'R22,000', 'R1,200'],
    ]);
    expect(owe.foot[0].map((c) => c.text)).toEqual(['Total', '', 'R1,522,000', 'R17,600']);
    const stats = page.blocks.find((b) => b.kind === 'stats');
    expect(stats?.kind === 'stats' && stats.stats.map((s) => s.value)).toEqual([
      'R3,520,000',
      'R1,522,000',
      'R1,998,000',
      'R17,600 pm',
    ]);
  });

  it('is left out when the profile records nothing', () => {
    expect(balancePage({ assets: [], liabilities: [] })).toBeNull();
    expect(balancePage(null)).toBeNull();
  });
});

describe('Your money each month', () => {
  it('splits the budget against take-home pay and the 50/30/20 guide', () => {
    const ownOnly = { ...profile, liabilities: [] };
    const page = moneyPage(ownOnly, profileBudget(ownOnly))!;
    expect(cells(tables(page.blocks)[0])).toEqual([
      ['Needs', 'R24,000', '53%', '50%'],
      ['Wants', 'R9,000', '20%', '30%'],
      ['Savings', 'R6,000', '13%', '20%'],
    ]);
    expect(texts(page.blocks)).toContain('Your budget leaves R6,000 a month');
  });

  it('says when the budget is more than take-home pay', () => {
    const overspent = { ...profile, netMonthlyIncome: 30_000, liabilities: [] };
    const page = moneyPage(overspent, profileBudget(overspent))!;
    expect(texts(page.blocks)).toContain(
      'Your budget is R9,000 a month more than your take-home pay.',
    );
  });

  it('counts the same repayments and policy expenses as Home, without payroll deductions', () => {
    const saved = {
      netIncome: 20_000,
      netMonthlyIncome: 24_000,
      budgetExpenses: [{ amount: 12_000, category: 'needs' }],
      liabilities: [{ monthlyPayment: 7_000 }],
    };
    const policies = derivePolicyBudgetExpenses([
      { categoryId: 'risk_planning', data: { rp_6: 2_000 } },
      { categoryId: 'employee_benefits_risk', data: { eb_risk_7: 350 } },
    ]);
    const budget = profileBudget(saved, policies);
    const report = buildReport(
      input(overview({ profile: saved, budget, totalAllPremiums: 2_350 })),
    );
    const page = report.sections.find((s) => s.title === 'Your money each month')!;
    expect(cells(tables(page.blocks)[0])[0]).toEqual(['Needs', 'R21,000', '105%', '50%']);
    expect(texts(page.blocks)).toContain('Your budget is R1,000 a month more');
  });

  it('counts known expenses even before a client adds any lines', () => {
    const saved = { netIncome: 10_000, liabilities: [{ monthlyPayment: 1_000 }] };
    const policies = derivePolicyBudgetExpenses([
      { categoryId: 'retirement_pre', data: { ret_pre_6: 2_000 } },
    ]);
    const page = moneyPage(saved, profileBudget(saved, policies))!;
    expect(cells(tables(page.blocks)[0])[2]).toEqual(['Savings', 'R2,000', '20%', '20%']);
    expect(texts(page.blocks)).toContain('Your budget leaves R7,000');
  });

  it('shows income without a budget, and invites one', () => {
    const page = moneyPage({ grossMonthlyIncome: 62_000 }, profileBudget(null))!;
    expect(tables(page.blocks)).toEqual([]);
    expect(texts(page.blocks)).toContain('You have not set up a budget');
    const stats = page.blocks.find((b) => b.kind === 'stats');
    expect(stats?.kind === 'stats' && stats.stats.map((s) => s.label)).toEqual([
      'Income before tax',
      'Policies and contributions',
      'Debt repayments',
    ]);
  });

  it('is left out with no income and no budget', () => {
    const noIncome = { liabilities: profile.liabilities };
    expect(moneyPage(noIncome, profileBudget(noIncome))).toBeNull();
  });
});

describe('Your family and estate', () => {
  it('lists the family with ages on the day of download', () => {
    const page = familyPage(input(overview()))!;
    expect(cells(tables(page.blocks)[0])).toEqual([
      ['Sipho Mokoena', 'Spouse', '42', 'No'],
      ['Lerato Mokoena', 'Child', '9', 'Yes'],
    ]);
    expect(texts(page.blocks)).toContain(
      'Your profile records you as married by antenuptial contract, with accrual.',
    );
    expect(texts(page.blocks)).toContain(
      'Your adviser has not published an estate needs analysis for you yet.',
    );
  });

  it('shows the estate figures only as the published analysis stored them', () => {
    const o = overview({
      fnaStatuses: [{ key: 'estate', status: 'published', publishedAt: '2026-10-01T09:00:00Z' }],
      fnaResultsMap: {
        estate: {
          results: {
            // As the estate wizard saves it (EstatePlanningResults): no
            // top-level estateValue.
            executiveSummary: { grossEstateValue: 6_200_000, netEstateValue: 5_100_000 },
            deathBalanceSheet: {
              grossEstateAssets: { total: 6_200_000 },
              estateDuty: { estimatedEstateDuty: 540_000 },
            },
            liquidityAnalysis: {
              liquidityRequired: { total: 980_000 },
              liquidityAvailable: 700_000,
            },
          },
          inputs: {
            willInfo: {
              hasValidWill: 'yes',
              dateOfLastWill: '2019-05-04',
              willNeedsUpdate: true,
              willUpdateReason: 'It does not name your second child.',
              executorNominated: 'professional',
              guardianNominated: 'no',
            },
          },
        },
      },
    });
    const page = familyPage(input(o))!;
    const estate = tables(page.blocks).find((t) => t.title === 'Your estate');
    expect(estate?.caption).toBe('Estate needs analysis, published 01 Oct 2026');
    expect(cells(estate)).toEqual([
      ['Your estate', 'R6,200,000'],
      ['Estate duty', 'R540,000'],
      ['Cash it would need', 'R980,000'],
      ['Cash it would have (R280,000 short)', 'R700,000'],
    ]);
    const words = texts(page.blocks);
    expect(words).toContain('You have a valid will. It is dated 04 May 2019.');
    expect(words).toContain('Your will needs updating. It does not name your second child.');
    expect(words).toContain('You have named an executor.');
    expect(words).toContain('You have not named a guardian for your children.');
  });

  it('reads the estate from the balance sheet when the summary is missing', () => {
    const o = overview({
      fnaStatuses: [{ key: 'estate', status: 'published', publishedAt: '2026-10-01T09:00:00Z' }],
      fnaResultsMap: {
        estate: { results: { deathBalanceSheet: { grossEstateAssets: { total: 4_000_000 } } } },
      },
    });
    const estate = tables(familyPage(input(o))!.blocks).find((t) => t.title === 'Your estate');
    expect(cells(estate)).toEqual([['Your estate', 'R4,000,000']]);
  });

  it('leaves out an estate figure the analysis did not store', () => {
    const o = overview({
      fnaStatuses: [{ key: 'estate', status: 'published', publishedAt: '2026-10-01T09:00:00Z' }],
      fnaResultsMap: { estate: { results: { estateValue: 6_200_000 }, inputs: {} } },
    });
    const estate = tables(familyPage(input(o))!.blocks).find((t) => t.title === 'Your estate');
    expect(cells(estate)).toEqual([['Your estate', 'R6,200,000']]);
  });

  it('is left out with no family and no published estate analysis', () => {
    expect(familyPage(input(overview({ profile: { familyMembers: [] } })))).toBeNull();
  });
});

describe('in the report', () => {
  it('places the pages after retirement and links a reviewed estate to its page', () => {
    const area = (id: PlanArea['id'], over: Partial<PlanArea> = {}): PlanArea => ({
      id,
      title: id,
      subtitle: '',
      status: 'not-reviewed',
      headline: 'Not reviewed',
      monthly: 0,
      href: '',
      ...over,
    });
    const plan: HomePlan = {
      areas: [area('risk'), area('estate', { status: 'review', headline: 'Estate plan reviewed' })],
      reviewedCount: 1,
      state: 'partial',
      retirement: { reviewed: false, saved: 0, monthlyIn: 0 },
      lifeCover: 0,
    };
    const report = buildReport({
      ...input(
        overview({
          fnaStatuses: [
            { key: 'estate', status: 'published', publishedAt: '2026-10-01T09:00:00Z' },
          ],
          fnaResultsMap: { estate: { results: { estateValue: 6_200_000 } } },
        }),
      ),
      plan,
    });
    expect(report.sections.map((p) => p.title)).toEqual([
      'What you own and owe',
      'Your money each month',
      'Your family and estate',
      'Where the figures come from',
    ]);
    expect(report.glance.areas.map((a) => [a.area, a.section])).toEqual([
      ['risk', undefined],
      ['estate', 'Your family and estate'],
    ]);
  });
});

it('shows the same net worth and linked holdings on the cover, summary and balance sheet', () => {
  const o = overview({
    profile: {
      assets: [{ name: 'Cash', value: 20000 }],
      liabilities: [{ name: 'Loan', outstandingBalance: 70000 }],
    },
    balanceAssets: [
      { name: 'Cash', value: 20000 },
      { name: 'Linked unit trust', value: 250000 },
    ],
    totalAssets: 270000,
    totalLiabilities: 70000,
    netWorth: 200000,
  });
  const report = buildReport(input(o));
  expect(report.cover[0]).toMatchObject({ value: 'R200,000' });
  expect(report.glance.points[0].lead).toContain('R200,000');
  const balance = report.sections.find((s) => s.title === 'What you own and owe')!;
  const stats = balance.blocks.find((b) => b.kind === 'stats');
  expect(stats?.stats.find((s) => s.label === 'Net worth')?.value).toBe('R200,000');
  const own = tables(balance.blocks)[0];
  expect(own.rows.map((r) => r[0].text)).toEqual(['Linked unit trust', 'Cash']);
  expect(own.foot[0][2].text).toBe('R270,000');
});
