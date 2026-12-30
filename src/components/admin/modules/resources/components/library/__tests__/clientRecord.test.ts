/**
 * A chosen client's details, read from either shape of client record that
 * production holds, as the record keys a form's boxes link to.
 */
import { describe, expect, it } from 'vitest';
import { ALL_PRODUCT_KEYS } from '@/shared/product-keys';
import { ON_THE_RECORD, OTHER_NAMES, recordValues, type PickedClient } from '../clientRecord';
import { prefillData } from '../formLibrary';

const base = { id: 'c1', firstName: 'Thandi', lastName: 'Mokoena', email: 'login@example.com' };

describe('recordValues', () => {
  it('reads a record that nests its details under personalInformation', () => {
    const client: PickedClient = {
      ...base,
      profile: {
        personalInformation: {
          title: 'Ms',
          firstName: 'Thandiwe',
          lastName: 'Mokoena',
          cellphone: '082 555 0142',
          email: 'thandi@example.com',
          dateOfBirth: '1980-01-01',
          identityDocuments: [
            { type: 'passport', number: 'A1234567' },
            { type: 'national-id', number: '8001015009087' },
          ],
        },
      },
    };
    expect(recordValues(client)).toMatchObject({
      profile_title: 'Ms',
      profile_first_name: 'Thandiwe',
      profile_last_name: 'Mokoena',
      profile_full_name: 'Thandiwe Mokoena',
      profile_phone_number: '082 555 0142',
      profile_email: 'thandi@example.com',
      profile_date_of_birth: '1980-01-01',
      profile_id_number: '8001015009087',
      profile_passport_number: 'A1234567',
    });
  });

  it('reads a record kept flat by the profile page', () => {
    const client: PickedClient = {
      ...base,
      profile: {
        firstName: 'Thandi',
        lastName: 'Mokoena',
        phoneNumber: '0825550142',
        idNumber: '8001015009087',
        residentialAddressLine1: '1 Main Rd',
        residentialCity: 'Cape Town',
      },
    };
    expect(recordValues(client)).toMatchObject({
      profile_full_name: 'Thandi Mokoena',
      profile_phone_number: '0825550142',
      profile_id_number: '8001015009087',
      profile_residential_address_line1: '1 Main Rd',
      profile_residential_city: 'Cape Town',
    });
  });

  it('fills a choice in words, not with the code the profile stores', () => {
    const profile = {
      gender: 'female',
      maritalStatus: 'life-partner',
      residentialProvince: 'kwazulu-natal',
    };
    expect(recordValues({ ...base, profile })).toMatchObject({
      profile_gender: 'Female',
      profile_marital_status: 'Life Partner',
      profile_residential_province: 'KwaZulu-Natal',
    });
  });

  it('falls back to the picker’s own details, and leaves out what the record lacks', () => {
    const values = recordValues({ ...base, profile: { personalInformation: {} } });
    expect(values).toEqual({
      profile_first_name: 'Thandi',
      profile_last_name: 'Mokoena',
      profile_full_name: 'Thandi Mokoena',
      profile_email: 'login@example.com',
    });
    expect('profile_id_number' in values).toBe(false);
  });

  it('prefers the flat fields of a record that holds both shapes (newer edits)', () => {
    // normalizeClientProfileKv gives root fields precedence: the profile page
    // writes them, and the nested copy can be stale (Codex, PR 841).
    const values = recordValues({
      ...base,
      profile: {
        lastName: 'Mokoena-Dube',
        email: 'new@example.com',
        phoneNumber: '083 000 0001',
        personalInformation: {
          firstName: 'Thandi',
          lastName: 'Mokoena',
          email: 'old@example.com',
          cellphone: '082 000 0002',
        },
      },
    });
    expect(values.profile_last_name).toBe('Mokoena-Dube');
    expect(values.profile_full_name).toBe('Thandi Mokoena-Dube');
    expect(values.profile_email).toBe('new@example.com');
    expect(values.profile_phone_number).toBe('083 000 0001');
  });

  it('never fills the identity number with a passport number', () => {
    // The picker puts a passport number in its own idNumber when there is no
    // ID number: that is for its list, not for an "Identity number" box.
    const passportOnly = recordValues({
      ...base,
      idNumber: 'A1234567',
      profile: { personalInformation: { passportNumber: 'A1234567' } },
    });
    expect(passportOnly).not.toHaveProperty('profile_id_number');
    expect(passportOnly.profile_passport_number).toBe('A1234567');

    const both = recordValues({
      ...base,
      idNumber: 'A1234567',
      profile: {
        personalInformation: {
          passportNumber: 'A1234567',
          identityDocuments: [{ type: 'national-id', number: '8001015009087' }],
        },
      },
    });
    expect(both.profile_id_number).toBe('8001015009087');
  });

  it('does not take the picker’s “Unknown” for a first name', () => {
    expect(recordValues({ ...base, firstName: 'Unknown', lastName: '' })).not.toHaveProperty(
      'profile_first_name',
    );
  });

  it('still reads the older contactInformation and residentialAddress sections', () => {
    const values = recordValues({
      ...base,
      profile: {
        contactInformation: { cellphone: '0825550142' },
        residentialAddress: { streetAddress: '1 Main Rd', city: 'Cape Town' },
      },
    });
    expect(values.profile_phone_number).toBe('0825550142');
    expect(values.profile_residential_address_line1).toBe('1 Main Rd');
  });
});

