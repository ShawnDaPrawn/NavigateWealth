/**
 * book-insights-core.ts — what a "total" on the book means.
 *
 * Reporting › Book insights and Vasco's book figures are both this arithmetic,
 * so these tests are the definition of every number either one shows.
 */
import { describe, it, expect } from 'vitest';
import {
  NOT_RECORDED,
  ageBand,
  ageFromDateOfBirth,
  buildBookFact,
  completeness,
  groupBy,
  inScope,
  incomeBand,
  isOnTheBook,
  matchesFilters,
  measuresFromPolicies,
  normaliseEmployment,
  normaliseGender,
  normaliseMaritalStatus,
  normaliseProvince,
  policyAmountsByKey,
  toAmount,
  totalsOf,
  type BookFact,
  type BookPerson,
} from '../book-insights-core.ts';
import type { KvPolicy, SchemaField } from '../integrations-types.ts';

const field = (id: string, keyId: string, name = keyId) => ({ id, keyId, name }) as SchemaField;

const FIELDS = new Map<string, readonly SchemaField[]>([
  [
    'risk_planning',
    [
      field('rp_1', 'risk_life_cover'),
      field('rp_2', 'risk_disability'),
      field('rp_3', 'risk_severe_illness'),
      field('rp_4', 'risk_temporary_icb'),
      field('rp_5', 'risk_permanent_icb'),
      field('rp_6', 'risk_monthly_premium'),
    ],
  ],
  [
    'retirement_pre',
    [field('r_1', 'retirement_fund_value'), field('r_2', 'retirement_monthly_contribution')],
  ],
  ['retirement_post', [field('p_1', 'post_retirement_capital_value')]],
  [
    'investments_voluntary',
    [field('i_1', 'invest_current_value'), field('i_2', 'invest_monthly_contribution')],
  ],
  ['investments_guaranteed', [field('g_1', 'invest_guaranteed_capital')]],
  ['medical_aid', [field('m_1', 'medical_aid_monthly_premium')]],
  [
    'employee_benefits',
    [field('eb_4', 'eb_group_life_cover'), field('eb_5', 'eb_monthly_premium')],
  ],
  [
    'employee_benefits_risk',
    [
      field('ebr_1', 'eb_group_life_cover'),
      field('ebr_2', 'eb_group_disability'),
      field('ebr_3', 'eb_group_ip_monthly'),
      field('ebr_4', 'eb_risk_monthly_premium'),
    ],
  ],
  [
    'employee_benefits_retirement',
    [
      field('ebt_1', 'eb_pension_fund_value'),
      field('ebt_2', 'eb_retirement_contribution_employee'),
      field('ebt_3', 'eb_retirement_contribution_employer'),
    ],
  ],
]);

const policy = (categoryId: string, data: Record<string, unknown>, archived = false) =>
  ({
    id: `${categoryId}-${JSON.stringify(data)}`,
    categoryId,
    data,
    archived,
  }) as unknown as KvPolicy;

const NOW = new Date('2026-12-05T10:00:00Z');

it('leaves the opening lump sum of an investment out of the monthly contributions', () => {
  const investments = [
    { i_1: 100_000, i_2: 100_000 },
    { i_1: 45_000, i_2: 50_000 },
    { i_1: 100_000, i_2: 1_000 },
    { i_2: 300 },
  ].map((data) => ({ categoryId: 'investments_voluntary', data }) as unknown as KvPolicy);
  expect(measuresFromPolicies(investments, FIELDS)).toMatchObject({
    investmentAssets: 245_000,
    monthlyContributions: 1_300,
  });
});

describe('reading stored amounts', () => {
  it('accepts numbers and the ways amounts get typed', () => {
    expect(toAmount(1250000)).toBe(1250000);
    expect(toAmount('R 1 250 000')).toBe(1250000);
    expect(toAmount('1,250,000')).toBe(1250000);
    expect(toAmount('1 250 000,50')).toBe(1250000.5);
    expect(toAmount('R1250.75')).toBe(1250.75);
  });

  it('reads anything unusable as nothing rather than as NaN', () => {
    expect(toAmount('')).toBe(0);
    expect(toAmount('n/a')).toBe(0);
    expect(toAmount(null)).toBe(0);
    expect(toAmount(Number.NaN)).toBe(0);
    expect(toAmount({})).toBe(0);
  });
});

