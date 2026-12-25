// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('../vasco-client-record.ts', () => ({
  profileText: (profile: Record<string, unknown>, name: string) => {
    const nested = profile.personalInformation as Record<string, unknown> | undefined;
    return String(profile[name] ?? nested?.[name] ?? '');
  },
}));

import type { Client } from '../client-management-types.ts';
import { clientFinder, matchClient } from '../client-match.ts';

const client = (id: string, name: string, more: Partial<Client> = {}) => {
  const [firstName, lastName] = name.split('/');
  return { id, firstName, lastName, email: `${id}@example.com`, ...more } as Client;
};
const profile = (fields: Record<string, unknown>) => fields as unknown as Client['profile'];

const thandi = client('thandi', 'Thandi Grace/Nkosi', {
  signInEmail: 'thandi@example.com',
  profile: profile({ phoneNumber: '+27 82 555 0187', secondaryEmail: 'T.Nkosi@Work.example' }),
});
const pieter = client('pieter', 'Pieter/van der Merwe', {
  signInEmail: 'home@example.com',
  email: 'home@example.com',
  profile: profile({ personalInformation: { cellphone: '0835550199' } }),
});
const anna = client('anna', 'Anna/van der Merwe', {
  signInEmail: 'home+anna@example.com',
  email: 'home@example.com',
  profile: profile({ alternativePhone: '083 555 0199' }),
});
const book = [thandi, pieter, anna];
const match = (sender: Parameters<typeof matchClient>[0], list = book) => {
  const answer = matchClient(sender, list);
  // The inbox asks another way, and must get the same answer.
  expect(clientFinder(list)(sender)).toEqual(answer);
  const { client: one, shared, possible } = answer;
  return { id: one?.id, shared, possible: possible.map((p) => [p.client.id, ...p.shared]) };
};

describe('a certain match', () => {
  it.each([
    ['their address', { email: ' Thandi@Example.com ' }, 'thandi', ['email']],
    ['another address we know', { email: 't.nkosi@work.example' }, 'thandi', ['email']],
    [
      'everything',
      { name: 'Thandi Nkosi', email: 'thandi@example.com', phone: '082 555 0187' },
      'thandi',
      ['email', 'phone', 'name'],
    ],
    [
      'their address under another name',
      { name: 'T', email: 'thandi@example.com' },
      'thandi',
      ['email'],
    ],
    [
      'their number and name',
      { name: 'thandi NKOSI', phone: '+27 (0)82 555 0187' },
      'thandi',
      ['phone', 'name'],
    ],
    [
      'whoever signs in with a shared address, when no name is given',
      { email: 'home@example.com' },
      'pieter',
      ['email'],
    ],
    [
      'the one in a family whose name it is',
      { name: 'Anna van der Merwe', email: 'home@example.com' },
      'anna',
      ['email', 'name'],
    ],
  ])('is %s', (_, sender, id, shared) => {
    expect(match(sender)).toEqual({ id, shared, possible: [] });
  });

  it('reads an accent and a hyphen as people type them', () => {
    const zoe = client('zoe', 'Zoë/Smith-Jones', { profile: profile({ phone: '0115550100' }) });
    expect(match({ name: 'Zoe Smith Jones', phone: '011 555 0100' }, [zoe]).id).toBe('zoe');
  });
});

describe('a match for a person to check', () => {
  it.each([
    [
      'a shared address and a name that is neither',
      { name: 'Koos Botha', email: 'home@example.com' },
      [
        ['pieter', 'email'],
        ['anna', 'email'],
      ],
    ],
    [
      'a number under another name',
      { name: 'Sipho Nkosi', phone: '0825550187' },
      [['thandi', 'phone']],
    ],
    [
      'a name and nothing else',
      { name: 'Thandi Nkosi', email: 'new@example.com' },
      [['thandi', 'name']],
    ],
    [
      'a number two people have',
      { phone: '083 555 0199' },
      [
        ['pieter', 'phone'],
        ['anna', 'phone'],
      ],
    ],
  ])('is %s', (_, sender, possible) => {
    expect(match(sender)).toEqual({ id: undefined, shared: [], possible });
  });

  it('offers a few, not a list to search', () => {
    const many = Array.from({ length: 9 }, (_, i) => client('c' + i, 'Sam/Smith'));
    expect(match({ name: 'Sam Smith' }, many).possible).toHaveLength(5);
  });
});

describe('no match', () => {
  it.each([
    ['someone new', { name: 'Lwazi Dube', email: 'lwazi@example.com', phone: '071 555 0100' }],
    ['part of a name', { name: 'Nkosi' }],
    ['a last name that only ends the same', { name: 'Anna Merwe' }],
    ['a number too short to be one', { phone: '0187' }],
    ['nothing at all', {}],
  ])('is %s', (_, sender) => {
    expect(match(sender)).toEqual({ id: undefined, shared: [], possible: [] });
  });

  it("is a colleague's address, even when a client record holds it", () => {
    const typo = client('typo', 'Lindiwe/Zulu', { signInEmail: 'info@navigatewealth.co' });
    expect(match({ email: 'info@navigatewealth.co' }, [typo]).id).toBeUndefined();
  });

  it('is an empty field on both sides', () => {
    const blank = client('blank', '/', { email: '', profile: profile({ phoneNumber: '' }) });
    expect(match({ name: '', email: '', phone: '' }, [blank]).possible).toEqual([]);
  });
});