describe('a client whose whole profile is filled in', () => {
  const client: PickedClient = {
    ...base,
    profile: {
      title: 'Ms',
      firstName: 'Thandi',
      middleName: 'Ann',
      lastName: 'Mokoena',
      dateOfBirth: '1980-01-01',
      gender: 'female',
      nationality: 'South African',
      maritalStatus: 'married',
      maritalRegime: 'out-of-community-with-accrual',
      idNumber: '8001015009087',
      idCountry: 'South Africa',
      passportNumber: 'A1234567',
      passportCountry: 'Botswana',
      taxNumber: '1234567890',
      workPermitNumber: 'WP-1',
      employmentCountry: 'Namibia',
      email: 'thandi@example.com',
      secondaryEmail: 'second@example.com',
      phoneNumber: '0825550142',
      alternativePhone: '0215550142',
      preferredContactMethod: 'whatsapp',
      emergencyContactName: 'Sipho Mokoena',
      emergencyContactRelationship: 'Brother',
      emergencyContactPhone: '0835550142',
      emergencyContactEmail: 'sipho@example.com',
      residentialAddressLine1: '1 Main Road',
      residentialAddressLine2: 'Unit 4',
      residentialSuburb: 'Hatfield',
      residentialCity: 'Pretoria',
      residentialProvince: 'gauteng',
      residentialPostalCode: '0083',
      residentialCountry: 'South Africa',
      postalSameAsResidential: false,
      postalAddressLine1: 'PO Box 12',
      postalCity: 'Hatfield',
      postalPostalCode: '0028',
      workAddressLine1: '2 Long Street',
      workAddressLine2: 'Floor 3',
      workSuburb: 'Gardens',
      workCity: 'Cape Town',
      workProvince: 'western-cape',
      workPostalCode: '8001',
      workCountry: 'South Africa',
      employmentStatus: 'employed',
      employers: [
        { id: 'e1', jobTitle: 'Tutor', employerName: 'Evening School', industry: 'Education' },
        {
          id: 'e2',
          jobTitle: 'Engineer',
          employerName: 'Made-Up Bricks',
          industry: 'Building',
          isPrimary: true,
        },
      ],
      height: 170,
      heightUnit: 'cm',
      weight: 65,
      weightUnit: 'kg',
      bloodType: 'O+',
      smokerStatus: false,
      formerSmoker: false,
      hasChronicConditions: true,
      familyMembers: [
        { fullName: 'Bongani Mokoena', relationship: 'Spouse', isFinanciallyDependent: false },
        { fullName: 'Lulu Mokoena', relationship: 'Child', isFinanciallyDependent: true },
      ],
      bankAccounts: [
        { bankName: 'Old Bank', accountNumber: '1', accountType: 'savings', branchCode: '9' },
        {
          accountHolderName: 'T Mokoena',
          bankName: 'Other',
          customBankName: 'Made-Up Bank',
          accountNumber: '00123',
          accountType: 'checking',
          branchCode: '250655',
          isPrimary: true,
        },
      ],
      riskAssessment: { riskCategory: 'Moderate' },
      planningProfile: { investmentKnowledge: 'good' },
      grossMonthlyIncome: 50000,
      netMonthlyIncome: 38000,
      grossAnnualIncome: 600000,
      netAnnualIncome: 456000,
      budgetExpenses: [{ amount: 12000 }, { amount: 500.5 }],
      assets: [{ value: 900000 }, { value: 100000 }],
      liabilities: [{ outstandingBalance: 400000 }],
    },
  };
  const values = recordValues(client);

  it('fills every detail that the builder offers', () => {
    const offered = ALL_PRODUCT_KEYS.map((key) => key.id).filter((id) => ON_THE_RECORD.has(id));
    expect(offered.length).toBeGreaterThan(60);
    expect(offered.filter((id) => !values[id])).toEqual([]);
    // The older names, of a table's cells and the address, lead to details that are filled.
    expect(Object.values(OTHER_NAMES).filter((id) => !values[id])).toEqual([]);
  });

  it('writes each as the client’s own page words it', () => {
    expect(values).toMatchObject({
      profile_marital_status: 'Married',
      profile_marital_regime: 'Out of community with accrual',
      profile_preferred_contact_method: 'WhatsApp',
      profile_residential_province: 'Gauteng',
      profile_employment_status: 'Employed',
      profile_employer_name: 'Made-Up Bricks',
      profile_job_title: 'Engineer',
      profile_occupation: 'Engineer',
      profile_height: '170 cm',
      profile_weight: '65 kg',
      profile_has_chronic_conditions: 'Yes',
      profile_spouse_name: 'Bongani Mokoena',
      profile_number_of_dependents: '1',
      profile_number_of_children: '1',
      profile_account_holder: 'T Mokoena',
      profile_bank_name: 'Made-Up Bank',
      profile_account_number: '00123',
      profile_branch_code: '250655',
      profile_account_type: 'Cheque or current',
      profile_risk_tolerance: 'Moderate',
      profile_gross_income: 'R50,000.00',
      profile_net_annual_income: 'R456,000.00',
      profile_monthly_expenses: 'R12,500.50',
      profile_total_assets: 'R1,000,000.00',
      profile_total_liabilities: 'R400,000.00',
      profile_net_worth: 'R600,000.00',
    });
    expect(values.profile_smoker_status).toMatch(/non|never|not/i);
    expect(values.profile_investment_experience).toMatch(/^Good/);
  });

  it('says nothing about what does not apply or was not asked', () => {
    const single = recordValues({
      ...base,
      profile: {
        maritalStatus: 'single',
        maritalRegime: 'in-community',
        // The profile page starts everybody with this country.
        idCountry: 'South Africa',
        height: 0,
        familyMembers: [],
        assets: [],
      },
    });
    expect(single).toEqual({
      profile_marital_status: 'Single',
      profile_first_name: 'Thandi',
      profile_last_name: 'Mokoena',
      profile_full_name: 'Thandi Mokoena',
      profile_email: 'login@example.com',
    });
  });
});

