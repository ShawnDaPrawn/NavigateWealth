/**
 * One sum for every figure. The totals at the top of a client's overview, the
 * cards by kind of policy, the cash flow and the PDF used to add up the same
 * policies each in their own way, and gave different answers.
 */
import { describe, expect, it } from 'vitest';
import { deriveCategoryKPIs } from '../clientOverview/categoryKpis';
import { assetsByKind } from '../clientOverview/charts';
import { fmt } from '../clientOverview/format';
import { deriveKpiValues } from '../clientOverview/kpiValues';
import {
  type Policy,
  investmentValueOf,
  medicalDependants,
  monthlyPremiums,
  retirementValueOf,
} from '../clientOverview/policyFields';

const policy = (data: Record<string, unknown>): Policy => ({
  id: JSON.stringify(data),
  providerName: 'Made-up Life',
  categoryId: 'any',
  updatedAt: '2026-12-01',
  data,
});

const POLICIES = {
  risk: [policy({ risk_monthly_premium: 1250.5 })],
  medical: [policy({ medical_aid_monthly_premium: 5000, medical_aid_dependents: '2' })],
  retirement: [
    policy({ retirement_monthly_contribution: 2000, retirement_fund_value: 300000 }),
    policy({ post_retirement_capital_value: 900000 }),
  ],
  investment: [
    policy({ invest_monthly_contribution: 500, invest_current_value: 40000 }),
    policy({ invest_guaranteed_capital: 60000 }),
  ],
  employee: [
    policy({
      eb_risk_monthly_premium: 100,
      eb_retirement_contribution_employee: 700,
      eb_retirement_contribution_employer: 800,
    }),
  ],
  estate: [policy({ estate_annual_fee: 1200 })],
};

describe('what a client pays a month', () => {
  it('counts every kind of premium, and an estate fee by the month', () => {
    expect(monthlyPremiums(POLICIES)).toEqual({
      risk: 1250.5,
      medical: 5000,
      retirement: 2000,
      investment: 500,
      employee: 1600,
      estate: 100,
    });
  });

  it('is what the cards by kind of policy add up to', () => {
    const premiums = monthlyPremiums(POLICIES);
    const cards = deriveCategoryKPIs(POLICIES, premiums);
    expect(cards.map((card) => card.categoryId)).toEqual(Object.keys(POLICIES));
    const total = (amounts: number[]) => amounts.reduce((sum, amount) => sum + amount, 0);
    expect(total(cards.map((card) => card.monthlyPremium))).toBe(total(Object.values(premiums)));
  });
});

describe('the cards by kind of policy', () => {
  const card = (kind: keyof typeof POLICIES) =>
    deriveCategoryKPIs(POLICIES, monthlyPremiums(POLICIES)).find((c) => c.categoryId === kind);

  it('state every kind of value, as the totals at the top do', () => {
    expect(retirementValueOf(POLICIES.retirement)).toBe(1200000);
    expect(card('retirement')?.headlineValue).toBe(fmt(1200000));
    expect(investmentValueOf(POLICIES.investment)).toBe(100000);
    expect(card('investment')?.headlineValue).toBe(fmt(100000));
  });

  it('count the people on the medical aid, not the family on file', () => {
    expect(card('medical')?.metrics[0]).toEqual({ label: 'Dependants Covered', value: '2' });
    const unknown = { medical: [policy({ medical_aid_monthly_premium: 5000 })] };
    expect(medicalDependants(unknown.medical)).toBeUndefined();
    expect(deriveCategoryKPIs(unknown, monthlyPremiums(unknown))[0].metrics[0].value).toBe(
      'Not recorded',
    );
  });

  it('leave out a kind the client has no policy of', () => {
    expect(deriveCategoryKPIs({ risk: [] }, monthlyPremiums({}))).toEqual([]);
  });
});

describe('what the client owns, by kind', () => {
  const kindOf = (type: string) =>
    assetsByKind({ assets: [{ type, value: 1 }], retirementValue: 0, investmentValue: 0 })[0].label;

  it.each([
    ['Property', 'Property'],
    ['Vehicle', 'Vehicles'],
    ['Investment', 'Investments'],
    ['Cash', 'Cash & Savings'],
    ['Retirement Savings', 'Retirement Funds'],
    ['Business Interest', 'Business Interests'],
    ['Collectibles', 'Personal Assets'],
    ['Other', 'Other'],
    // "ra" and "car" inside a longer word are no annuity and no motor car.
    ['Krugerrand', 'Other'],
    ['Artwork carved in oak', 'Other'],
  ])('puts %s under %s', (type, label) => {
    expect(kindOf(type)).toBe(label);
  });

  it('adds what the policies are worth to the kinds, the largest first', () => {
    expect(
      assetsByKind({
        assets: [
          { type: 'Retirement annuity', value: 100 },
          { type: 'Property', value: 700 },
        ],
        retirementValue: 900,
        investmentValue: 0,
      }).map(({ kind, value }) => [kind, value]),
    ).toEqual([
      ['retirement', 1000],
      ['property', 700],
    ]);
  });
});

describe('the indicators', () => {
  const indicator = (id: string, over: object = {}) =>
    deriveKpiValues({
      profile: { assets: [], liabilities: [] },
      grossMonthly: 50000,
      netMonthly: 36000,
      totalMonthlyDebt: 0,
      totalRetirementPremium: 0,
      totalInvestmentPremium: 0,
      riskFnaPublished: false,
      riskFnaResult: null,
      retResults: null,
      retirementSavingsRate: 0,
      netWorth: 0,
      ...over,
    }).find((kpi) => kpi.id === id);

  it('do not call a client without a balance sheet "breaking even"', () => {
    expect(indicator('net_worth')).toMatchObject({
      displayValue: '—',
      status: 'no-data',
      detail: 'No assets or debts on file',
    });
    const even = { profile: { assets: [{ value: 5 }], liabilities: [{}] }, netWorth: 0 };
    expect(indicator('net_worth', even)?.detail).toBe('Breaking even');
  });

  it('count what the client says is set aside for emergencies, and no retirement money', () => {
    // Expenses are taken as the net income: 36,000 a month.
    const fund = (profile: object) => indicator('emergency_fund', { profile });
    expect(fund({ planningProfile: { emergencyFundCurrentAmount: 144_000 } })).toMatchObject({
      displayValue: '4.0 months',
      status: 'caution',
    });
    expect(fund({ assets: [{ type: 'Retirement Savings', value: 720_000 }] })).toMatchObject({
      displayValue: '0.0 months',
      status: 'gap',
    });
    expect(fund({ assets: [] })).toMatchObject({ displayValue: '—', status: 'no-data' });
  });

  it('do not call a client without contributions a poor saver', () => {
    expect(indicator('savings_rate')).toMatchObject({
      displayValue: '—',
      status: 'no-data',
      detail: 'No retirement contributions on file',
    });
    expect(indicator('savings_rate', { retirementSavingsRate: 4 })).toMatchObject({
      displayValue: '4.0%',
      detail: 'Could save more',
    });
  });
});

it('writes amounts in whole rands', () => {
  expect(fmt(4422764.576).replace(/\s/g, ' ')).toBe('R 4 422 765');
});
