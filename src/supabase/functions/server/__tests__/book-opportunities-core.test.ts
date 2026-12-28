/**
 * book-opportunities-core.ts — which clients are worth a call, and why.
 *
 * Reporting › Opportunities and Vasco's "who should I call" both read these
 * screens, so these tests are the definition of every list either one shows.
 */
import { describe, it, expect } from 'vitest';
import {
  LIFE_COVER_INCOME_YEARS,
  OPPORTUNITY_IDS,
  OPPORTUNITY_NOTE,
  OPPORTUNITY_RULES,
  findOpportunities,
  opportunitiesFor,
  shortRand,
  type OpportunityId,
} from '../book-opportunities-core.ts';
import {
  NOT_RECORDED,
  buildBookFact,
  type BookFact,
  type BookMeasure,
} from '../book-insights-core.ts';
import { DEFAULT_SCHEMAS } from '../default-schemas.ts';
import type { KvPolicy, SchemaField } from '../integrations-types.ts';

interface Person {
  id?: string;
  age?: number | null;
  income?: number;
  relationship?: 'Client' | 'Applicant';
  employment?: string;
  adviser?: string;
  policies?: number;
  measures?: Partial<Record<BookMeasure, number>>;
}

let next = 0;
function fact(person: Person = {}): BookFact {
  next += 1;
  const measures = {
    assetsUnderManagement: 0,
    retirementAssets: 0,
    investmentAssets: 0,
    lifeCover: 0,
    disabilityCover: 0,
    severeIllnessCover: 0,
    incomeProtection: 0,
    monthlyPremiums: 0,
    monthlyContributions: 0,
    ...person.measures,
  };
  return {
    clientId: person.id ?? `c${next}`,
    age: person.age === undefined ? 40 : person.age,
    monthlyIncome: person.income ?? 0,
    dimensions: {
      ageBand: '35–44',
      gender: 'Female',
      maritalStatus: 'Married',
      province: 'Gauteng',
      employmentStatus: person.employment ?? 'Employed',
      incomeBand: NOT_RECORDED,
      relationship: person.relationship ?? 'Client',
      adviser: person.adviser ?? 'Thandi Nkosi',
    },
    measures,
    personal: measures,
    hasRetirementFund: measures.retirementAssets > 0,
    applicationOpen: person.relationship === 'Applicant',
    policyCount: person.policies ?? 1,
  };
}

/** A client no screen has anything to say about. */
const settled = (over: Person = {}) =>
  fact({
    income: 50_000,
    measures: { lifeCover: 5_000_000, incomeProtection: 30_000, retirementAssets: 900_000 },
    ...over,
  });

const flagged = (person: BookFact) => opportunitiesFor(person).map((entry) => entry.id);
const pick = (facts: BookFact[], id: OpportunityId, adviser?: string) =>
  findOpportunities(facts, { adviser }).find((opportunity) => opportunity.id === id)!;

describe('what a record does and does not say', () => {
  const fields = new Map(
    Object.entries(DEFAULT_SCHEMAS).map(([id, schema]) => [
      id,
      (schema as { fields: SchemaField[] }).fields,
    ]),
  );
  const client = {
    applicationStatus: 'approved',
    profile: { dateOfBirth: '1986-12-24', employmentStatus: 'Employed' },
  };
  const read = (person: object, ...policies: Partial<KvPolicy>[]) =>
    buildBookFact({ id: 'one', ...person }, policies as KvPolicy[], fields, {
      now: new Date('2026-12-24T10:00:00Z'),
    });

  it.each([
    ['none', 'no_application', []],
    ['draft', 'no_application', []],
    ['invited', 'invited', []],
    ['declined', 'submitted_for_review', []],
    ['in_progress', 'no_application', ['applicants-waiting']],
    ['submitted', 'submitted_for_review', ['applicants-waiting']],
    ['none', 'submitted_for_review', ['applicants-waiting']],
  ])('an application that is %s on an account at %s', (applicationStatus, accountStatus, ids) => {
    expect(flagged(read({ applicationStatus, accountStatus }))).toEqual(ids);
  });

  it('does not report missing retirement savings when a fund has no value yet', () => {
    const fund = { categoryId: 'retirement_pre', data: { ret_pre_6: 1500 } };
    expect(flagged(read(client, fund))).not.toContain('no-retirement-savings');
    expect(flagged(read(client, { ...fund, archived: true }, { data: {} }))).toContain(
      'no-retirement-savings',
    );
  });

  it('does not take business cover for cover the family can count on', () => {
    const keyPerson = { rp_purpose: 'Key person', rp_2: 4_000_000, rp_4: 500_000 };
    const covered = read(client, { categoryId: 'risk_planning', data: keyPerson });
    expect(covered.measures.lifeCover).toBe(4_000_000);
    expect(flagged(covered)).toEqual(
      expect.arrayContaining(['no-life-cover', 'no-income-protection']),
    );
  });
});

