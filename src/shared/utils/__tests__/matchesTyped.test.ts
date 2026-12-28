import { describe, expect, it } from 'vitest';
import { matchesTyped } from '../matchesTyped';

const details = [
  'Bongani',
  'van der Nkosi',
  'bongani@example.test',
  undefined,
  null,
  '8506155012089',
];

describe('matchesTyped', () => {
  it.each([
    'bongani',
    'Bongani van der Nkosi',
    'nkosi bon',
    'Nkosi  Bongani ',
    '@EXAMPLE',
    '850615 5012 08 9',
    '',
    '  ',
  ])('finds somebody by "%s"', (typed) => expect(matchesTyped(typed, details)).toBe(true));

  it.each(['Bongani Dlamini', 'nkosii', 'undefined', 'null'])(
    'does not find them by "%s"',
    (typed) => expect(matchesTyped(typed, details)).toBe(false),
  );

  it('does not read two details as one word', () => {
    expect(matchesTyped('annbotha', ['Ann', 'Botha'])).toBe(false);
  });
});
