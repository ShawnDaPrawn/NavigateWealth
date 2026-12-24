import { describe, expect, it } from 'vitest';
import { portfolioRows } from '../clientOverview/portfolioRows';
import type { Policy } from '../clientOverview/policyFields';

const policy = (over: Partial<Policy> & Pick<Policy, 'id' | 'categoryId'>): Policy => ({
  providerName: 'Provider',
  data: {},
  updatedAt: '2026-12-14T08:00:00.000Z',
  ...over,
});

describe('portfolioRows', () => {
  it('lists risk first, then medical, retirement and investments, each with its own figure', () => {
    const rows = portfolioRows(
      [
        policy({
          id: 'inv',
          categoryId: 'investments',
          providerName: 'Old Mutual',
          data: { invest_current_value: 400000, invest_monthly_contribution: 400000 },
        }),
        policy({
          id: 'ra',
          categoryId: 'retirement_planning',
          providerName: 'Allan Gray',
          data: {
            retirement_product_type: 'Retirement Annuity',
            retirement_fund_value: 1310000,
            retirement_monthly_contribution: 1500,
            f_num: 'AGRA-204417',
          },
        }),
        policy({
          id: 'life',
          categoryId: 'risk_planning',
          providerName: 'Discovery',
          data: { risk_life_cover: 3000000, risk_monthly_premium: 1480 },
        }),
        policy({
          id: 'med',
          categoryId: 'medical_aid',
          providerName: 'Discovery Health',
          data: { medical_aid_plan_type: 'Classic Saver', medical_aid_monthly_premium: 5430 },
        }),
      ],
      { retirement_planning: [{ id: 'f_num', name: 'Policy Number' }] },
    );

    expect(rows.map((r) => r.id)).toEqual(['life', 'med', 'ra', 'inv']);
    const [life, med, ra, inv] = rows;
    expect(life).toMatchObject({ category: 'Risk', premium: 1480 });
    expect(life.coverOrValue).toMatch(/^R\u00a03\D000\D000$/);
    expect(med).toMatchObject({
      name: 'Discovery Health Classic Saver',
      coverOrValue: '—',
      premium: 5430,
    });
    expect(ra).toMatchObject({
      name: 'Allan Gray Retirement Annuity',
      number: 'AGRA-204417',
      category: 'Retirement',
      premium: 1500,
    });
    // A lump sum recorded as the premium is not a monthly premium, as in the totals.
    expect(inv.premium).toBeNull();
  });

  it('says so when a policy holds no figure, and finds no number without a numbered field', () => {
    const [row] = portfolioRows([policy({ id: 'x', categoryId: 'tax_planning' })], {});
    expect(row).toMatchObject({ category: 'Tax', coverOrValue: '—', premium: null, number: '' });
  });

  it("reads a guaranteed investment's capital before its maturity value", () => {
    const [row] = portfolioRows(
      [
        policy({
          id: 'g',
          categoryId: 'investments_guaranteed',
          data: { invest_guaranteed_capital: 250000, invest_guaranteed_maturity_value: 320000 },
        }),
      ],
      {},
    );
    expect(row.coverOrValue).toMatch(/^R\u00a0250\D000$/);
  });

  it('shows income protection, temporary or permanent, as a monthly benefit', () => {
    const rows = portfolioRows(
      [
        policy({ id: 'perm', categoryId: 'risk_planning', data: { risk_permanent_icb: 35000 } }),
        policy({ id: 'temp', categoryId: 'risk_planning', data: { risk_temporary_icb: 20000 } }),
      ],
      {},
    );
    expect(rows.find((r) => r.id === 'perm')?.coverOrValue).toMatch(/^R\u00a035\D000 pm$/);
    expect(rows.find((r) => r.id === 'temp')?.coverOrValue).toMatch(/^R\u00a020\D000 pm$/);
  });
});

it('keeps employee fund balances, disability cover and monthly group benefits in their own units', () => {
  const rows = portfolioRows(
    [
      policy({
        id: 'pension',
        categoryId: 'employee_benefits_retirement',
        data: { eb_pension_fund_value: 300_000 },
      }),
      policy({
        id: 'provident',
        categoryId: 'employee_benefits_retirement',
        data: { eb_provident_fund_value: 500_000 },
      }),
      policy({
        id: 'ip',
        categoryId: 'employee_benefits_risk',
        data: { eb_group_ip_monthly: 15_000, eb_risk_monthly_premium: 420 },
      }),
      policy({
        id: 'disability',
        categoryId: 'employee_benefits_risk',
        data: { eb_group_disability: 200_000 },
      }),
    ],
    {},
  );
  expect(rows.map((row) => row.coverOrValue.replace(/\s/g, ''))).toEqual([
    'R300000',
    'R500000',
    'R15000pm',
    'R200000',
  ]);
  expect(rows[2].premium).toBe(420);
});