describe('the screens', () => {
  it('flag nothing for a client whose record is in order', () => {
    expect(flagged(settled())).toEqual([]);
  });

  it('approaching retirement: 55 to 64 with retirement funds here, sized by those funds', () => {
    const near = settled({ age: 58, measures: { retirementAssets: 4_200_000, lifeCover: 9e6 } });
    expect(flagged(near)).toContain('approaching-retirement');
    expect(opportunitiesFor(near)[0].detail).toBe('Age 58 · R 4.2 m in retirement funds');

    expect(flagged(settled({ age: 54 }))).not.toContain('approaching-retirement');
    expect(flagged(settled({ age: 65 }))).not.toContain('approaching-retirement');
    expect(
      flagged(settled({ age: 58, measures: { retirementAssets: 0, lifeCover: 9e6 } })),
    ).not.toContain('approaching-retirement');
  });

  it(`life cover below income: cover under ${LIFE_COVER_INCOME_YEARS} years of earnings, sized by the difference`, () => {
    const thin = settled({ income: 60_000, measures: { lifeCover: 1_500_000 } });
    const [found] = opportunitiesFor(thin).filter((o) => o.id === 'life-cover-below-income');
    expect(found.detail).toBe('Age 40 · R 1.5 m cover · R 60 k a month income');
    // 60 000 × 12 × 5 = 3 600 000; less the 1 500 000 in place.
    expect(pick([thin], 'life-cover-below-income').size).toBe(2_100_000);

    const enough = settled({ income: 60_000, measures: { lifeCover: 3_600_000 } });
    expect(flagged(enough)).not.toContain('life-cover-below-income');
  });

  it('does not measure a retired client’s cover against an income', () => {
    const retired = settled({
      employment: 'Retired',
      income: 60_000,
      measures: { lifeCover: 100_000, retirementAssets: 1 },
    });
    expect(flagged(retired)).not.toContain('life-cover-below-income');
  });

  it('no life cover: working-age clients who hold something else here', () => {
    const bare = settled({ measures: { lifeCover: 0, incomeProtection: 1, retirementAssets: 1 } });
    expect(flagged(bare)).toEqual(['no-life-cover']);
    expect(flagged({ ...bare, age: 24 })).toEqual([]);
    expect(flagged({ ...bare, age: 65 })).toEqual([]);
  });

  it('no income protection: employed or self-employed, with neither benefit on record', () => {
    const exposed = settled({
      measures: { lifeCover: 9e6, incomeProtection: 0, disabilityCover: 0, retirementAssets: 1 },
    });
    expect(flagged(exposed)).toEqual(['no-income-protection']);
    expect(opportunitiesFor(exposed)[0].detail).toBe('Age 40 · Employed · R 50 k a month');

    const lumpSum = { ...exposed, personal: { ...exposed.personal, disabilityCover: 2e6 } };
    expect(flagged(lumpSum)).toEqual([]);
    expect(
      flagged({ ...exposed, dimensions: { ...exposed.dimensions, employmentStatus: 'Retired' } }),
    ).toEqual([]);
    expect(flagged({ ...exposed, age: 60 })).not.toContain('no-income-protection');
  });

  it('no retirement savings: 30 to 59 and earning, with no fund captured', () => {
    const none = settled({
      measures: { lifeCover: 9e6, incomeProtection: 1, retirementAssets: 0 },
    });
    expect(flagged(none)).toEqual(['no-retirement-savings']);
    expect(flagged({ ...none, age: 29 })).toEqual([]);
    expect(
      flagged({ ...none, dimensions: { ...none.dimensions, employmentStatus: 'Student' } }),
    ).toEqual([]);
  });

  it('a client with nothing captured is one entry, not three gaps', () => {
    const empty = fact({ policies: 0 });
    expect(flagged(empty)).toEqual(['nothing-on-record']);
  });

  it('an applicant is waiting, and is not screened as a client', () => {
    const applicant = fact({ relationship: 'Applicant', policies: 0 });
    expect(flagged(applicant)).toEqual(['applicants-waiting']);
  });
});