describe('a policy’s amounts by product key', () => {
  it('maps field ids through the schema and ignores fields it does not name', () => {
    expect(
      policyAmountsByKey(
        { data: { rp_1: 2_000_000, rp_2: '1 000 000', note: 'x', rp_9: 5 } },
        FIELDS.get('risk_planning')!,
      ),
    ).toEqual({ risk_life_cover: 2_000_000, risk_disability: 1_000_000 });
  });

  it('counts a retired parent field id only where the current schema gave nothing', () => {
    const fields = FIELDS.get('retirement_pre')!;
    expect(policyAmountsByKey({ data: { ret_3: 400_000 } }, fields)).toEqual({
      retirement_fund_value: 400_000,
    });
    expect(policyAmountsByKey({ data: { r_1: 500_000, ret_3: 400_000 } }, fields)).toEqual({
      retirement_fund_value: 500_000,
    });
  });

  it('survives a policy with no data', () => {
    expect(policyAmountsByKey({ data: undefined as never }, [])).toEqual({});
  });
});

describe('one person’s measures', () => {
  it('adds cover, assets, premiums and contributions across their policies', () => {
    const measures = measuresFromPolicies(
      [
        policy('risk_planning', {
          rp_1: 2_000_000,
          rp_2: 1_000_000,
          rp_3: 500_000,
          rp_4: 20_000,
          rp_5: 30_000,
          rp_6: 1_500,
        }),
        policy('risk_planning', { rp_1: 1_000_000 }),
        policy('retirement_pre', { r_1: 800_000, r_2: 3_000 }),
        policy('retirement_post', { p_1: 1_200_000 }),
        policy('investments_voluntary', { i_1: 250_000, i_2: 1_000 }),
        policy('investments_guaranteed', { g_1: 100_000 }),
        policy('medical_aid', { m_1: 4_200 }),
      ],
      FIELDS,
    );

    expect(measures).toEqual({
      lifeCover: 3_000_000,
      disabilityCover: 1_000_000,
      severeIllnessCover: 500_000,
      // The permanent benefit takes over from the temporary one: never both at once.
      incomeProtection: 20_000,
      monthlyPremiums: 5_700,
      retirementAssets: 2_000_000,
      investmentAssets: 350_000,
      monthlyContributions: 4_000,
      // Assets under management are retirement plus investment values. Cover is not an asset.
      assetsUnderManagement: 2_350_000,
    });
  });

  it('counts a permanent income benefit where there is no temporary one', () => {
    const { incomeProtection } = measuresFromPolicies(
      [
        policy('risk_planning', { rp_5: 30_000 }),
        policy('employee_benefits_risk', { ebr_3: 25_000 }),
      ],
      FIELDS,
    );
    expect(incomeProtection).toBe(55_000);
  });

  it('does not read a percentage of salary as rands a month', () => {
    const share = FIELDS.get('employee_benefits_retirement')!.map((f) =>
      f.keyId?.includes('contribution') ? { ...f, type: 'percentage' } : f,
    );
    const measures = measuresFromPolicies(
      [policy('employee_benefits_retirement', { ebt_1: 750_000, ebt_2: 7.5, ebt_3: 7.5 })],
      new Map([['employee_benefits_retirement', share]]),
    );
    expect(measures).toMatchObject({ retirementAssets: 750_000, monthlyContributions: 0 });
  });

  it('counts cover and funds held through an employer', () => {
    const measures = measuresFromPolicies(
      [
        policy('employee_benefits', { eb_4: 500_000, eb_5: 300 }),
        policy('employee_benefits_risk', {
          ebr_1: 2_000_000,
          ebr_2: 1_500_000,
          ebr_3: 25_000,
          ebr_4: 900,
        }),
        policy('employee_benefits_retirement', { ebt_1: 750_000, ebt_2: 2_000, ebt_3: 2_500 }),
      ],
      FIELDS,
    );

    expect(measures).toMatchObject({
      // A person with group life cover is not a person without life cover.
      lifeCover: 2_500_000,
      disabilityCover: 1_500_000,
      incomeProtection: 25_000,
      monthlyPremiums: 1_200,
      // An employer fund is the client's retirement money.
      retirementAssets: 750_000,
      monthlyContributions: 4_500,
      assetsUnderManagement: 750_000,
    });
  });

  it('ignores archived policies and categories with no figures to add', () => {
    const measures = measuresFromPolicies(
      [
        policy('risk_planning', { rp_1: 9_000_000 }, true),
        policy('estate_planning', { anything: 1 }),
        policy('unknown_category', { rp_1: 1 }),
      ],
      FIELDS,
    );
    expect(Object.values(measures).every((value) => value === 0)).toBe(true);
  });
});

