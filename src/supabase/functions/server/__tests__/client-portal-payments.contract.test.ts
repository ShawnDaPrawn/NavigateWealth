/** Policy amounts on the client’s Policies page and in their budget. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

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

const CLIENT = '11111111-2222-4333-8444-555555555555';

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
});

describe('policy payment periods and benefits', () => {
  it('distinguishes employee disability and income benefits from the monthly premium', async () => {
    kvStore.set(`policies:client:${CLIENT}`, [
      { categoryId: 'employee_benefits_risk', data: { eb_risk_5: 500_000, eb_risk_7: 350 } },
      { categoryId: 'employee_benefits_risk', data: { eb_risk_5: 150_000 } },
      { categoryId: 'employee_benefits_risk', data: { eb_risk_6: 8_000 } },
    ]);
    const { productHoldings, policyBudgetExpenses } = await getPortfolioSummary(CLIENT);
    expect(productHoldings).toMatchObject([
      { value: 500_000, premium: 350 },
      { value: 150_000, premium: 0 },
      { monthlyIncomeCover: 8_000, value: 0, premium: 0 },
    ]);
    expect(policyBudgetExpenses).toEqual([]);
  });

  it('uses the configured employee scheme when the fifth field means contribution', async () => {
    kvStore.set('config:schema:employee_benefits_risk', {
      fields: [
        { id: 'eb_risk_4', name: 'Cover Amount' },
        { id: 'eb_risk_5', name: 'Monthly Contribution' },
        { id: 'eb_risk_6', name: 'Notes' },
      ],
    });
    kvStore.set(`policies:client:${CLIENT}`, [
      {
        categoryId: 'employee_benefits_risk',
        data: { eb_risk_4: 200_000, eb_risk_5: 420, eb_risk_6: '2026' },
      },
      {
        categoryId: 'employee_benefits_risk',
        data: { eb_risk_3: 'Group Income Protection', eb_risk_4: 15_000, eb_risk_5: 350 },
      },
    ]);
    const [holding, income] = (await getPortfolioSummary(CLIENT)).productHoldings;
    expect(holding).toMatchObject({ value: 200_000, premium: 420 });
    expect(holding.monthlyIncomeCover).toBeUndefined();
    expect(income).toMatchObject({ value: 0, monthlyIncomeCover: 15_000, premium: 350 });
  });

  it('reads custom field ids without also counting their old numbered meaning', async () => {
    kvStore.set('config:schema:risk_planning', {
      fields: [
        { id: 'rp_3', keyId: 'risk_temporary_icb', name: 'Income protection' },
        { id: 'rp_4', keyId: 'risk_monthly_premium', name: 'Monthly premium' },
      ],
    });
    kvStore.set('config:schema:investments_guaranteed', {
      fields: [{ id: 'g_1', keyId: 'invest_guaranteed_capital', name: 'Capital' }],
    });
    kvStore.set('config:schema:estate_planning', {
      fields: [{ id: 'est_5', name: 'Monthly premium' }],
    });
    kvStore.set(`policies:client:${CLIENT}`, [
      { categoryId: 'risk_planning', data: { rp_3: 15000, rp_4: 450, risk_monthly_premium: 150 } },
      { categoryId: 'investments_guaranteed', data: { g_1: 250_000 } },
      { categoryId: 'estate_planning', data: { est_5: 350 } },
    ]);
    const summary = await getPortfolioSummary(CLIENT);
    expect(summary.productHoldings).toMatchObject([
      { value: 0, monthlyIncomeCover: 15_000, premium: 450 },
      { value: 0, guaranteedCapital: 250_000 },
      { premium: 350 },
    ]);
    expect(summary.policyBudgetExpenses.map((e) => e.amount)).toEqual([450, 350]);
  });

  it('keeps the rest of the summary when the scheme cannot be read', async () => {
    const kv = await import('../kv_store.tsx');
    const read = vi.mocked(kv.mget).getMockImplementation()!;
    vi.mocked(kv.mget).mockImplementation(async (keys) => {
      if (keys.includes('config:schema:employee_benefits_risk')) throw new Error('Offline');
      return read(keys);
    });
    try {
      kvStore.set(`policies:client:${CLIENT}`, [
        { categoryId: 'employee_benefits_risk', data: { eb_risk_5: 500_000, eb_risk_6: '2026' } },
        { categoryId: 'medical_aid', data: { ma_6: 850 } },
      ]);
      const summary = await getPortfolioSummary(CLIENT);
      expect(summary.productHoldings).toMatchObject([{ value: 0, premium: 0 }, { premium: 850 }]);
      expect(summary.productHoldings[0].monthlyIncomeCover).toBeUndefined();
    } finally {
      vi.mocked(kv.mget).mockImplementation(read);
    }
  });

  it('keeps upfront investments, maturity payouts and annual fees out of monthly totals', async () => {
    kvStore.set(`policies:client:${CLIENT}`, [
      { categoryId: 'investments_voluntary', data: { inv_vol_3: 100_000, inv_vol_6: 100_000 } },
      { categoryId: 'investments_voluntary', data: { inv_vol_3: 100_000, inv_vol_6: 1200 } },
      { categoryId: 'investments_guaranteed', data: { inv_gua_3: 250_000, inv_gua_6: 300_000 } },
      { categoryId: 'estate_planning', data: { est_5: 12_000 } },
      { categoryId: 'estate_planning', data: { monthly_premium: 350 } },
    ]);
    const { productHoldings, policyBudgetExpenses } = await getPortfolioSummary(CLIENT);
    expect(productHoldings.map((h) => h.premium)).toEqual([0, 1200, 0, 1000, 350]);
    expect(productHoldings[2]).toMatchObject({ value: 0, guaranteedCapital: 250_000 });
    expect(policyBudgetExpenses.map((e) => e.amount)).toEqual([1200, 1000, 350]);
  });

  it('does not add monthly benefits to capital, regardless of field order', async () => {
    kvStore.set(`policies:client:${CLIENT}`, [
      { categoryId: 'risk_planning', data: { rp_5: 15000, rp_6: 450 } },
      { categoryId: 'risk_planning', data: { rp_5: 15000, rp_2: 500_000 } },
    ]);
    expect((await getPortfolioSummary(CLIENT)).productHoldings).toMatchObject([
      { value: 0, monthlyIncomeCover: 15000, premium: 450 },
      { value: 500_000, monthlyIncomeCover: 15000 },
    ]);
  });
});
