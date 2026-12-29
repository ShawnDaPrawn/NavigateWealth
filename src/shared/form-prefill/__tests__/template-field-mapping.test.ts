import { describe, expect, it } from 'vitest';
import { autoMapTemplateFields, suggestTemplateFieldMapping } from '../template-field-mapping';

/** What the box of that name in a provider's PDF is linked to by itself. */
const linkOf = (name: string) =>
  suggestTemplateFieldMapping({ name, label: name.replace(/[_\-.]+/g, ' ') });

describe('a box about the client', () => {
  it.each([
    ['FirstName', 'profile_first_name'],
    ['First names', 'profile_first_name'],
    ['Client first name(s)', 'profile_first_name'],
    ['Surname', 'profile_last_name'],
    ['Life assured surname', 'profile_last_name'],
    ['policyholder_surname', 'profile_last_name'],
    ['clientfullname', 'derived:full_name'],
    ['Full names and surname', 'derived:full_name'],
    ['Email', 'profile_email'],
    ['E-mail address', 'profile_email'],
    ['Cell_Number', 'profile_phone_number'],
    ['Cellphone number', 'profile_phone_number'],
    ['Contact telephone number', 'profile_phone_number'],
    ['IDNumber', 'profile_id_number'],
    ['RSA identity number', 'profile_id_number'],
    ['ID / Passport number', 'profile_id_number'],
    ['Passport number', 'profile_passport_number'],
    ['Passport No.', 'profile_passport_number'],
    ['TaxReferenceNumber', 'profile_tax_number'],
    ['SARS income tax number', 'profile_tax_number'],
    ['DOB', 'profile_date_of_birth'],
    ['Date of birth (DD/MM/YYYY)', 'profile_date_of_birth'],
    ['Marital status', 'profile_marital_status'],
    ['Age', 'derived:age_from_dob'],
    ['Gross monthly income (R)', 'profile_gross_monthly_income'],
    ['Net income', 'profile_net_monthly_income'],
    ['Retirement age', 'profile_retirement_age'],
    ['Spouse name', 'profile_spouse_name'],
    ['Full name of spouse', 'profile_spouse_name'],
    ['Number of dependants', 'derived:dependant_count'],
    ['Existing life cover', 'risk_life_cover_total'],
    // How forms made with Adobe's designer name their boxes.
    ['topmostSubform[0].Page2[0].ClientSurname[0]', 'profile_last_name'],
    ['form1[0].#subform[3].Section_2[0].TextField_Surname[0]', 'profile_last_name'],
    ['2.3 Surname', 'profile_last_name'],
  ])('"%s" is linked', (name, canonicalKey) => {
    expect(linkOf(name)).toBe(canonicalKey);
  });
});

describe('a box about somebody or something else', () => {
  it.each([
    'Spouse ID number',
    'SpouseIDNumber',
    'spouseidnumber',
    'Beneficiary 1 first name',
    'Beneficiaries[0].Surname[0]',
    'Nominee email address',
    'Date of birth of child',
    'Adviser email address',
    'Broker full name',
    'Representative surname',
    'Employer telephone number',
    'Company tax number',
    'Trust tax number',
    'Trustee ID number',
    'Cessionary ID number',
    'Account holder ID number',
    'Doctor telephone',
    'Contact person cell number',
    'Second life assured date of birth',
    'Joint applicant surname',
    'Applicant 2 surname',
    'Surname_2',
    'Row2.Surname',
    'Page1[0].Surname[1]',
    'Maiden surname',
    'Previous surname',
    'Work telephone',
    'Tel (h)',
    'Alternative email address',
    'Country of issue of passport number',
    'Age next birthday',
    'Automobile',
    'Life cover required',
    'Initials and surname',
    'Name',
    'Tax',
    'Date',
  ])('"%s" is left to a person', (name) => {
    expect(linkOf(name)).toBeUndefined();
  });

  it('is left alone when only the name of the box says so', () => {
    expect(suggestTemplateFieldMapping({ name: 'Spouse_ID', label: 'ID number' })).toBeUndefined();
  });
});

describe('autoMapTemplateFields', () => {
  const box = (name: string, canonicalKey?: string) => ({ name, label: name, canonicalKey });

  it('links what it can and counts it', () => {
    const { fields, assignedCount } = autoMapTemplateFields([
      box('FirstName'),
      box('Spouse ID number'),
      box('DOB'),
    ]);
    expect(fields.map((field) => field.canonicalKey)).toEqual([
      'profile_first_name',
      undefined,
      'profile_date_of_birth',
    ]);
    expect(assignedCount).toBe(2);
  });

  it('keeps a link that is there when only the open boxes are asked for', () => {
    const boxes = [box('First Name', 'derived:full_name'), box('DOB')];
    expect(
      autoMapTemplateFields(boxes, { onlyUnmapped: true }).fields.map((f) => f.canonicalKey),
    ).toEqual(['derived:full_name', 'profile_date_of_birth']);
    expect(autoMapTemplateFields(boxes).fields[0].canonicalKey).toBe('profile_first_name');
  });
});
