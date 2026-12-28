/**
 * What the client's Policies page, area pages and schedule say about each
 * policy. Two policies captured before 2026 carry both the retired parent
 * field ids (`ret_3`, `inv_3`) and the current ones (`ret_pre_3`,
 * `inv_vol_3`); every import and edit writes the current id, and the admin
 * reads that one, so the client must too.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { extractProductHoldings } = await import('../client-portal-holdings.ts');

const holding = (categoryId: string, data: Record<string, unknown>) =>
  extractProductHoldings([{ id: 'p', categoryId, providerName: 'Example Life', data }])[0];

describe('a policy that holds both an old field id and the current one', () => {
  it('shows the retirement value and contribution last written, not the old ones', () => {
    // Postgres returns JSONB keys shortest first, so the old ids come first.
    expect(
      holding('retirement_pre', {
        ret_1: 'OLD-1',
        ret_2: 'Pension fund',
        ret_3: 900_000,
        ret_6: 1_000,
        ret_pre_1: 'RA-1',
        ret_pre_2: 'Retirement annuity',
        ret_pre_3: 750_000,
        ret_pre_6: 2_500,
      }),
    ).toMatchObject({
      policyNumber: 'RA-1',
      product: 'Retirement annuity',
      value: 750_000,
      premium: 2_500,
    });
  });

  it('shows the investment value and contribution last written, not the old ones', () => {
    expect(
      holding('investments_voluntary', {
        inv_3: '480000',
        inv_6: '1000',
        inv_vol_3: 455_000,
        inv_vol_6: '1500',
      }),
    ).toMatchObject({ value: 455_000, premium: 1_500 });
  });

  it('still reads the old ids where the current ones are missing or blank', () => {
    expect(
      holding('retirement_pre', { ret_1: 'RA-2', ret_3: 300_000, ret_6: 800, ret_pre_3: '' }),
    ).toMatchObject({ policyNumber: 'RA-2', value: 300_000, premium: 800 });
    expect(holding('investments', { inv_2: 'Unit trust', inv_3: '120000' })).toMatchObject({
      product: 'Unit trust',
      value: 120_000,
    });
  });
});

describe('what a policy is called', () => {
  it('never uses the life cover as the name of a risk policy', () => {
    // Forms save money as text, imports as numbers. As text it became the name.
    expect(holding('risk_planning', { rp_1: 'L-1', rp_2: '3000000', rp_6: '900' })).toMatchObject({
      product: 'risk planning',
      policyNumber: 'L-1',
      value: 3_000_000,
      premium: 900,
    });
  });

  it('never uses the executor or the employer as the name', () => {
    expect(holding('estate_planning', { est_1: 'W-1', est_2: 'Jane Example' }).product).toBe(
      'estate planning',
    );
    expect(
      holding('employee_benefits_retirement', {
        eb_ret_2: 'Example Employer',
        eb_ret_3: 'Provident Fund',
      }).product,
    ).toBe('Provident Fund');
  });

  it('keeps the plan and product types an adviser captured', () => {
    expect(holding('medical_aid', { ma_2: 'Example Saver' }).product).toBe('Example Saver');
    expect(holding('retirement_post_fixed', { ret_post_fixed_2: 'Escalating' }).product).toBe(
      'Escalating',
    );
    expect(holding('short_term', { plan_name: 'Home and car' }).product).toBe('Home and car');
  });
});

describe('figures under the right heading', () => {
  it('does not show the lump sum that opened an investment as a monthly contribution', () => {
    // An import files the amount invested under the premium. The adviser's
    // overview leaves it out of what the client pays a month.
    expect(
      holding('investments_voluntary', { inv_vol_3: 500_000, inv_vol_6: 500_000 }),
    ).toMatchObject({ value: 500_000, premium: 0 });
    expect(holding('investments_voluntary', { inv_vol_3: 500_000, inv_vol_6: 2_500 }).premium).toBe(
      2_500,
    );
  });

  it('shows what a guaranteed investment holds, as the adviser overview does', () => {
    expect(holding('investments_guaranteed', { inv_gua_3: 250_000 }).value).toBe(250_000);
  });

  it('reads the group scheme premium, never its disability cover or a percentage', () => {
    expect(
      holding('employee_benefits_risk', {
        eb_risk_4: 1_000_000,
        eb_risk_5: 800_000,
        eb_risk_7: 350,
      }),
    ).toMatchObject({ value: 1_000_000, premium: 350 });
    expect(
      holding('employee_benefits_retirement', { eb_ret_4: 600_000, eb_ret_5: 7.5 }).premium,
    ).toBe(0);
  });
});
