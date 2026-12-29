import { describe, expect, it } from 'vitest';
import { willPrefill } from '../willPrefill';

describe('willPrefill', () => {
  it('takes the latest answers, not the ones from sign-up or in the client’s keys', () => {
    const { personalDetails } = willPrefill(
      {
        lastName: 'Married-Name',
        dateOfBirth: '1988-02-02',
        maritalStatus: 'married',
        maritalRegime: 'out_community_accrual',
        personalInformation: {
          firstName: 'Ali',
          lastName: 'Maiden-Name',
          dateOfBirth: '1988-01-01',
          maritalStatus: 'single',
        },
        familyMembers: [
          { fullName: 'Kim Child', relationship: 'child' },
          { fullName: 'Sam Spouse', relationship: 'spouse', idPassportNumber: 'P-7' },
        ],
      },
      { profile_last_name: 'Key-Name', profile_id_number: '8802020000088' },
    );
    expect(personalDetails).toMatchObject({
      fullName: 'Ali Married-Name',
      dateOfBirth: '1988-02-02',
      maritalStatus: 'married_anc',
      spouseName: 'Sam Spouse',
      spouseIdNumber: 'P-7',
      idNumber: '8802020000088',
    });
  });

  it('offers the family as beneficiaries without a share', () => {
    const familyMembers = [{ fullName: 'Kim Child', relationship: 'child' }, {}];
    const { beneficiaries } = willPrefill({ familyMembers }, null);
    expect(beneficiaries).toEqual([
      expect.objectContaining({ name: 'Kim Child', relationship: 'Child', percentage: 0 }),
      expect.objectContaining({ name: '', idNumber: '', percentage: 0 }),
    ]);
    expect(new Set(beneficiaries.map(({ id }) => id)).size).toBe(2);
  });

  it('starts with the client’s name alone when only that is known', () => {
    expect(willPrefill(null, {}, 'Ali Example')).toEqual({
      personalDetails: {
        fullName: 'Ali Example',
        idNumber: '',
        dateOfBirth: '',
        maritalStatus: 'single',
        spouseName: '',
        spouseIdNumber: '',
        physicalAddress: '',
      },
      beneficiaries: [],
    });
  });
});
