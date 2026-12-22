// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { carriesSecret, withoutNumbers } from '../agent-text.ts';

describe('text on its way to an agent', () => {
  it.each([
    ['Her ID is 8001015009087.', 'Her ID is [number removed].'],
    ['800101 5009 08 7 on the form', '[number removed] on the form'],
    ['Tax ref no. 012 345 6789', 'Tax ref no. [number removed]'],
    ['Bank account 62812345678 at FNB', 'Bank account [number removed] at FNB'],
    ['Acc no: 4056 7890 12', 'Acc no: [number removed]'],
    ['Passport A01234567 expires soon', 'Passport [number removed] expires soon'],
    ['Account opened 2024-03-01: 62812345678', 'Account opened 2024-03-01: [number removed]'],
    ['Account number:\n62812345678\nPaid', 'Account number:\n[number removed]\nPaid'],
    ['Tax reference no \n 0123456789', 'Tax reference no \n [number removed]'],
    ['ID 8 0 0 1 0 1 5 0 0 9 0 8 7 signed', 'ID [number removed] signed'],
  ])('takes an identity, tax or bank number out of "%s"', (text, expected) => {
    expect(withoutNumbers(text)).toBe(expected);
  });

  it.each([
    'The unit trust account ending 4471, quarter ending 31 December 2026',
    'Policy number 9012345678 pays R1 250 000 on 2027-01-31',
    'The account was opened on 2026-12-20 at 10:30',
    'Bank statements 2025-2026 and tax certificate for the year to 28-02-2026',
    'Call 082 123 4567',
    'Call the bank\nPolicy 9012345678 is paid up',
    'Date signed 2 2 1 2 2 0 2 6',
    'Bank statement\n2026-12-22',
  ])('leaves what the work needs: "%s"', (text) => {
    expect(withoutNumbers(text)).toBe(text);
  });
});

describe('text an agent or a person writes for the other', () => {
  it.each(['Password: hunter2', 'the password is hunter2', 'OTP 123456', 'nwvc_abcdefghijklmnop'])(
    'may not carry a secret: "%s"',
    (text) => expect(carriesSecret(text)).toBe(true),
  );
  it.each(['Signed in with the saved login', 'The token is expired', 'Reset the password first'])(
    'may talk about one: "%s"',
    (text) => expect(carriesSecret(text)).toBe(false),
  );
});
