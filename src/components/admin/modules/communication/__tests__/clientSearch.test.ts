import { describe, expect, it } from 'vitest';
import { matchesClientSearch } from '../clientSearch';
import type { Client } from '../types';

const client = {
  id: 'c1',
  firstName: 'Ann',
  surname: 'Botha',
  email: 'ann1982@example.com',
  phone: '+27 82 123 4567',
} as Client;

describe('matchesClientSearch', () => {
  it.each([
    'ann',
    'BOTHA',
    'ann botha',
    'botha ann',
    '@example',
    '1982',
    '082 123 4567',
    '+27821234567',
    '4567',
  ])('finds the client by %s', (search) => expect(matchesClientSearch(client, search)).toBe(true));

  it.each(['carol', '083 123', '0', 'n b 4567'])('does not find the client by %s', (search) =>
    expect(matchesClientSearch({ ...client, email: 'a@x.com' }, search)).toBe(false),
  );

  it('copes with a client without a phone number', () => {
    expect(matchesClientSearch({ ...client, phone: undefined }, '082')).toBe(false);
  });
});
