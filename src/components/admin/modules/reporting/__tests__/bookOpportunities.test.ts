import { describe, expect, it } from 'vitest';
import {
  ALL_ADVISERS,
  advisersIn,
  callListCsv,
  callListFileName,
  forAdviser,
  peopleFlagged,
} from '../bookOpportunities';
import type { BookOpportunity, BookOpportunityPerson } from '../types';

const person = (
  clientId: string,
  adviser: string,
  size = 0,
  name = `Client ${clientId}`,
): BookOpportunityPerson => ({ clientId, name, adviser, size, detail: 'Age 58' });

const opportunity = (
  id: string,
  clients: BookOpportunityPerson[],
  over: Partial<BookOpportunity> = {},
): BookOpportunity => ({
  id,
  title: `Title ${id}`,
  conversation: 'Why.',
  sizeLabel: null,
  people: clients.length,
  size: clients.reduce((sum, client) => sum + client.size, 0),
  notAssessed: 3,
  needs: 'a date of birth',
  clients,
  ...over,
});

const BOOK = [
  opportunity('retirement', [person('a', 'Thandi Nkosi', 4e6), person('b', 'Johan Botha', 1e6)], {
    sizeLabel: 'Retirement assets',
  }),
  opportunity('cover', [person('a', 'Thandi Nkosi'), person('c', 'Unassigned')]),
];

describe('advisersIn', () => {
  it('lists advisers with someone flagged, by name, with Unassigned last', () => {
    expect(advisersIn(BOOK)).toEqual(['Johan Botha', 'Thandi Nkosi', 'Unassigned']);
    expect(advisersIn([])).toEqual([]);
  });
});

describe('forAdviser', () => {
  it('leaves everything as it is for all advisers', () => {
    expect(forAdviser(BOOK, ALL_ADVISERS)).toEqual(BOOK);
  });

  it('recounts people and size for one adviser', () => {
    const mine = forAdviser(BOOK, 'Thandi Nkosi');
    expect(mine[0]).toMatchObject({ people: 1, size: 4e6 });
    expect(mine[0].clients.map((client) => client.clientId)).toEqual(['a']);
    expect(mine[1]).toMatchObject({ people: 1 });
  });

  it('does not attribute people who could not be checked to an adviser', () => {
    expect(forAdviser(BOOK, 'Thandi Nkosi')[0].notAssessed).toBe(0);
    expect(forAdviser(BOOK, ALL_ADVISERS)[0].notAssessed).toBe(3);
  });
});

describe('peopleFlagged', () => {
  it('counts a person once however many lists they are on', () => {
    expect(peopleFlagged(BOOK)).toBe(3);
  });
});

describe('callListCsv', () => {
  it('writes one row per person, with the rand column only when the screen has one', () => {
    expect(callListCsv(BOOK[0], BOOK[0].clients).split('\n')).toEqual([
      '"Client","Adviser","What the record shows","Retirement assets (R)"',
      '"Client a","Thandi Nkosi","Age 58",4000000',
      '"Client b","Johan Botha","Age 58",1000000',
    ]);
    expect(callListCsv(BOOK[1], BOOK[1].clients).split('\n')[0]).toBe(
      '"Client","Adviser","What the record shows"',
    );
  });

  it('quotes commas and quotes, and defuses a cell a spreadsheet would run as a formula', () => {
    const rows = callListCsv(BOOK[1], [
      person('x', 'Unassigned', 0, 'Botha, Pieter "PJ"'),
      person('y', 'Unassigned', 0, '=HYPERLINK("http://example.com")'),
    ]).split('\n');
    expect(rows[1].startsWith('"Botha, Pieter ""PJ"""')).toBe(true);
    expect(rows[2].startsWith(`"'=HYPERLINK`)).toBe(true);
  });
});

describe('callListFileName', () => {
  it('names the file after the list and the day', () => {
    expect(
      callListFileName('Life cover below 5 years of income', new Date('2026-12-05T10:00:00Z')),
    ).toBe('call-list-life-cover-below-5-years-of-income-2026-12-05.csv');
  });
});
