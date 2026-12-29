import { describe, expect, it } from 'vitest';
import { emptyAdverseMedia } from '../adverseMedia';
import { defaultRmcpConfig } from '../rmcpDefaults';
import { scoreAnswers, type RmcpAnswers, type RmcpFramework } from '../rmcp';
import { nameSimilarity, parseListFile, screenSubject } from '../screening';
import {
  giftTotals,
  parseRand,
  registerById,
  validateEntry,
  type RegisterEntry,
} from '../registers';
import {
  currentRating,
  pepCategoryOf,
  pepConfirmed,
  pepListChecked,
  type HitDecision,
  type ScreeningHit,
} from '../riskReport';

const framework: RmcpFramework = defaultRmcpConfig().frameworks.individual;
const questions = framework.factors.flatMap((f) => f.questions);
/** Every question answered with its first (lowest) answer, then the named ones. */
const answers = (chosen: Record<string, string> = {}): RmcpAnswers =>
  Object.fromEntries(
    questions.map((q) => {
      const label = chosen[q.id];
      const index = label ? q.answers.findIndex((a) => a.label.startsWith(label)) : 0;
      if (index < 0) throw new Error(`No answer “${label}” on ${q.id}`);
      return [q.id, index];
    }),
  );

describe('the seeded individual framework rates red flags sensibly', () => {
  it('keeps an ordinary salaried client Low', () => {
    expect(scoreAnswers(framework, answers()).band).toBe('low');
  });

  it.each([
    ['a domestic politically exposed person', { q2: 'Domestic politically exposed' }],
    ['a prominent influential person', { q2: 'Prominent influential' }],
    ['a cash-intensive business owner', { q1: 'Cash-intensive' }],
    ['someone reluctant to give documents', { q12: 'Reluctant' }],
  ])('rates %s at least Medium', (_who, chosen) => {
    const score = scoreAnswers(framework, answers(chosen));
    expect(score.band).not.toBe('low');
    expect(score.atLeastMedium.length).toBeGreaterThan(0);
  });

  it.each([
    ['a foreign politically exposed person', { q2: 'Foreign politically exposed' }],
    [
      'the family of a foreign politically exposed person',
      { q2: 'Family member or close associate of a foreign' },
    ],
    ['unexplained wealth', { q7: 'No, wealth is unexplained' }],
    ['an unrelated third party paying', { q8: 'An unrelated third party' }],
    ['structuring under reporting limits', { q12: 'Asked about early withdrawal' }],
    ['a FATF high-risk country of citizenship', { q13: 'A FATF high-risk' }],
  ])('rates %s High whatever the score', (_who, chosen) => {
    expect(scoreAnswers(framework, answers(chosen)).band).toBe('high');
  });

  it('weights still add up to 100', () => {
    expect(framework.factors.reduce((sum, f) => sum + f.weight, 0)).toBe(100);
  });
});

describe('politically exposed is one fact', () => {
  const base = { answers: answers(), screening: null };

  it('takes the adviser’s answer as much as a list match', () => {
    expect(pepCategoryOf(base, framework)).toBe('');
    expect(
      pepCategoryOf(
        { ...base, answers: answers({ q2: 'Domestic politically exposed' }) },
        framework,
      ),
    ).toBe('Domestic politically exposed person');
  });

  it('rates somebody with a confirmed list match at least Medium, whatever was answered', () => {
    const rate = (decision: HitDecision) =>
      currentRating(
        {
          answers: answers(),
          manualBand: '',
          adverseMedia: emptyAdverseMedia(),
          screening: {
            ranAt: '',
            ranBy: '',
            hits: [{ listType: 'pep', decision } as ScreeningHit],
            lists: [],
          },
        },
        framework,
      ).band;
    expect(rate('cleared')).toBe('low');
    expect(rate('confirmed')).toBe('medium');
  });

  it('reads a finalised report’s category, and tells an empty list from a checked one', () => {
    expect(pepConfirmed({ screening: null, pepCategory: 'Prominent influential person' })).toBe(
      true,
    );
    expect(pepConfirmed({ screening: null, pepCategory: '' })).toBe(false);
    const list = (entries: number) => ({
      ranAt: '',
      ranBy: '',
      hits: [],
      lists: [
        { listId: 'p', name: 'PEP', type: 'pep' as const, versionDate: '', entries, hits: 0 },
      ],
    });
    expect(pepListChecked({ screening: list(0) })).toBe(false);
    expect(pepListChecked({ screening: list(12) })).toBe(true);
  });
});