describe('what the record cannot say', () => {
  it('counts people a screen could not check, instead of guessing', () => {
    const noBirthDate = settled({
      age: null,
      measures: { lifeCover: 0, incomeProtection: 1, retirementAssets: 5e6 },
    });
    const noIncome = settled({
      income: 0,
      measures: { lifeCover: 1e6, incomeProtection: 1, retirementAssets: 1 },
    });
    const noEmployment = settled({
      employment: NOT_RECORDED,
      measures: { lifeCover: 9e6, incomeProtection: 0, retirementAssets: 1 },
    });
    const facts = [noBirthDate, noIncome, noEmployment];

    expect(pick(facts, 'approaching-retirement')).toMatchObject({ people: 0, notAssessed: 1 });
    expect(pick(facts, 'no-life-cover')).toMatchObject({ people: 0, notAssessed: 1 });
    expect(pick(facts, 'life-cover-below-income')).toMatchObject({ people: 0, notAssessed: 1 });
    expect(pick(facts, 'no-income-protection')).toMatchObject({ people: 0, notAssessed: 1 });
  });

  it('names the detail that is missing', () => {
    const byId = new Map(OPPORTUNITY_RULES.map((rule) => [rule.id, rule.needs]));
    expect(byId.get('approaching-retirement')).toBe('a date of birth');
    expect(byId.get('life-cover-below-income')).toBe('an income');
    expect(byId.get('nothing-on-record')).toBeNull();
  });
});

describe('findOpportunities', () => {
  const book = [
    settled({ id: 'big', age: 60, measures: { retirementAssets: 8e6, lifeCover: 9e6 } }),
    settled({ id: 'small', age: 56, measures: { retirementAssets: 2e6, lifeCover: 9e6 } }),
    settled({
      id: 'other-adviser',
      age: 57,
      adviser: 'Johan Botha',
      measures: { retirementAssets: 1e6, lifeCover: 9e6 },
    }),
    fact({ id: 'empty', policies: 0 }),
    fact({ id: 'applicant', relationship: 'Applicant', policies: 0 }),
  ];

  it('returns every screen, the ones with a rand size first and largest first', () => {
    const found = findOpportunities(book);
    expect(found.map((opportunity) => opportunity.id).sort()).toEqual([...OPPORTUNITY_IDS].sort());
    expect(found[0]).toMatchObject({ id: 'approaching-retirement', people: 3, size: 11e6 });
    expect(found.at(-1)!.people).toBe(0);
  });

  it('lists the people behind a screen, largest first, with their adviser', () => {
    const { clients } = pick(book, 'approaching-retirement');
    expect(clients.map((client) => client.clientId)).toEqual(['big', 'small', 'other-adviser']);
    expect(clients[2]).toMatchObject({ adviser: 'Johan Botha', size: 1e6 });
  });

  it('narrows to one adviser’s people, whatever the capitalisation', () => {
    expect(pick(book, 'approaching-retirement', 'johan botha ')).toMatchObject({
      people: 1,
      size: 1e6,
    });
    expect(pick(book, 'nothing-on-record', 'Johan Botha').people).toBe(0);
  });

  it('counts each person once per screen', () => {
    expect(pick(book, 'nothing-on-record').people).toBe(1);
    expect(pick(book, 'applicants-waiting').people).toBe(1);
  });
});

describe('wording', () => {
  it('describes the record and never tells anyone what to buy', () => {
    for (const rule of OPPORTUNITY_RULES) {
      const words = `${rule.title} ${rule.conversation}`.toLowerCase();
      expect(words).not.toMatch(/\b(should|must|needs to|recommend|under-?insured)\b/);
    }
    expect(OPPORTUNITY_NOTE).toContain('not needs analyses');
  });

  it('writes short rand amounts', () => {
    expect(shortRand(4_200_000)).toBe('R 4.2 m');
    expect(shortRand(950_000)).toBe('R 950 k');
    expect(shortRand(1_250_000_000)).toBe('R 1.25 bn');
    expect(shortRand(640)).toBe('R 640');
  });
});
