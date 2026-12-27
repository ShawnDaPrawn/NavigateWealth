import { afterEach, expect, it, vi } from 'vitest';
import * as prefill from '../form-prefill-data.ts';
import type { ClientDataSources } from '../form-prefill-data.ts';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
afterEach(() => {
  kvStore.clear();
  vi.useRealTimers();
});

function sources(overrides: Partial<ClientDataSources> = {}): ClientDataSources {
  return {
    profile: {},
    clientKeys: {},
    policiesLegacy: {},
    policiesClient: [],
    intakeInputs: {},
    ...overrides,
  };
}

it('keeps profile, intake and investment data scoped to the requested client', async () => {
  kvStore.set('user_profile:one:personal_info', {
    personalInformation: { firstName: 'Ada', city: 'Old' },
    city: 'Current',
  });
  kvStore.set('policies:client:one', { invalid: true });
  kvStore.set('policies:client:two', [{ id: 2 }]);
  const intakeInputs = { salary: 100 };
  const result = await prefill.loadClientDataSources('one', { intakeInputs });
  expect(result.profile).toMatchObject({ firstName: 'Ada', city: 'Current' });
  expect(result.intakeInputs).toEqual(intakeInputs);
  expect(result.policiesClient).toEqual([]);
  expect(await prefill.loadClientDataSources('unknown')).toEqual(sources());
});

it('separates retirement capital, retirement payments and discretionary contributions', () => {
  const investments = [
    {
      productName: 'Retirement Annuity',
      isDiscretionary: false,
      currentValue: 500,
      contribution: 20,
    },
    { category: 'Pension', currentValue: '1000' },
    { productCategory: 'Provident', currentValue: 300 },
    { category: 'RA', currentValue: 250 },
    { category: 'Retirement', monthlyContribution: 30, currentValue: 0 },
    { isDiscretionary: true, currentValue: 100, monthlyContribution: '12.5' },
    { isDiscretionary: true, contribution: 'invalid' },
    { isDiscretionary: true },
  ];
  const data = sources({
    policiesLegacy: { investments },
    profile: { totalMonthlyContribution: 90 },
  });
  expect(prefill.aggregateRetirementCapital(data)).toBe(2050);
  expect(prefill.aggregateRetirementContribution(data)).toBe(50);
  expect(prefill.aggregateInvestmentContribution(data)).toBe(12.5);
  data.clientKeys = { retirement_fund_value_total: 100, retirement_total_contribution: 10 };
  expect(prefill.aggregateRetirementCapital(data)).toBe(100);
  expect(prefill.aggregateRetirementContribution(data)).toBe(10);
  expect(prefill.aggregateInvestmentContribution(sources())).toBe(0);
});

it('uses declared balances when available and totals individual balances otherwise', () => {
  const profile = {
    assets: [{ value: '25' }, { value: 60 }, {}],
    liabilities: [{}, { outstandingBalance: '11' }],
  };
  expect(prefill.totalFromAssets(profile)).toBe(85);
  expect(prefill.totalFromLiabilities(profile)).toBe(11);
  for (const [raw, value] of [
    ['150', 150],
    ['unknown', 0],
  ] as const) {
    expect(prefill.totalFromAssets({ ...profile, totalAssets: raw })).toBe(value);
    expect(prefill.totalFromLiabilities({ ...profile, totalLiabilities: raw })).toBe(value);
  }
});

it('counts children separately and handles a birthday later this month', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 4, 10));
  const child = { firstName: 'Kim', relationship: 'Child', dateOfBirth: '2016-05-11T12:00:00' };
  const adult = { fullName: 'Lee', isFinanciallyDependent: true };
  const family = { familyMembers: [child, adult, { relationship: 'Sibling' }, {}] };
  for (const data of [family, { dependants: [child, adult] }]) {
    expect(prefill.childrenDependantCount(data)).toBe(1);
    expect(prefill.dependantCount(data)).toBe(2);
  }
  expect(prefill.dependantsSummaryText(family)).toBe('Kim (9), Lee, Sibling, Dependant');
  expect(prefill.dependantsSummaryText({})).toBe('');
  expect(prefill.calculateAge('2016-05-10T12:00:00')).toBe(10);
  expect(prefill.calculateAge('invalid')).toBe(0);
  expect(prefill.hasSpousePartner({ profile_spouse_name: 'Lee' })).toBe(true);
  expect(prefill.hasSpousePartner({ profile_marital_status: 'Married' })).toBe(true);
});

