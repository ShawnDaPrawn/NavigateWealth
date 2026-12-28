import { describe, expect, it } from 'vitest';
import { countryOfNewAddress, isAnswer, smokingAnswer, yesOrNo } from '../unanswered';

describe('isAnswer', () => {
  it('does not take what the forms filled in for something the client said', () => {
    expect(isAnswer('maritalStatus', 'single')).toBe(false);
    expect(isAnswer('employmentStatus', 'employed')).toBe(false);
    expect(isAnswer('maritalStatus', '')).toBe(false);
    expect(isAnswer('maritalStatus', undefined)).toBe(false);
  });

  it('takes everything else as said', () => {
    expect(isAnswer('maritalStatus', 'married')).toBe(true);
    expect(isAnswer('nationality', 'Namibia')).toBe(true);
    // Only in the field that the forms filled in with it.
    expect(isAnswer('idCountry', 'South Africa')).toBe(true);
    expect(isAnswer('height', 0)).toBe(true);
  });
});

describe('smokingAnswer', () => {
  it.each([
    [{}, undefined],
    // Stored by itself for everybody whose application was approved.
    [{ smokerStatus: false }, undefined],
    [{ formerSmoker: false }, undefined],
    [{ smokerStatus: false, formerSmoker: false }, 'never'],
    [{ smokerStatus: false, formerSmoker: true }, 'former'],
    [{ formerSmoker: true }, 'former'],
    [{ smokerStatus: true }, 'current'],
    [{ smokerStatus: true, formerSmoker: false }, 'current'],
  ])('%j says %s', (record, answer) => {
    expect(smokingAnswer(record)).toBe(answer);
  });
});

it('shows a stored yes or no, and nothing while nobody has answered', () => {
  expect([true, false, undefined, null].map(yesOrNo)).toEqual(['yes', 'no', '', '']);
});

describe('countryOfNewAddress', () => {
  it('comes with the first part of an address, for that address alone', () => {
    expect(countryOfNewAddress({}, 'residentialCity', 'Irene')).toEqual({
      residentialCountry: 'South Africa',
    });
    const home = { residentialCity: 'Irene', residentialCountry: 'South Africa' };
    expect(countryOfNewAddress(home, 'workSuburb', 'Hatfield')).toEqual({
      workCountry: 'South Africa',
    });
  });

  it.each([
    ['a country that is on file', { residentialCountry: 'Namibia' }, 'residentialCity', 'Windhoek'],
    // Somebody took it out while typing the rest.
    ['a country taken out', { residentialCity: 'Windhoek' }, 'residentialPostalCode', '10005'],
    ['an emptied field', {}, 'residentialCity', ''],
    ['the country itself', {}, 'residentialCountry', 'Namibia'],
    ['any other field', {}, 'employmentStatus', 'employed'],
  ])('leaves alone %s', (_what, profile, field, value) => {
    expect(countryOfNewAddress(profile, field, value)).toEqual({});
  });
});
