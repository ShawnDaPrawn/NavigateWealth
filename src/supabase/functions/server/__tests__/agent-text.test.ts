// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  cardText,
  carriesSecret,
  recordWithoutNumbers,
  tableWithoutNumbers,
  withoutContacts,
  withoutNumbers,
} from '../agent-text.ts';

describe('how to reach someone, typed in a form', () => {
  it.each([
    ['Mail thandi.n+work@mail.example.co.za please', 'Mail [email removed] please'],
    ['Write to <thandi@example.com>, or call', 'Write to <[email removed]>, or call'],
    ['Call 082 555 0187 after 5', 'Call [phone number removed] after 5'],
    ['0825550187', '[phone number removed]'],
    ['(082) 555-0187', '([phone number removed]'],
    ['Call +27 (0)82 555 0187.', 'Call [phone number removed].'],
    ['27825550187 or 0027 82 555 0187', '[phone number removed] or [phone number removed]'],
    ['+44 20 7946 0958', '[phone number removed]'],
  ])('is taken out of "%s"', (text, expected) => {
    expect(withoutContacts(text)).toBe(expected);
  });

  it.each([
    'Meet on 2026-12-31 at 10:00, or 01-12-2026 10:00',
    'Cover of R1 250 000 from 1 March 2027, policy 4471 2290',
    'Retire @ 60 with R0.00 owing',
  ])('leaves "%s" as it is', (text) => {
    expect(withoutContacts(text)).toBe(text);
  });
});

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
    ['Account opened 2024-03-01 62812345678', 'Account opened 2024-03-01 [number removed]'],
    ['account_number: 62812345678', 'account_number: [number removed]'],
    ['client_tax_no=1234567890', 'client_tax_no=[number removed]'],
    [
      '{"accountNumber":"62812345678","taxNumber":1234567890}',
      '{"accountNumber":"[number removed]","taxNumber":[number removed]}',
    ],
    ['"account": {"number": "62812345678"}', '"account": {"number": "[number removed]"}'],
    ['Passport C01X00T47 expires soon', 'Passport [number removed] expires soon'],
    ['Passport C0123456X7', 'Passport [number removed]'],
    ['Bank account GB29NWBK60161331926819', 'Bank account [number removed]'],
    ['SARS ref PAYE7201234567', 'SARS ref [number removed]'],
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
    'Investment account value R1 250 000, or R 1 250 000 with interest',
    'Bank charges R 1 250 000',
    'Paid 1234567 on the invoice',
    'SARS VAT201 and EMP501 forms',
    'Bank_statement_31Dec2026.pdf',
    'Tax return 2026Q1, bank charges R1 250 000pm',
  ])('leaves what the work needs: "%s"', (text) => {
    expect(withoutNumbers(text)).toBe(text);
  });
});

describe('a table on its way to an agent', () => {
  it('takes the numbers out of a column headed as one, and leaves the others', () => {
    const table = [
      'Example Bank statement export',
      'Name;"Account number";Policy number;ID/Passport no;Joined',
      '"Person, A";62812345678;9012345678;M00123456;2026-12-22',
      'Person B;;9012345679;;',
      'Person C;"62899999999";9012345680;8001015009087;2026-12-22',
      'Person D;;9012345681;"C01X00T47";2026-12-22',
    ].join('\r\n');
    expect(tableWithoutNumbers(table).split('\r\n').slice(1)).toEqual([
      'Name;"Account number";Policy number;ID/Passport no;Joined',
      '"Person, A";[number removed];9012345678;[number removed];2026-12-22',
      'Person B;;9012345679;;',
      'Person C;"[number removed]";9012345680;[number removed];2026-12-22',
      'Person D;;9012345681;"[number removed]";2026-12-22',
    ]);
  });
  it('knows a heading from a file made by a computer, and a label beside its number', () => {
    expect(tableWithoutNumbers('id,bank_account_no,holder\n1,4056789012,A')).toBe(
      'id,bank_account_no,holder\n1,[number removed],A',
    );
    expect(tableWithoutNumbers('Account number,62812345678\nDate,Amount')).toBe(
      'Account number,[number removed]\nDate,Amount',
    );
  });
});

describe('text an agent or a person writes for the other', () => {
  it.each([
    'Password: hunter2',
    'the password is hunter2',
    'OTP 123456',
    'nwvc_abcdefghijklmnop',
    '{"password":"hunter2"}',
    'portal_password=hunter2',
    'accessToken: abc',
  ])('may not carry a secret: "%s"', (text) => expect(carriesSecret(text)).toBe(true));
  it.each(['Signed in with the saved login', 'The token is expired', 'Reset the password first'])(
    'may talk about one: "%s"',
    (text) => expect(carriesSecret(text)).toBe(false),
  );
});

it('takes them out of a record by the name of the field they are in', () => {
  expect(
    recordWithoutNumbers({
      name: 'Lee Day',
      idNumber: 8001015009087,
      phone: '082 123 4567',
      bank: { accountNumbers: ['62812345678', 4056789012] },
      passport2: 'A01234567',
      'Policy Number': '9012345678',
      value: 1250000,
      active: true,
      notes: [{ text: 'Tax ref 0123456789' }, null],
    }),
  ).toEqual({
    name: 'Lee Day',
    idNumber: '[number removed]',
    phone: '082 123 4567',
    bank: { accountNumbers: ['[number removed]', '[number removed]'] },
    passport2: '[number removed]',
    'Policy Number': '9012345678',
    value: 1250000,
    active: true,
    notes: [{ text: 'Tax ref [number removed]' }, null],
  });
});

it('empties a field that is named as such a number, whatever the number looks like', () => {
  expect(
    recordWithoutNumbers({
      'Passport Number': 'C01X00T47',
      'ID/Passport (spouse)': 'AB-12 34X',
      'Tax Reference Number': 'T 12/34-5X',
      passport: { number: 'X1Y2Z3', country: 'Exampleland', expires: '2031-05-01' },
      account: { numbers: ['12-34-56'], balance: 1250000 },
      'Savings account': 'R1 250 000',
      'Tax Type': 'Income tax 2026',
      idType: 'Passport',
      id: 7,
    }),
  ).toEqual({
    'Passport Number': '[number removed]',
    'ID/Passport (spouse)': '[number removed]',
    'Tax Reference Number': '[number removed]',
    passport: { number: '[number removed]', country: 'Exampleland', expires: '2031-05-01' },
    account: { numbers: ['[number removed]'], balance: 1250000 },
    'Savings account': 'R1 250 000',
    'Tax Type': 'Income tax 2026',
    idType: 'Passport',
    id: 7,
  });
});

it.each([
  ['Call the client about ID 8001015009087', 'Call the client about ID [number removed]'],
  ['Reset their password for them', 'Reset their password for them'],
  ['Portal\nPassword: hunter2', '[left out: it may hold a password or code]'],
  ['Password:\nhunter2', '[left out: it may hold a password or code]'],
])('reads %j on a card as %j', (text, shown) => {
  expect(cardText(text)).toBe(shown);
});