// Both profile screens save the option's value, in lower case.
it('counts the children the profile screens save as "child", but not grown ones', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-06-15T10:00:00Z'));
  const profile = {
    familyMembers: [
      { fullName: 'Kim', relationship: 'child', dateOfBirth: '2015-01-01' },
      { fullName: 'Lee', relationship: 'child', dateOfBirth: '' },
      { fullName: 'Ash', relationship: 'child', dateOfBirth: '1990-01-01' },
      { fullName: 'Pat', relationship: 'spouse', dateOfBirth: '1980-01-01' },
    ],
  };
  expect(prefill.childrenDependantCount(profile)).toBe(2);
  expect(prefill.dependantCount(profile)).toBe(2);
});

it('retains primary plan details but sums premiums across active medical policies only', () => {
  const medical = (data: unknown) => ({ categoryId: 'medical_aid', data });
  const data = sources({
    policiesClient: [
      { ...medical({ ma_6: 200 }), archived: true },
      { categoryId: 'other', data: { ma_6: 300 } },
      medical({ ma_2: 'Saver', ma_4: '2', ma_6: 'R 1,020.50', ma_8: 'N/A', ma_9: NaN }),
      medical({ ma_2: 'Extra', ma_6: 100 }),
      medical({ ma_6: false }),
      medical(null),
    ],
  });
  const value = (key: string) => prefill.medicalAidValueFromPolicies(data, 'medical_aid_' + key);
  expect(value('total_premium')).toBe(1120.5);
  expect(value('plan_type')).toBe('Saver');
  expect(value('dependents')).toBe(2);
  for (const k of ['hospital_tariff', 'late_joiner_penalty', 'msa', 'unknown'])
    expect(value(k)).toBeUndefined();
  data.policiesClient = [medical({ ma_6: 0 })];
  expect(value('total_premium')).toBeUndefined();
});

it('keeps meaningful zeros and flags changes only to existing answers', () => {
  for (const empty of [undefined, null, NaN, '  '])
    expect(prefill.valuesConflict(empty, 10)).toBe(false);
  expect(prefill.valuesConflict(0, '0')).toBe(false);
  expect(prefill.valuesConflict(false, true)).toBe(true);
  expect(prefill.getNestedValue({ info: { value: 0 } }, 'info.value')).toBe(0);
  expect(prefill.getNestedValue({ info: null }, 'info.value')).toBeUndefined();
});

it('summarises the cover types with recorded amounts in display order', () => {
  const clientKeys = {
    risk_severe_illness_total: 300,
    risk_life_cover_total: 100,
    risk_disability_total: 200,
  };
  expect(prefill.existingCoverSummaryText(sources({ clientKeys }))).toBe(
    'Life: R100; Disability: R200; Severe illness: R300',
  );
  expect(prefill.existingCoverSummaryText(sources())).toBe('');
});

it.each([
  [null, 'single', 'single'],
  ['Married', 'married_anc', 'married_out_community'],
  ['married_in_community', 'married_cop', 'married_in_community'],
  ['Out of Community of Property', 'married_anc', 'married_out_community'],
  ['Married (customary)', 'married_customary', 'married_out_community'],
  ['Widowed', 'widowed', 'single'],
  ['Divorced', 'divorced', 'single'],
])(
  'maps %s to the separate marital status choices for estate and tax forms',
  (raw, estate, tax) => {
    expect(prefill.normalizeMaritalStatusForEstate(raw)).toBe(estate);
    expect(prefill.normalizeMaritalStatusForTax(raw)).toBe(tax);
  },
);