describe('what a client may sign', () => {
  const filled = (profile: Record<string, unknown>) => recordValues({ ...base, profile });

  it('does not say that a client has no chronic conditions', () => {
    // Stored for everybody at approval until 2026-12, whether or not they were asked.
    expect(filled({ hasChronicConditions: false })).not.toHaveProperty(
      'profile_has_chronic_conditions',
    );
  });

  it('counts nobody while only the spouse is on file', () => {
    const familyMembers = [{ relationship: 'Spouse', isFinanciallyDependent: false }];
    const values = filled({ maritalStatus: 'married', familyMembers });
    expect(values).not.toHaveProperty('profile_number_of_dependents');
    expect(values).not.toHaveProperty('profile_number_of_children');
    // Their own answer on the application counts until the family is written down.
    const answered = { familyMembers, _applicationMeta: { numberOfDependants: '2' } };
    expect(filled(answered).profile_number_of_dependents).toBe('2');
  });

  it.each([
    ['self-employed', 'Own Practice', 'Consulting'],
    ['retired', undefined, undefined],
  ])('names no former employer of somebody who is %s', (employmentStatus, employer, work) => {
    // The pages hide the employers then, and keep them.
    const values = filled({
      employmentStatus,
      employers: [{ employerName: 'Made-Up School', jobTitle: 'Teacher', industry: 'Education' }],
      selfEmployedCompanyName: 'Own Practice',
      selfEmployedDescription: 'Consulting',
    });
    expect(values.profile_employer_name).toBe(employer);
    expect(values.profile_occupation).toBe(work);
    expect(values.profile_job_title).toBeUndefined();
    expect(values.profile_industry).toBeUndefined();
  });

  it('names no business of their own for somebody who works for others', () => {
    const values = filled({ employmentStatus: 'employed', selfEmployedCompanyName: 'Old Shop' });
    expect(values.profile_employer_name).toBeUndefined();
  });
});

