import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { validateField } from '../singleClientFormModel';

describe('single client identity and contact rules', () => {
  it.each(['firstName', 'lastName'])('requires a meaningful %s after trimming', (field) => {
    expect(validateField(field, '   ', {})).toMatch(/required/);
    expect(validateField(field, ' A ', {})).toMatch(/at least 2/);
  });

  it.each(['firstName', 'lastName', 'middleName', 'preferredName'])(
    'accepts accents and punctuation in %s but rejects digits',
    (field) => {
      expect(validateField(field, "  Zoë O'Neil-Smith  ", {})).toBeUndefined();
      expect(validateField(field, 'Jo3', {})).toMatch(/only letters/);
    },
  );

  it.each([
    ['emailAddress', 'no-domain@', /valid email/],
    ['alternativeEmail', 'no-at-sign.test', /valid email/],
    ['cellphoneNumber', '123', /valid phone/],
    ['whatsappNumber', '082 CALL NOW', /valid phone/],
    ['taxNumber', '123456789A', /10 digits/],
    ['taxNumber', '12345678901', /10 digits/],
  ] as const)('rejects invalid %s (%s)', (field, value, message) => {
    expect(validateField(field, value, {})).toMatch(message);
  });

  it('compares email addresses independently of case and whitespace', () => {
    const data = { emailAddress: '  Lee@Example.test ' };
    expect(validateField('alternativeEmail', ' lee@example.TEST ', data)).toMatch(/different/);
    expect(validateField('alternativeEmail', 'other@example.test', data)).toBeUndefined();
    expect(validateField('alternativeEmail', 'other@example.test', {})).toBeUndefined();
  });

  it('limits passport length without applying the South African ID checksum', () => {
    const passport = (value: string) => validateField('idNumber', value, { idType: 'passport' });
    expect(passport(' AB12 ')).toMatch(/too short/);
    expect(passport('AB123')).toBeUndefined();
    expect(passport('A'.repeat(20))).toBeUndefined();
    expect(passport('A'.repeat(21))).toMatch(/too long/);
  });

  it.each(['', 'Female', 'Other', 'Prefer not to say'])(
    'allows a matching ID with gender set to "%s"',
    (gender) => {
      expect(
        validateField('idNumber', '9001010000080', {
          idType: 'sa_id',
          gender,
          dateOfBirth: '1990-01-01',
        }),
      ).toBeUndefined();
    },
  );

  it('restricts postal codes to four digits only for a South African address', () => {
    const check = (value: string, country = 'South Africa') =>
      validateField('residentialPostalCode', value, { residentialCountry: country });
    expect(check('0123')).toBeUndefined();
    expect(check('123')).toMatch(/4 digits/);
    expect(check('NW1 6XE')).toMatch(/4 digits/);
    expect(check('NW1 6XE', 'United Kingdom')).toBeUndefined();
  });
});

describe('a date of birth on 2 June 2026', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 2, 12));
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it.each([
    ['not a date', /Invalid date/],
    ['2026-06-03', /future/],
    ['1905-06-02', /verify/],
  ] as const)('rejects %s with the appropriate reason', (date, error) => {
    expect(validateField('dateOfBirth', date, {})).toMatch(error);
  });

  // A child is a client too, usually on a parent's email address.
  it.each(['2026-06-02', '2015-05-06', '1906-06-02'])('accepts %s', (date) => {
    expect(validateField('dateOfBirth', date, {})).toBeUndefined();
  });
});
