/**
 * Starting the questionnaire from the client's profile: what is carried
 * over, and what is left for the person to answer.
 *
 * Run: npx vitest run src/utils/wills/__tests__/prefillFromProfile.test.ts
 */
import { describe, expect, it } from 'vitest';

import { readQuestionnaire } from '../../../shared/wills/questionnaire/reading';
import { emptyWorking, readWorking } from '../../../shared/wills/questionnaire/working';
import { hasAnswers, prefillFromProfile, type ProfileForWill } from '../prefillFromProfile';

const PROFILE: ProfileForWill = {
  firstName: 'Thandi',
  middleName: ' Nomsa ',
  lastName: 'Mokoena',
  dateOfBirth: '1980-01-01',
  idNumber: '8001015009087',
  passportNumber: 'A01234567',
  maritalStatus: 'married',
  maritalRegime: 'antenuptial-with-accrual',
  residentialAddressLine1: '12 Jacaranda Street',
  residentialAddressLine2: '',
  residentialSuburb: 'Brooklyn',
  residentialCity: 'Pretoria',
  residentialProvince: 'Gauteng',
  residentialPostalCode: '0181',
  residentialCountry: 'South Africa',
  familyMembers: [
    {
      id: 'x1',
      fullName: 'Sipho Mokoena',
      relationship: 'spouse',
      dateOfBirth: '1965-07-12',
      idPassportNumber: '6507125123081',
    },
    {
      id: 'x2',
      fullName: 'Naledi Mokoena',
      relationship: 'child',
      dateOfBirth: '2016-04-02',
      idPassportNumber: '',
    },
    { id: 'x3', fullName: 'Aunt Grace', relationship: 'other', idPassportNumber: 'ZW998877' },
  ],
};