describe('prefillData', () => {
  it('puts the record keys beside the names a letter fills', () => {
    const data = prefillData({ ...base, profile: { phoneNumber: '0825550142' } });
    expect(data.profile_full_name).toBe('Thandi Mokoena');
    expect(data.profile_phone_number).toBe('0825550142');
    expect(data['client.phone']).toBe('0825550142');
    expect(data['client.name']).toBe('Thandi Mokoena');
  });

  it('fills the names that a table, the address and the bank details use', () => {
    const data = prefillData({
      ...base,
      profile: {
        cellphone: '0825550142',
        residentialAddressLine1: '1 Main Road',
        residentialCity: 'Pretoria',
        bankAccounts: [{ bankName: 'Made-Up Bank', accountNumber: '00123' }],
        employers: [{ id: 'e', employerName: 'Made-Up Bricks', jobTitle: 'Engineer' }],
      },
    });
    expect(data).toMatchObject({
      'personalInformation.cellphone': '0825550142',
      'address.physicalLine1': '1 Main Road',
      'address.physicalCity': 'Pretoria',
      'address.physicalSuburb': '',
      'banking.accountNumber': '00123',
      'employment.occupation': 'Engineer',
    });
  });

  it('addresses a letter in full, each part once and on a line of its own', () => {
    const at = (address: Record<string, unknown>) =>
      prefillData({ ...base, profile: { title: 'Ms', ...address } });
    const home = at({
      residentialAddressLine1: '1 Main Road',
      residentialSuburb: 'Pretoria',
      residentialCity: 'Pretoria',
      residentialPostalCode: '0083',
      residentialCountry: 'South Africa',
    });
    expect(home['client.addressee']).toBe('Ms Thandi Mokoena');
    expect(home['client.addressLines']).toBe('1 Main Road\nPretoria\n0083');
    expect(home['client.address']).toBe('1 Main Road, Pretoria, 0083');
    const abroad = at({
      residentialAddressLine1: '2 High Street',
      residentialCity: 'Windhoek',
      residentialCountry: 'Namibia',
    });
    expect(abroad['client.addressLines']).toBe('2 High Street\nWindhoek\nNamibia');
    // Post goes to the postal address of somebody who gave one.
    const box = {
      residentialAddressLine1: '1 Main Road',
      residentialCity: 'Pretoria',
      postalAddressLine1: 'PO Box 12',
      postalCity: 'Hatfield',
      postalPostalCode: '0028',
      postalCountry: 'South Africa',
    };
    expect(at(box)['client.addressLines']).toBe('PO Box 12\nHatfield\n0028');
    expect(at(box)['client.address']).toBe('1 Main Road, Pretoria');
    expect(at({ ...box, postalSameAsResidential: true })['client.addressLines']).toBe(
      '1 Main Road\nPretoria',
    );
    // A town alone is no address to write to.
    const town = at({ residentialCity: 'Pretoria', residentialCountry: 'Namibia' });
    expect(town['client.addressLines']).toBe('');
  });
});