describe('normalising who people are', () => {
  it('folds the spellings stored for gender', () => {
    expect([normaliseGender('male'), normaliseGender('M'), normaliseGender('Male')]).toEqual([
      'Male',
      'Male',
      'Male',
    ]);
    expect(normaliseGender('FEMALE')).toBe('Female');
    expect(normaliseGender('non-binary')).toBe('Other');
    expect(normaliseGender('')).toBe(NOT_RECORDED);
  });

  it('groups marital statuses', () => {
    expect(normaliseMaritalStatus('Married in community of property')).toBe('Married');
    expect(normaliseMaritalStatus('never married')).toBe('Single');
    expect(normaliseMaritalStatus('Unmarried')).toBe('Single');
    expect(normaliseMaritalStatus('single')).toBe('Single');
    expect(normaliseMaritalStatus('Divorced')).toBe('Divorced');
    expect(normaliseMaritalStatus('separated')).toBe('Divorced');
    expect(normaliseMaritalStatus('widowed')).toBe('Widowed');
    expect(normaliseMaritalStatus('life_partner')).toBe('Life partner');
    expect(normaliseMaritalStatus('customary-union')).toBe('Customary Union');
    expect(normaliseMaritalStatus('')).toBe(NOT_RECORDED);
  });

  it('recognises provinces by name or abbreviation', () => {
    expect(normaliseProvince('gauteng')).toBe('Gauteng');
    expect(normaliseProvince('KZN')).toBe('KwaZulu-Natal');
    expect(normaliseProvince('Kwa-Zulu Natal')).toBe('KwaZulu-Natal');
    expect(normaliseProvince('western cape')).toBe('Western Cape');
    expect(normaliseProvince('Bavaria')).toBe('Outside South Africa');
    expect(normaliseProvince('')).toBe(NOT_RECORDED);
  });

  it('groups employment', () => {
    expect(normaliseEmployment('employed')).toBe('Employed');
    expect(normaliseEmployment('Full-time')).toBe('Employed');
    expect(normaliseEmployment('self-employed')).toBe('Self-employed');
    expect(normaliseEmployment('business owner')).toBe('Self-employed');
    expect(normaliseEmployment('Unemployed')).toBe('Unemployed');
    expect(normaliseEmployment('retired')).toBe('Retired');
    expect(normaliseEmployment('student')).toBe('Student');
    expect(normaliseEmployment('homemaker')).toBe('Homemaker');
    expect(normaliseEmployment('')).toBe(NOT_RECORDED);
  });

  it('bands age on the birthday, not the year', () => {
    expect(ageFromDateOfBirth('1991-12-06', NOW)).toBe(34);
    expect(ageFromDateOfBirth('1991-12-05', NOW)).toBe(35);
    expect(ageFromDateOfBirth('', NOW)).toBeNull();
    expect(ageFromDateOfBirth('not a date', NOW)).toBeNull();
    expect(ageFromDateOfBirth('1800-01-01', NOW)).toBeNull();
    expect(ageFromDateOfBirth('2030-01-01', NOW)).toBeNull();

    expect([null, 24, 25, 34, 35, 44, 45, 54, 55, 64, 65].map(ageBand)).toEqual([
      NOT_RECORDED,
      'Under 25',
      '25–34',
      '25–34',
      '35–44',
      '35–44',
      '45–54',
      '45–54',
      '55–64',
      '55–64',
      '65 and over',
    ]);
  });

  it('bands monthly income', () => {
    expect([0, 14_999, 15_000, 30_000, 50_000, 80_000, 150_000].map(incomeBand)).toEqual([
      NOT_RECORDED,
      'Under R15 000',
      'R15 000 – R30 000',
      'R30 000 – R50 000',
      'R50 000 – R80 000',
      'R80 000 – R150 000',
      'Over R150 000',
    ]);
  });
});

describe('who is on the book', () => {
  const person = (overrides: Partial<BookPerson> = {}): BookPerson => ({ id: 'p', ...overrides });

  it('leaves out deleted, suspended and closed accounts', () => {
    expect(isOnTheBook(person())).toBe(true);
    expect(isOnTheBook(person({ deleted: true }))).toBe(false);
    expect(isOnTheBook(person({ suspended: true }))).toBe(false);
    expect(isOnTheBook(person({ accountStatus: 'closed' }))).toBe(false);
    expect(isOnTheBook(person({ profile: { accountStatus: 'Suspended' } }))).toBe(false);
  });

  it('reads a flat profile and one nested under personalInformation the same way', () => {
    const flat = buildBookFact(
      person({
        applicationStatus: 'approved',
        profile: {
          dateOfBirth: '1985-03-01',
          gender: 'female',
          maritalStatus: 'married',
          residentialProvince: 'GP',
          employmentStatus: 'employed',
          grossMonthlyIncome: '45 000',
          adviserId: 'adv-1',
        },
      }),
      [policy('risk_planning', { rp_1: 1_000_000 })],
      FIELDS,
      { now: NOW, adviserNames: new Map([['adv-1', 'Thandi Nkosi']]) },
    );
    expect(flat.dimensions).toEqual({
      ageBand: '35–44',
      gender: 'Female',
      maritalStatus: 'Married',
      province: 'Gauteng',
      employmentStatus: 'Employed',
      incomeBand: 'R30 000 – R50 000',
      relationship: 'Client',
      adviser: 'Thandi Nkosi',
    });
    expect(flat.policyCount).toBe(1);
    expect(flat.measures.lifeCover).toBe(1_000_000);

    const nested = buildBookFact(
      person({
        applicationStatus: 'submitted',
        profile: {
          personalInformation: { dateOfBirth: '1999-01-01', gender: 'Male' },
          grossAnnualIncome: 240_000,
          adviserId: 'someone-who-left',
        },
      }),
      [],
      FIELDS,
      { now: NOW },
    );
    expect(nested.dimensions).toMatchObject({
      ageBand: '25–34',
      gender: 'Male',
      incomeBand: 'R15 000 – R30 000',
      relationship: 'Applicant',
      // An adviser id that names nobody is unassigned, not a raw id on a chart.
      adviser: 'Unassigned',
      province: NOT_RECORDED,
    });
  });

  it('treats an active account as a client even without an approved application', () => {
    const fact = buildBookFact(person({ accountStatus: 'active', profile: null }), [], FIELDS, {
      now: NOW,
    });
    expect(fact.dimensions.relationship).toBe('Client');
    expect(fact.dimensions.adviser).toBe('Unassigned');
  });
});

