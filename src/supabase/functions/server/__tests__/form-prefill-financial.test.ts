/** Check what the financial calculators can attribute to a client, end to end. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { retirementPlannerCalculator } from '../../../../shared/calculators/retirement/retirementPlanner.ts';
import { incomeTaxCalculator } from '../../../../shared/calculators/tax/incomeTax.ts';
import { openingInputs } from '../../../../shared/calculators/types.ts';
import {
  enrichTaxFromDomainSessions,
  retirementAutoPopulateFromResolver,
  taxAutoPopulateFromResolver,
} from '../form-prefill-auto-populate.ts';
import { computeClientTotals } from '../integrations-derive.ts';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const id = 'client';
const profile = 'user_profile:client:personal_info';
const policies = 'policies:client:client';
const keys = 'user_profile:client:client_keys';

beforeEach(() => {
  kvStore.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

async function taxInputs() {
  const data = await enrichTaxFromDomainSessions(id, await taxAutoPopulateFromResolver(id));
  return incomeTaxCalculator.prefill!.map(data);
}

async function retirementInputs() {
  return retirementPlannerCalculator.prefill!.map(await retirementAutoPopulateFromResolver(id));
}

describe('ages supplied by the profile', () => {
  it.each([
    ['1962-02-28', 65, 64],
    ['1962-03-01', 64, 64],
    ['1952-02-28', 75, 74],
    ['1952-03-01', 74, 74],
  ])(
    'uses age at tax year end for rebates and current age for retirement for DOB %s',
    async (dateOfBirth, yearEnd, today) => {
      kvStore.set(profile, { personalInformation: { dateOfBirth } });
      expect((await taxInputs()).age).toBe(yearEnd);
      expect((await retirementInputs()).currentAge).toBe(today);
    },
  );

  it.each([undefined, '1962-02-30', 'invalid'])(
    'does not label assumed ages as facts for DOB %s',
    async (dateOfBirth) => {
      kvStore.set(profile, { dateOfBirth });
      expect(await taxInputs()).toEqual({});
      expect(await retirementInputs()).toEqual({});
    },
  );

  it('uses the civil date in Johannesburg for current age', async () => {
    vi.setSystemTime(new Date('2026-12-24T22:00:00Z'));
    kvStore.set(profile, { dateOfBirth: '1986-12-25' });
    expect((await retirementInputs()).currentAge).toBe(40);
  });
});

describe('confirmed medical scheme membership', () => {
  beforeEach(() => {
    kvStore.set(profile, {
      dateOfBirth: '1962-01-15',
      grossMonthlyIncome: 50_000,
      familyMembers: ['a', 'b'].map((id) => ({
        id,
        relationship: 'Child',
        isFinanciallyDependent: true,
      })),
    });
    kvStore.set('medical-fna:client:1', { version: 1, inputs: { numberOfDependants: 2 } });
  });

  it('applies only the main member credit even with financial dependants and a household analysis', async () => {
    kvStore.set(policies, [
      { categoryId: 'medical_aid', archived: true, data: { ma_4: 2 } },
      { categoryId: 'medical_aid', data: { ma_4: 0 } },
    ]);
    const inputs = await taxInputs();
    expect(inputs).toMatchObject({ age: 65, medicalMembers: 1, monthlySalary: 50_000 });
    const { values } = openingInputs(incomeTaxCalculator, inputs);
    expect(incomeTaxCalculator.compute(values).figures[0].value).toBe(118_630);
  });

  it('uses the configured covered dependants field before a stale default field', async () => {
    kvStore.set('config:schema:medical_aid', {
      fields: [{ id: 'covered', keyId: 'medical_aid_dependents' }],
    });
    kvStore.set(policies, [{ categoryId: 'medical_aid', data: { ma_4: 0, covered: '3' } }]);
    expect((await taxInputs()).medicalMembers).toBe(4);
  });

  it.each([undefined, '', -1, false, 1.5])(
    'leaves unverified membership unanswered for count %s',
    async (ma_4) => {
      kvStore.set(policies, [{ categoryId: 'medical_aid', data: { ma_4 } }]);
      expect((await taxInputs()).medicalMembers).toBeUndefined();
    },
  );

  it('distinguishes an explicit zero members from no record', async () => {
    kvStore.set(profile, { medicalSchemeMembers: 0 });
    expect((await taxInputs()).medicalMembers).toBe(0);
  });
});

describe('funds available at retirement', () => {
  const annuity = { categoryId: 'retirement_pre', data: { ret_pre_3: 100_000, ret_pre_6: 1_000 } };
  const pension = {
    categoryId: 'employee_benefits_retirement',
    data: { eb_ret_4: 300_000, eb_ret_5: 1_200, eb_ret_6: 1_800 },
  };

  it('includes each fund once, and both halves of workplace contributions, without risk premiums or archived and post-retirement funds', async () => {
    const rows = [
      annuity,
      pension,
      { ...pension, archived: true },
      { ...annuity, archived: true },
      { categoryId: 'retirement_post', data: { ret_post_3: 900_000 } },
      { categoryId: 'employee_benefits_risk', data: { eb_risk_6: 900 } },
    ];
    kvStore.set(policies, rows);
    kvStore.set(keys, await computeClientTotals(rows));
    expect(await retirementInputs()).toEqual({
      currentRetirementSavings: 400_000,
      monthlyContribution: 4_000,
    });
  });

  it('uses configured provident fields over duplicate reporting keys in a wrapped portfolio', async () => {
    kvStore.set('config:schema:employee_benefits_retirement', {
      fields: [
        { id: 'provident', keyId: 'eb_provident_fund_value' },
        { id: 'member', keyId: 'eb_retirement_contribution_employee' },
      ],
    });
    kvStore.set(policies, {
      policies: [
        {
          categoryId: pension.categoryId,
          data: {
            provident: 250_000,
            member: 900,
            eb_provident_fund_value: 1234,
            eb_retirement_contribution_employee: 123,
            eb_retirement_contribution_employer: 800,
          },
        },
      ],
    });
    expect(await retirementInputs()).toEqual({
      currentRetirementSavings: 250_000,
      monthlyContribution: 1700,
    });
  });

  it('ignores superseded private balances and contributions after the current fields are cleared', async () => {
    kvStore.set('config:schema:retirement_pre', {
      fields: [
        { id: 'balance', keyId: 'retirement_fund_value' },
        { id: 'monthly', keyId: 'retirement_monthly_contribution' },
      ],
    });
    kvStore.set(policies, [
      pension,
      {
        categoryId: annuity.categoryId,
        data: {
          balance: 0,
          monthly: '',
          ret_3: 100_000,
          ret_6: 1_000,
          retirement_fund_value: 100_000,
          retirement_monthly_contribution: 1_000,
        },
      },
    ]);
    expect(await retirementInputs()).toEqual({
      currentRetirementSavings: 300_000,
      monthlyContribution: 3_000,
    });
  });

  it('does not resurrect an archived fund from cached values', async () => {
    kvStore.set(keys, await computeClientTotals([annuity]));
    kvStore.set(policies, [{ ...annuity, archived: true }]);
    expect(await retirementInputs()).toEqual({});
  });

  it('still reads legacy funds without mistaking contributions for capital', async () => {
    kvStore.set('policies:client', {
      investments: [
        { category: 'retirement', currentValue: 20_000, monthlyContribution: 500 },
        { category: 'pension', contribution: 200 },
        { category: 'retirement', archived: true, currentValue: 90_000, monthlyContribution: 600 },
      ],
    });
    expect(await retirementInputs()).toEqual({
      currentRetirementSavings: 20_000,
      monthlyContribution: 700,
    });
  });
});
