import { describe, expect, it } from 'vitest';
import { internationalNumber, withoutTrunkZero } from '../phone';

describe('a number typed beside its country code', () => {
  it.each([
    ['+27', '082 123 4567', '+27821234567'],
    ['+27', '82-123-4567', '+27821234567'],
    ['+27', '(012) 345 6789', '+27123456789'],
    ['+27', '+27 82 123 4567', '+27821234567'],
    ['+27', '+27 082 123 4567', '+27821234567'],
    ['+27', '27821234567', '+27821234567'],
    ['+27', '0027 82 123 4567', '+27821234567'],
    // 027 is the area code of Vredendal, not the country once more.
    ['+27', '027 213 1234', '+27272131234'],
    ['', '0821234567', '+27821234567'],
    ['+44', '07700 900123', '+447700900123'],
    ['+264', '081 123 4567', '+264811234567'],
    ['+39', '06 1234 5678', '+390612345678'],
    // Another country's number, typed in full while the list still says +27.
    ['+27', '+44 7700 900123', '+447700900123'],
  ])('%s and "%s" is %s', (code, typed, expected) => {
    expect(internationalNumber(code, typed)).toBe(expected);
  });

  it.each([
    ['+27', ''],
    ['+27', 'none'],
    ['+27', '082 123'],
    ['+27', '082 123 4567 8'],
    ['+44', '0123'],
    ['+44', '0123456789012345'],
  ])('%s and "%s" is not a number', (code, typed) => {
    expect(internationalNumber(code, typed)).toBe('');
  });
});

it('reads the numbers that sign-ups stored with a 0 behind the country code', () => {
  expect(withoutTrunkZero('+270821234567')).toBe('+27821234567');
  expect(withoutTrunkZero('+27821234567')).toBe('+27821234567');
  expect(withoutTrunkZero('0821234567')).toBe('0821234567');
});
