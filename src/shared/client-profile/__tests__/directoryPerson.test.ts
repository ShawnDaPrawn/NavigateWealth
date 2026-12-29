import { describe, expect, it } from 'vitest';
import { directoryPerson, isClosedAccount } from '../directoryPerson';

describe('directoryPerson', () => {
  it('takes what was corrected on the profile before the copies of the first day', () => {
    const client = {
      name: 'Ada Oldname',
      user_metadata: { firstName: 'Ada', surname: 'Oldname', dateOfBirth: '1990-01-01' },
      profile: {
        lastName: 'Newname',
        idNumber: ' 9002020000081 ',
        dateOfBirth: '1990-02-02',
        personalInformation: {
          firstName: 'Ada-Mae',
          lastName: 'Oldname',
          dateOfBirth: '1990-01-01',
        },
      },
    };
    expect(directoryPerson(client)).toEqual({
      firstName: 'Ada-Mae',
      lastName: 'Newname',
      name: 'Ada-Mae Newname',
      idNumber: '9002020000081',
      dateOfBirth: '1990-02-02',
    });
  });

  it('falls back to the account, then to the name in one piece, and invents nothing', () => {
    const account = { user_metadata: { firstName: 'Sam', surname: 'Example' }, name: 'Other' };
    expect(directoryPerson(account).name).toBe('Sam Example');
    expect(directoryPerson({ name: 'Ada van der Example', profile: null })).toMatchObject({
      firstName: 'Ada',
      lastName: 'van der Example',
    });
    expect(directoryPerson({ profile: { idNumber: '', passportNumber: 'P-1' } })).toEqual({
      firstName: '',
      lastName: '',
      name: '',
      idNumber: 'P-1',
      dateOfBirth: undefined,
    });
  });
});

describe('isClosedAccount', () => {
  it.each([
    [{ deleted: true }, true],
    [{ suspended: true }, true],
    [{ account_status: 'closed' }, true],
    [{ account_status: 'approved', deleted: false, suspended: false }, false],
    [{ account_status: null }, false],
  ])('%j: %s', (client, closed) => {
    expect(isClosedAccount(client)).toBe(closed);
  });
});
