/**
 * Reading a verification code the way a person types it from paper.
 *
 * Run: npx vitest run src/shared/wills/__tests__/verificationCode.test.ts
 */
import { describe, expect, it } from 'vitest';

import { readVerificationCode, VERIFICATION_CODE } from '../verificationCode';

const PRINTED = 'NW-7K3M-Q9TD-X2HP';

describe('reading a typed verification code', () => {
  it('reads the code as it is printed', () => {
    expect(readVerificationCode(PRINTED)).toBe(PRINTED);
  });

  it.each([
    ['in small letters', 'nw-7k3m-q9td-x2hp'],
    ['with no dashes', 'NW7K3MQ9TDX2HP'],
    ['with spaces for dashes', 'NW 7K3M Q9TD X2HP'],
    ['with spaces around it', '  NW-7K3M-Q9TD-X2HP \n'],
    ['with a long dash', 'NW–7K3M–Q9TD–X2HP'],
    ['with the NW left off', '7K3M-Q9TD-X2HP'],
    ['with the NW left off and no dashes', '7k3mq9tdx2hp'],
  ])('reads it %s', (_how, typed) => {
    expect(readVerificationCode(typed)).toBe(PRINTED);
  });

  it('reads I and L as 1 and O as 0, as they look on paper', () => {
    expect(readVerificationCode('NW-O1I2-L3o4-i5l6')).toBe('NW-0112-1304-1516');
  });

  it('reads a code whose own letters begin NW when the prefix is left off', () => {
    expect(readVerificationCode('NW12-3456-789A')).toBe('NW-NW12-3456-789A');
    expect(readVerificationCode('NW-NW12-3456-789A')).toBe('NW-NW12-3456-789A');
  });

  it.each([
    ['nothing', ''],
    ['one character short', 'NW-7K3M-Q9TD-X2H'],
    ['one character long', 'NW-7K3M-Q9TD-X2HPP'],
    ['a letter the alphabet does not have', 'NW-7K3M-Q9TD-X2HU'],
    ['another prefix', 'XX-7K3M-Q9TD-X2HP'],
    ['a fingerprint', 'a'.repeat(64)],
    ['a code buried in a long text', `${'-'.repeat(40)}${PRINTED}`],
  ])('does not read %s as a code', (_what, typed) => {
    expect(readVerificationCode(typed)).toBeNull();
  });

  it('only ever returns a code the table would accept', () => {
    for (const typed of [PRINTED, '7k3m q9td x2hp', 'NW-O1I2-L3o4-i5l6']) {
      expect(readVerificationCode(typed)).toMatch(VERIFICATION_CODE);
    }
  });
});