describe('totals and breakdowns', () => {
  const fact = (
    dimensions: Partial<BookFact['dimensions']>,
    measures: Partial<BookFact['measures']> = {},
    policyCount = 1,
  ): BookFact => ({
    clientId: Math.random().toString(36),
    dimensions: {
      ageBand: NOT_RECORDED,
      gender: NOT_RECORDED,
      maritalStatus: NOT_RECORDED,
      province: NOT_RECORDED,
      employmentStatus: NOT_RECORDED,
      incomeBand: NOT_RECORDED,
      relationship: 'Client',
      adviser: 'Unassigned',
      ...dimensions,
    },
    measures: {
      assetsUnderManagement: 0,
      retirementAssets: 0,
      investmentAssets: 0,
      lifeCover: 0,
      disabilityCover: 0,
      severeIllnessCover: 0,
      incomeProtection: 0,
      monthlyPremiums: 0,
      monthlyContributions: 0,
      ...measures,
    },
    policyCount,
  });

  const FACTS = [
    fact(
      { ageBand: '35–44', gender: 'Female' },
      { lifeCover: 2_000_000, assetsUnderManagement: 500_000.004 },
    ),
    fact({ ageBand: '35–44', gender: 'Male' }, { lifeCover: 1_000_000 }, 2),
    fact({ ageBand: '25–34', gender: 'Female', relationship: 'Applicant' }, {}, 0),
    fact({ gender: 'Female' }, { lifeCover: 250_000 }),
  ];

  it('totals everyone, counting who actually holds a policy', () => {
    expect(totalsOf(FACTS)).toMatchObject({
      label: 'All',
      people: 4,
      withPolicies: 3,
      policies: 4,
      measures: { lifeCover: 3_250_000, assetsUnderManagement: 500_000 },
    });
    expect(totalsOf([])).toMatchObject({ people: 0, policies: 0 });
  });

  it('orders age bands youngest first and puts "Not recorded" last', () => {
    expect(groupBy(FACTS, 'ageBand').map((group) => [group.label, group.people])).toEqual([
      ['25–34', 1],
      ['35–44', 2],
      [NOT_RECORDED, 1],
    ]);
  });

  it('orders other dimensions by head count', () => {
    const groups = groupBy(FACTS, 'gender');
    expect(groups.map((group) => group.label)).toEqual(['Female', 'Male']);
    expect(groups[0].measures.lifeCover).toBe(2_250_000);
    expect(groupBy(FACTS, 'relationship').map((group) => group.label)).toEqual([
      'Client',
      'Applicant',
    ]);
  });

  it('scopes to clients or applicants', () => {
    expect(FACTS.filter((f) => inScope(f, 'all'))).toHaveLength(4);
    expect(FACTS.filter((f) => inScope(f, 'clients'))).toHaveLength(3);
    expect(FACTS.filter((f) => inScope(f, 'applicants'))).toHaveLength(1);
  });

  it('filters on several dimensions at once, ignoring case and empty filters', () => {
    expect(
      FACTS.filter((f) => matchesFilters(f, { gender: 'female', ageBand: '35–44' })),
    ).toHaveLength(1);
    expect(FACTS.filter((f) => matchesFilters(f, { gender: '' }))).toHaveLength(4);
    expect(FACTS.filter((f) => matchesFilters(f, { province: 'Gauteng' }))).toHaveLength(0);
  });

  it('reports how many people each breakdown rests on', () => {
    expect(completeness(FACTS)).toMatchObject({ ageBand: 3, gender: 4, province: 0 });
  });
});
