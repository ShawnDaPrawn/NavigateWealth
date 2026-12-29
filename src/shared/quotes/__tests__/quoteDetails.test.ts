/**
 * What the forms of today send is read in `src/site/__tests__/quoteInWords.test.ts`. This is
 * the rest: older quotes, questions this file does not know, and what a stranger may send,
 * since the forms are open to anybody.
 */
import { expect, it } from 'vitest';
import { inWords, quoteSections } from '../quoteDetails';

const read = (quote: unknown) =>
  quoteSections(quote).map(({ title, rows }) => [
    title,
    ...rows.map(({ label, value }) => `${label}: ${value}`),
  ]);

it('reads the older estate form, and leaves out the dash it sent for what it did not ask', () => {
  expect(
    read({
      phase: 2,
      vertical: 'EstatePlanning',
      selected_document: 'A will',
      existing_documents: {
        has_valid_will: 'Yes',
        replace_existing_will: '—',
        has_living_will: 'No',
        replace_existing_living_will: '—',
      },
      personal_context: {
        marital_status: 'Married',
        married_in_community: 'Not sure',
        has_minor_children: true,
        has_trusts: false,
        has_offshore_assets: null,
      },
    }),
  ).toEqual([
    ['Request', 'Document needed: A will'],
    ['Existing documents', 'Has a valid will: Yes', 'Has a living will: No'],
    [
      'Personal details',
      'Marital status: Married',
      'In community of property: Not sure',
      'Minor children: Yes',
      'Existing trusts: No',
    ],
  ]);
});

it('shows an answer to a question it does not know, under the words of its key', () => {
  expect(
    read({
      preferredBranch: 'Cape Town',
      contactFormId: 'hidden',
      policy_ids: ['hidden'],
      metadata: { name: 'hidden' },
      timeline: { current_age: 41, wants_to_travel: true, plan_id: 'hidden' },
      family: {
        parents: 2,
        monthly_income: '45,000.50',
        dependants: [{ dob: '2018-05-12T12:00:00' }, { age: 6 }, {}],
        pets: ['Cat', 'Dog'],
        started_at: '2026-04-20T11:00:00Z',
        nothing: '',
        none: [],
      },
    }),
  ).toEqual([
    ['Request', 'Preferred branch: Cape Town'],
    ['Retirement timeline', 'Current age: 41', 'Wants to travel: Yes'],
    [
      'Family',
      'Parents: 2',
      'Monthly income: R45,000.50',
      'Dependants 1: 12 May 2018',
      'Dependants 2: Age 6',
      'Pets: Cat, Dog',
      'Started at: 20 Apr 2026',
    ],
  ]);
});

it('gives every part of a will draft its own heading, and every person a line', () => {
  const person = { id: 'b1', fullName: 'Naledi Made-Up', idNumber: '0101015000082' };
  expect(
    read({
      willDraft: {
        personalInfo: { firstName: 'Bongani', idNumber: '8506155012089' },
        executor: { primary: { fullName: 'Lee', email: 'lee@example.test' }, alternate: null },
        beneficiaries: [{ ...person, isAlternate: false }, { fullName: 'Izak' }],
        funeralWishes: 'Simple',
      },
    }),
  ).toEqual([
    [
      'Will draft',
      'Beneficiaries 1: Full name: Naledi Made-Up, ID number: 0101015000082, Is alternate: No',
      'Beneficiaries 2: Full name: Izak',
      'Funeral wishes: Simple',
    ],
    ['Will draft · Personal info', 'First name: Bongani', 'ID number: 8506155012089'],
    ['Will draft · Executor · Primary', 'Full name: Lee', 'Email: lee@example.test'],
  ]);
});

it('keeps the numbering of the children when one has neither a date nor an age', () => {
  expect(read({ members: { children: [{ dob: null, age: null }, { dob: 'soon' }] } })).toEqual([
    ['Members', 'Child 1: —', 'Child 2: soon'],
  ]);
});

it('never shows a cover that was not chosen, and says when a chosen one has no amount', () => {
  expect(
    read({
      risk_needs: {
        life_cover: { selected: true, adviser_assist: false, amount: 0 },
        severe_illness: { selected: false, adviser_assist: false, amount: 94000 },
        funeral: { selected: true, adviser_assist: false, amount: 'about 50k' },
      },
      contributions: { tfsa: {}, endowment: 'Later' },
    }),
  ).toEqual([
    ['Cover', 'Life Cover: Amount not specified', 'Funeral: about 50k'],
    ['Contributions', 'Tax-Free Savings Account (TFSA): —', 'Endowment: Later'],
  ]);
});

it('says nothing about what is no quote', () => {
  for (const nothing of [null, undefined, '', 'text', 4, [], {}, { phase: 2, risk_needs: {} }]) {
    expect(quoteSections(nothing)).toEqual([]);
  }
});

it('stops at a quote that is nested without end, and is not misled by a name', () => {
  const nested = JSON.parse('{"a":'.repeat(900) + '1' + '}'.repeat(900));
  const lists = JSON.parse('['.repeat(900) + ']'.repeat(900));
  expect(JSON.stringify(quoteSections(nested))).toContain('…');
  expect(inWords(lists)).toBe('…');
  expect(read({ constructor: 'Me', toString: { a: 1 }, ['__proto__x']: 'y' })).toEqual([
    ['Request', 'Constructor: Me', 'Proto x: y'],
    ['To string', 'A: 1'],
  ]);
});

it.each([
  ['non-smoker', 'smoker_status', 'Non-smoker'],
  ['non-smoker', 'about', 'non-smoker'],
  ['not_sure', 'has_trusts', 'Not sure'],
  ['yes', 'plan', 'Yes'],
  ['none yet', 'plan', 'none yet'],
  ['9999-99-99', 'date', '9999-99-99'],
  [0, 'income_net_monthly', 'R0'],
  [0, 'dependants', '0'],
  ['R 12 000', 'budget', 'R12,000'],
  ['about R12 000', 'budget', 'about R12 000'],
  [true, 'adviser_assist', 'Adviser assistance requested'],
  [false, 'transfer_not_sure', ''],
])('writes %j, given for %s, as "%s"', (answer, key, words) => {
  expect(inWords(answer, key)).toBe(words);
});
