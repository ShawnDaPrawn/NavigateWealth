import { describe, expect, it, vi, beforeEach } from 'vitest';

const loadClientDataSources = vi.fn();

vi.mock('../form-prefill-data.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../form-prefill-data.ts')>();
  return {
    ...actual,
    loadClientDataSources: (...args: unknown[]) => loadClientDataSources(...args),
  };
});

import { resolveFormPrefill, resolveTemplatePrefill } from '../form-prefill-resolver.ts';

const clientId = '11111111-1111-1111-1111-111111111111';

const flatProfileFixture = {
  profile: {
    dateOfBirth: '1985-06-15',
    grossMonthlyIncome: 45000,
    netMonthlyIncome: 32000,
    retirementAge: 65,
    maritalStatus: 'Married',
    spouseFullName: 'Alex Example',
    dependants: [{ relationship: 'Child' }, { relationship: 'Child' }],
  },
  clientKeys: {
    risk_life_cover_total: 1500000,
    risk_disability_total: 800000,
    medical_aid_plan_type: 'Comprehensive',
    medical_aid_total_premium: 4200,
    medical_aid_hospital_tariff: '200% of scheme rate',
    profile_employment_type: 'employed',
    profile_monthly_expenses: 28000,
    profile_risk_tolerance: 'growth',
    profile_investment_horizon: 15,
  },
  policiesLegacy: {
    investments: [
      {
        category: 'retirement',
        currentValue: 850000,
        monthlyContribution: 5500,
        isDiscretionary: false,
      },
      {
        category: 'unit trust',
        currentValue: 120000,
        monthlyContribution: 2000,
        isDiscretionary: true,
      },
    ],
  },
  policiesClient: [],
  intakeInputs: {},
};

const nestedProfileFixture = {
  profile: {
    date_of_birth: '1990-01-20',
    gross_monthly_income: 38000,
    profile_net_monthly_income: 27000,
    profile_marital_status: 'Single',
    firstName: 'Sam',
    lastName: 'Client',
  },
  clientKeys: {},
  policiesLegacy: { investments: [] },
  policiesClient: [],
  intakeInputs: {},
};

const contactProfileFixture = {
  profile: {
    firstName: 'Sam',
    email: 'sam@example.com',
    phoneNumber: '0820000000',
    idNumber: '9001010000000',
  },
  clientKeys: {},
  policiesLegacy: { investments: [] },
  policiesClient: [],
  intakeInputs: {},
};

