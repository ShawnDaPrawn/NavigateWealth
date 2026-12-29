import { expect, it } from 'vitest';
import { recipientsToFinish } from '../recipients';

const thandi = { name: 'Thandi', email: ' thandi@example.com ', role: 'Client' };

it.each([
  ['nobody is missing anything', [thandi], null],
  ['a place of a template is still empty', [{ name: '', email: '', role: 'Witness' }], 'Witness'],
  ['an address is half typed', [thandi, { name: 'Pieter', email: 'pieter@' }], 'Pieter'],
  ['a name is missing', [{ name: ' ', email: 'a@b.co', role: 'Client' }], 'a@b.co'],
  ['two are missing something', [{ name: 'Ann' }, { role: 'Witness' }], 'Ann, Witness'],
  ['nothing at all is known', [{}, { name: 4 }], 'every recipient'],
])('knows that %s', (_case, recipients, who) => {
  expect(recipientsToFinish(recipients)).toBe(
    who && `Add a name and a valid email address for ${who}.`,
  );
});
