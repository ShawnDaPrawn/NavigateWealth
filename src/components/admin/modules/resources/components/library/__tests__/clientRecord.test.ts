/**
 * A chosen client's details, read from either shape of client record that
 * production holds, as the record keys a form's boxes link to.
 */
import { describe, expect, it } from 'vitest';
import type { FormBlock } from '../../../builder/types';
import { recordBoxes, recordValues, type PickedClient } from '../clientRecord';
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

describe('prefillData', () => {
  it('puts the record keys beside the names a letter fills', () => {
    const data = prefillData({ ...base, profile: { phoneNumber: '0825550142' } });
    expect(data.profile_full_name).toBe('Thandi Mokoena');
    expect(data.profile_phone_number).toBe('0825550142');
    expect(data['client.phone']).toBe('0825550142');
    expect(data['client.name']).toBe('Thandi Mokoena');
  });
});

describe('recordBoxes', () => {
  const grid = (id: string, fields: Array<{ label: string; key?: string }>): FormBlock =>
    ({ id, type: 'field_grid', data: { fields } }) as unknown as FormBlock;

  it('lists each record key once, named by the first question that asks for it', () => {
    const boxes = recordBoxes([
      [
        grid('a', [
          { label: 'First name', key: 'profile_first_name' },
          { label: 'Office landline (optional)' },
          { label: 'Your reference', key: 'yourReference' },
        ]),
      ],
      [
        grid('b', [
          { label: 'Client full name', key: 'profile_full_name' },
          { label: 'Name', key: 'profile_first_name' },
        ]),
      ],
    ]);
    expect(boxes).toEqual([
      { key: 'profile_first_name', label: 'First name' },
      { key: 'profile_full_name', label: 'Client full name' },
    ]);
  });
});