describe('form-prefill-resolver', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('resolves retirement step1 from flat profile and policies', async () => {
    loadClientDataSources.mockResolvedValue(flatProfileFixture);

    const result = await resolveFormPrefill(clientId, 'retirement-fna-step1');

    expect(
      result.matches.some((m) => m.formField === 'currentAge' && Number(m.proposedValue) > 0),
    ).toBe(true);
    expect(result.matches.some((m) => m.formField === 'currentRetirementSavings')).toBe(true);
    expect(result.matches.some((m) => m.formField === 'currentMonthlyContribution')).toBe(true);
    expect(result.resolverVersion).toBeTruthy();
  });

  it('resolves risk cover totals from client keys without silent profile overwrite', async () => {
    loadClientDataSources.mockResolvedValue(flatProfileFixture);

    const result = await resolveFormPrefill(clientId, 'risk-fna-step1', {
      currentFormValues: { existingCoverLifePersonal: '999' },
    });

    const lifeMatch = result.matches.find((m) => m.formField === 'existingCoverLifePersonal');
    expect(lifeMatch?.proposedValue).toBe('1500000');
    expect(lifeMatch?.conflict).toBe(true);
    expect(lifeMatch?.source).toBe('client_keys');
  });

  it('resolves medical fields including spouse and children counts', async () => {
    loadClientDataSources.mockResolvedValue(flatProfileFixture);

    const result = await resolveFormPrefill(clientId, 'medical-fna-step1');

    expect(result.matches.find((m) => m.formField === 'spousePartner')?.proposedValue).toBe(true);
    expect(result.matches.find((m) => m.formField === 'childrenCount')?.proposedValue).toBe(2);
    expect(result.matches.find((m) => m.formField === 'existingPlanType')?.proposedValue).toBe(
      'Comprehensive',
    );
  });

  it('handles nested personalInformation profile shape', async () => {
    loadClientDataSources.mockResolvedValue(nestedProfileFixture);

    const result = await resolveFormPrefill(clientId, 'estate-fna-step1');

    expect(
      result.matches.some(
        (m) => m.formField === 'familyInfo.fullName' && m.proposedValue === 'Sam Client',
      ),
    ).toBe(true);
    expect(result.matches.some((m) => m.formField === 'familyInfo.dateOfBirth')).toBe(true);
  });

  it('flags conflicts when tax form already has values', async () => {
    loadClientDataSources.mockResolvedValue(flatProfileFixture);

    const result = await resolveFormPrefill(clientId, 'tax-fna-step1', {
      currentFormValues: { age: 50 },
    });

    const ageMatch = result.matches.find((m) => m.formField === 'age');
    expect(ageMatch?.conflict).toBe(true);
  });

  it('takes the age for the tax analysis on the last day of the tax year', async () => {
    // The form asks for "Age on 28 February 2027". Someone who turns 65 by then
    // gets the secondary rebate for the whole year.
    vi.useFakeTimers({ now: new Date('2026-12-27T09:00:00Z') });
    try {
      loadClientDataSources.mockResolvedValue({
        ...flatProfileFixture,
        profile: { ...flatProfileFixture.profile, dateOfBirth: '1962-02-10' },
      });
      const tax = await resolveFormPrefill(clientId, 'tax-fna-step1');
      expect(tax.proposedValues.age).toBe(65);
      const retirement = await resolveFormPrefill(clientId, 'retirement-fna-step1');
      expect(retirement.proposedValues.currentAge).toBe(64);
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts scheme members from the medical aid on record, and none without one', async () => {
    const members = async (over: Record<string, unknown>) => {
      loadClientDataSources.mockResolvedValue({ ...flatProfileFixture, clientKeys: {}, ...over });
      return (await resolveFormPrefill(clientId, 'tax-fna-step1')).proposedValues
        .medicalSchemeMembers;
    };
    const policy = (data: Record<string, unknown>, archived = false) => ({
      policiesClient: [{ id: 'm1', categoryId: 'medical_aid', archived, data }],
    });
    expect(await members({})).toBeUndefined();
    expect(await members({ clientKeys: { medical_aid_total_premium: 0 } })).toBeUndefined();
    expect(await members(policy({ ma_6: 4200, ma_4: 1 }, true))).toBeUndefined();
    // One dependant on the scheme, though the profile lists two children.
    expect(await members(policy({ ma_6: 4200, ma_4: 1 }))).toBe(2);
    expect(await members(policy({ ma_6: 4200, ma_4: 0 }))).toBe(1);
    // A scheme with no dependants recorded is read with the family, as before.
    expect(await members(policy({ ma_6: 4200 }))).toBe(3);
  });

  it('resolves expanded risk, medical, and investment registry fields', async () => {
    loadClientDataSources.mockResolvedValue(flatProfileFixture);

    const risk = await resolveFormPrefill(clientId, 'risk-fna-step1');
    expect(risk.matches.find((m) => m.formField === 'employmentType')?.proposedValue).toBe(
      'employed',
    );
    expect(
      Number(
        risk.matches.find((m) => m.formField === 'totalHouseholdMonthlyExpenditure')?.proposedValue,
      ),
    ).toBe(28000);

    // Shaped to the form's own options ("100%" | "200%" | "Other").
    const medical = await resolveFormPrefill(clientId, 'medical-fna-step1');
    expect(
      medical.matches.find((m) => m.formField === 'existingHospitalCover')?.proposedValue,
    ).toBe('200%');

    const investment = await resolveFormPrefill(clientId, 'investment-ina-step1');
    expect(investment.matches.find((m) => m.formField === 'clientRiskProfile')?.proposedValue).toBe(
      'growth',
    );
    expect(
      investment.matches.find((m) => m.formField === 'householdDependants')?.proposedValue,
    ).toBe(2);
  });

  it('takes the risk profile from the completed assessment, in the words of the form', async () => {
    const riskProfileOf = async (riskAssessment: unknown) => {
      loadClientDataSources.mockResolvedValue({
        ...nestedProfileFixture,
        profile: { riskAssessment },
      });
      const { matches } = await resolveFormPrefill(clientId, 'investment-ina-step1');
      return matches.find((m) => m.formField === 'clientRiskProfile');
    };
    const answers = { canRetake: true, question1: 1, question2: 2, totalScore: 19 };

    expect(await riskProfileOf({ ...answers, riskCategory: 'Moderate' })).toMatchObject({
      proposedValue: 'moderate',
      sourceDetail: 'Risk assessment',
    });
    // Not completed yet, and an outcome the form has no option for.
    expect(await riskProfileOf({ ...answers, riskCategory: '' })).toBeUndefined();
    expect(await riskProfileOf({ ...answers, riskCategory: 'Speculative' })).toBeUndefined();
  });

  it('resolves one shared client key to the same value in every FNA', async () => {
    loadClientDataSources.mockResolvedValue(flatProfileFixture);

    const ageFields: Record<string, string> = {
      'risk-fna-step1': 'currentAge',
      'medical-fna-step1': 'currentAge',
      'retirement-fna-step1': 'currentAge',
      'estate-fna-step1': 'familyInfo.age',
      'investment-ina-step1': 'currentAge',
    };
    const ages = await Promise.all(
      Object.entries(ageFields).map(async ([formId, field]) => {
        const result = await resolveFormPrefill(clientId, formId as never);
        const match = result.matches.find((m) => m.formField === field);
        expect(match?.canonicalKey).toBe('derived:age_from_dob');
        expect(match?.label).toBe('Current age');
        return Number(match?.proposedValue);
      }),
    );
    expect(new Set(ages).size).toBe(1);
    expect(ages[0]).toBeGreaterThan(0);
  });

  it('shapes marital status to each form from the one profile key', async () => {
    loadClientDataSources.mockResolvedValue(flatProfileFixture);

    const tax = await resolveFormPrefill(clientId, 'tax-fna-step1');
    const taxMatch = tax.matches.find((m) => m.formField === 'maritalStatus');
    expect(taxMatch?.canonicalKey).toBe('profile_marital_status');
    expect(taxMatch?.proposedValue).toBe('married_out_community');

    const estate = await resolveFormPrefill(clientId, 'estate-fna-step1');
    const estateMatch = estate.matches.find((m) => m.formField === 'familyInfo.maritalStatus');
    expect(estateMatch?.canonicalKey).toBe('profile_marital_status');
    expect(estateMatch?.proposedValue).toBe('married_anc');
  });

  // The regime is a field of its own on the profile, and three screens word it
  // three ways. Without it every married client reads as out of community.
  it.each([
    ['married', 'in_community', 'married_in_community', 'married_cop'],
    ['Married', 'In Community of Property', 'married_in_community', 'married_cop'],
    ['married', 'community-of-property', 'married_in_community', 'married_cop'],
    ['married', 'out_community_accrual', 'married_out_community', 'married_anc'],
    [
      'Married',
      'Out of Community of Property (with accrual)',
      'married_out_community',
      'married_anc',
    ],
    ['married', 'antenuptial-with-accrual', 'married_out_community', 'married_anc'],
    ['married', 'customary-marriage', 'married_out_community', 'married_customary'],
    // Left over from before the status changed: the screens hide it.
    ['single', 'community-of-property', 'single', 'single'],
  ])('reads "%s" with the regime "%s"', async (maritalStatus, maritalRegime, tax, estate) => {
    loadClientDataSources.mockResolvedValue({
      ...flatProfileFixture,
      profile: { ...flatProfileFixture.profile, maritalStatus, maritalRegime },
    });

    const taxResult = await resolveFormPrefill(clientId, 'tax-fna-step1');
    expect(taxResult.proposedValues.maritalStatus).toBe(tax);
    const estateResult = await resolveFormPrefill(clientId, 'estate-fna-step1');
    expect(estateResult.proposedValues['familyInfo.maritalStatus']).toBe(estate);
  });

  it('falls back to the medical aid policy when its client keys are not calculated yet', async () => {
    loadClientDataSources.mockResolvedValue({
      ...nestedProfileFixture,
      policiesClient: [
        {
          categoryId: 'medical_aid',
          data: { ma_2: 'Hospital Plan', ma_6: 'R 2,100', ma_8: '0', ma_10: '100% scheme rate' },
        },
        { categoryId: 'medical_aid', data: { ma_6: 900 } },
        { categoryId: 'medical_aid', archived: true, data: { ma_6: 5000 } },
        { categoryId: 'risk_planning', data: { ma_6: 7000 } },
      ],
    });

    const result = await resolveFormPrefill(clientId, 'medical-fna-step1');
    const value = (field: string) => result.matches.find((m) => m.formField === field);

    expect(value('existingPlanType')?.proposedValue).toBe('Hospital Plan');
    expect(value('existingPlanType')?.source).toBe('policies');
    expect(value('existingTotalPremium')?.proposedValue).toBe(3000);
    expect(value('existingHospitalCover')?.proposedValue).toBe('100%');
  });

  it('resolves email, phone, and ID aliases for template-prefill mappings', async () => {
    loadClientDataSources.mockResolvedValue(contactProfileFixture);

    const result = await resolveTemplatePrefill(clientId, 'template-1', [
      { id: '1', name: 'EmailAddress', label: 'Email Address', canonicalKey: 'profile_email' },
      { id: '2', name: 'CellNumber', label: 'Cell Number', canonicalKey: 'profile_phone_number' },
      { id: '3', name: 'IdNumber', label: 'ID Number', canonicalKey: 'profile_id_number' },
    ]);

    expect(result.matches.find((m) => m.canonicalKey === 'profile_email')?.proposedValue).toBe(
      'sam@example.com',
    );
    expect(
      result.matches.find((m) => m.canonicalKey === 'profile_phone_number')?.proposedValue,
    ).toBe('0820000000');
    expect(result.matches.find((m) => m.canonicalKey === 'profile_id_number')?.proposedValue).toBe(
      '9001010000000',
    );
  });
});