describe('prefillFromProfile', () => {
  it('carries over who the person is and where they live', () => {
    expect(prefillFromProfile(PROFILE).testator).toEqual({
      fullName: 'Thandi Nomsa Mokoena',
      idType: 'sa_id',
      idNumber: '8001015009087',
      dateOfBirth: '1980-01-01',
      address: '12 Jacaranda Street, Brooklyn, Pretoria, Gauteng, 0181, South Africa',
      domicile: '',
    });
  });

  it('uses the passport only when there is no identity number', () => {
    const working = prefillFromProfile({ ...PROFILE, idNumber: '' });
    expect(working.testator).toMatchObject({ idType: 'passport', idNumber: 'A01234567' });
  });

  it('carries over the family, with the spouse as the spouse', () => {
    const working = prefillFromProfile(PROFILE);
    expect(working.people).toEqual([
      {
        id: 'person-1',
        kind: 'person',
        fullName: 'Sipho Mokoena',
        relationship: 'spouse',
        idType: 'sa_id',
        idNumber: '6507125123081',
        dateOfBirth: '1965-07-12',
        registrationNumber: '',
        hasDisability: false,
      },
      expect.objectContaining({ id: 'person-2', relationship: 'child', dateOfBirth: '2016-04-02' }),
      // "Other" says nothing a will can use, and the number is no SA identity number.
      expect.objectContaining({
        id: 'person-3',
        relationship: '',
        idType: 'passport',
        idNumber: 'ZW998877',
        dateOfBirth: '',
      }),
    ]);
    expect(working.marital).toEqual({
      status: 'married',
      marriageType: '',
      regime: 'accrual',
      partnerPersonIds: ['person-1'],
      maintenanceOrder: null,
    });
  });

  it.each([
    ['community-of-property', 'in_community', ''],
    ['antenuptial', 'no_accrual', ''],
    ['antenuptial-with-accrual', 'accrual', ''],
    ['customary-marriage', '', 'customary'],
    // The staff editor's codes, and the words of the application form.
    ['in_community', 'in_community', ''],
    ['out_community_no_accrual', 'no_accrual', ''],
    ['Out of Community of Property (with accrual)', 'accrual', ''],
    ['something else', '', ''],
  ])('reads the profile’s "%s" as regime "%s", marriage "%s"', (regime, expected, marriage) => {
    const { marital } = prefillFromProfile({ ...PROFILE, maritalRegime: regime });
    expect(marital.regime).toBe(expected);
    expect(marital.marriageType).toBe(marriage);
  });

  it('makes the profile’s spouse the partner of someone with a life partner', () => {
    const working = prefillFromProfile({ ...PROFILE, maritalStatus: 'life-partner' });
    expect(working.marital).toMatchObject({
      status: 'life_partner',
      regime: '',
      partnerPersonIds: ['person-1'],
    });
    expect(working.people[0].relationship).toBe('life_partner');
  });

  it('reads the answers of an approved application', () => {
    const working = prefillFromProfile({
      ...PROFILE,
      maritalStatus: 'Married',
      residentialProvince: 'western-cape',
      familyMembers: [{ id: 's', fullName: 'Sipho Mokoena', relationship: 'Spouse' }],
    });
    expect(working.marital).toMatchObject({ status: 'married', partnerPersonIds: ['person-1'] });
    expect(working.people[0].relationship).toBe('spouse');
    expect(working.testator.address).toContain('Western Cape');
  });

  it('names no partner, and no marriage, for someone who is not in one', () => {
    for (const maritalStatus of ['single', 'divorced', 'widowed', 'engaged', undefined]) {
      const working = prefillFromProfile({ ...PROFILE, maritalStatus });
      expect(working.marital.partnerPersonIds).toEqual([]);
      expect(working.marital.regime).toBe('');
      // A will cannot call someone a spouse on the word of an old profile row.
      expect(working.people[0].relationship).toBe('');
    }
    expect(prefillFromProfile({ ...PROFILE, maritalStatus: 'engaged' }).marital.status).toBe('');
  });

  it('leaves out a family member with no name and a date that is not one', () => {
    const working = prefillFromProfile({
      familyMembers: [
        { fullName: ' ' },
        null,
        'Sipho',
        { fullName: 'Lerato Mokoena', relationship: 'sibling', dateOfBirth: '12/06/1985' },
      ],
    });
    expect(
      working.people.map((person) => [person.id, person.fullName, person.dateOfBirth]),
    ).toEqual([['person-4', 'Lerato Mokoena', '']]);
  });

  it('answers nothing the profile does not state', () => {
    const working = prefillFromProfile(PROFILE);
    const rest = { ...working, testator: undefined, people: undefined, marital: undefined };
    const empty = { ...emptyWorking(), testator: undefined, people: undefined, marital: undefined };
    expect(rest).toEqual(empty);
  });

  it.each([
    ['no profile', null],
    ['nothing', undefined],
    ['an empty profile', {}],
    ['fields of the wrong type', { firstName: 4, familyMembers: 'none', dateOfBirth: 19800101 }],
  ])('gives an unanswered questionnaire for %s', (_name, profile) => {
    expect(prefillFromProfile(profile as ProfileForWill)).toEqual(emptyWorking());
  });

  it('gives a working copy the server can keep and the questionnaire can read', () => {
    const working = prefillFromProfile(PROFILE);
    expect(readWorking(JSON.parse(JSON.stringify(working)))).toEqual(working);
    const reading = readQuestionnaire(working, '2026-12-12');
    expect(reading.answers).toBeNull();
    expect(reading.steps).toContain('guardians');
    expect(reading.gaps.map((gap) => gap.field)).toEqual(
      expect.arrayContaining([
        'testator.domicile',
        'marital.marriageType',
        'people.person-3.relationship',
      ]),
    );
  });
});

describe('hasAnswers', () => {
  it('is false for a questionnaire nobody has touched, and true once one answer is given', () => {
    expect(hasAnswers(emptyWorking())).toBe(false);
    expect(hasAnswers(prefillFromProfile({}))).toBe(false);
    expect(hasAnswers(prefillFromProfile({ firstName: 'Thandi' }))).toBe(true);
    expect(hasAnswers({ ...emptyWorking(), hasBequests: false })).toBe(true);
  });
});
