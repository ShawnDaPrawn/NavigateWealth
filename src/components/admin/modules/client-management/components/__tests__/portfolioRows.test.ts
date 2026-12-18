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
});
