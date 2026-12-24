import { expect, it } from 'vitest';
import type { Asset, Liability } from '../../types';
import { overviewBalance } from '../clientOverview/overviewBalance';

const policy = (id: string, categoryId: string, data: Record<string, unknown>) => ({
  id,
  categoryId,
  data,
  updatedAt: '2026-10-10',
  providerName: 'Provider',
});
const investment = policy('unit', 'investments_voluntary', {
  inv_vol_3: 250_000,
  invest_current_value: 250_000,
});
const cash: Asset = {
  id: 'cash',
  value: 20_000,
  type: 'Cash',
  name: 'Cash',
  description: 'Cash',
  provider: 'Bank',
  ownershipType: '',
};
const loan: Liability = {
  id: 'loan',
  outstandingBalance: 70_000,
  type: 'Loan',
  name: 'Loan',
  description: 'Loan',
  provider: 'Bank',
  monthlyPayment: 1800,
  interestRate: 10,
};

it('adds linked assets once to manual assets, without changing the saved profile or counting cover', () => {
  const profile = { assets: [cash], liabilities: [loan] };
  const archived = {
    ...policy('archived', 'retirement_pre', { ret_pre_3: 300_000 }),
    archived: true,
  };
  const sheet = overviewBalance(profile, [
    investment,
    investment,
    policy('life', 'risk_planning', { risk_life_cover: 1_000_000 }),
    policy('maturity', 'investments_guaranteed', { invest_guaranteed_maturity_value: 100000 }),
    policy('annuity', 'retirement_post_fixed', { ret_post_fixed_3: 2_000_000 }),
    archived,
  ]);
  expect(sheet).toMatchObject({
    totalAssets: 270_000,
    netWorth: 200_000,
    totalLiabilities: 70_000,
    totalMonthlyDebt: 1800,
  });
  expect(sheet.assets.map((a) => a.value)).toEqual([20_000, 250_000]);
  expect(profile.assets).toEqual([cash]);
  expect(overviewBalance({ ...profile, assets: sheet.assets }, [investment]).netWorth).toBe(
    200_000,
  );
});

it('shows current retirement capital even if no manual assets have been entered', () => {
  const sheet = overviewBalance(null, [policy('ra', 'retirement_pre', { field_901: 300_000 })], {
    retirement_pre: [{ id: 'field_901', keyId: 'retirement_fund_value' }],
  });
  expect(sheet.netWorth).toBe(300_000);
});