describe('a rating chosen by hand', () => {
  it('can raise the calculated rating but never lower it', () => {
    const high = answers({ q7: 'No, wealth is unexplained' });
    const media = emptyAdverseMedia();
    expect(
      currentRating({ answers: high, manualBand: 'medium', adverseMedia: media }, framework).band,
    ).toBe('high');
    expect(
      currentRating({ answers: answers(), manualBand: 'medium', adverseMedia: media }, framework)
        .band,
    ).toBe('medium');
  });
});

describe('reading a list file', () => {
  it('refuses a CSV whose name column it does not recognise, and names the headers', () => {
    expect(() =>
      parseListFile('Individual name,Reference\nJohn Smith,A1\nJane Doe,A2\n', 'list.csv'),
    ).toThrow(/No name column was found.*Individual name/);
  });

  it('still reads the header-less OFAC file', () => {
    const csv =
      '1001,"SMITH, John",individual,SDGT,-0-,-0-,-0-,-0-,-0-,-0-,-0-,-0-\n1002,"ACME LTD",-0-,SDGT,-0-,-0-,-0-,-0-,-0-,-0-,-0-,-0-\n';
    const parsed = parseListFile(csv, 'sdn.csv');
    expect(parsed.format).toBe('ofac-csv');
    expect(parsed.entries.map((e) => e.name)).toEqual(['SMITH, John', 'ACME LTD']);
  });

  it('turns odd JSON values into text so screening cannot break on them', () => {
    const parsed = parseListFile(
      JSON.stringify([
        {
          name: 'John Smith',
          idNumber: 8001015009087,
          aliases: 'Johnny',
          nationality: 'South Africa',
          extra: {},
        },
        { name: 5 },
      ]),
      'list.json',
    );
    expect(parsed.entries[0]).toEqual({
      name: 'John Smith',
      idNumber: '8001015009087',
      nationality: 'South Africa',
    });
    expect(() =>
      screenSubject({ name: 'John Smith' }, parsed.entries, {
        threshold: 85,
        useDateOfBirth: true,
      }),
    ).not.toThrow();
  });

  it('matches names written with letters that have no plain accent form', () => {
    expect(nameSimilarity('Søren Müller', 'Soren Muller')).toBeGreaterThanOrEqual(95);
  });
});

describe('gift totals', () => {
  it('never adds gifts given to gifts received', () => {
    const entry = (id: string, direction: string, value: string): RegisterEntry => ({
      id,
      registerId: 'gifts',
      values: { date: '2026-03-01', person: 'Adviser', thirdParty: 'Insurer', direction, value },
      createdBy: '',
      createdByName: '',
      createdAt: '2026-03-01T00:00:00Z',
      updatedAt: '2026-03-01T00:00:00Z',
    });
    const totals = giftTotals([
      entry('a', 'Received', 'R600'),
      entry('b', 'Received', 'R300'),
      entry('c', 'Given', 'R500'),
    ]);
    expect(totals).toEqual({ a: 900, b: 900, c: 500 });
  });
});

describe('rand amounts', () => {
  it.each([
    ['R 1 200,50', 1200.5],
    ['1,200.50', 1200.5],
    ['1.200,50', 1200.5],
    ['R1 200', 1200],
    ['1,200', 1200],
    ['950', 950],
    ['12.5', 12.5],
    ['', 0],
  ])('reads %s as %d', (typed, amount) => {
    expect(parseRand(typed)).toBe(amount);
  });

  it('refuses an amount with no number in it', () => {
    const gifts = registerById('gifts')!;
    const required = Object.fromEntries(
      gifts.columns.filter((c) => c.required).map((c) => [c.key, '2026-03-01']),
    );
    const money = gifts.columns.find((c) => c.type === 'money')!;
    expect(validateEntry(gifts, { ...required, [money.key]: 'lots' })).toContain(money.label);
    expect(validateEntry(gifts, { ...required, [money.key]: 'R 500' })).not.toContain(money.label);
  });
});
