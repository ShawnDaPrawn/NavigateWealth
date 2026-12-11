import { describe, expect, it } from 'vitest';
import { bequest, familyWill, simpleWill } from '../../__tests__/fixtures';
import { createResolver, tokensFor, tokensIn } from '../tokens';

const answers = familyWill({
  bequests: [
    bequest({ id: 'ring' }),
    bequest({ id: 'cash', type: 'cash', description: 'cash', amount: 150000 }),
  ],
  residue: {
    heirs: [
      { personId: 'husband', sharePercent: 60 },
      { personId: 'daughter', sharePercent: 40 },
    ],
    ifHeirPredeceases: 'other_heirs',
    substitutes: [],
    fallbackPersonIds: [],
  },
});
const tokens = tokensFor(answers);

describe('the tokens of a will', () => {
  it('number people, assets, amounts and shares in the order of the answers', () => {
    expect(answers.people.map((person) => tokens.person(person.id))).toEqual([
      '[[P1]]',
      '[[P2]]',
      '[[P3]]',
      '[[P4]]',
    ]);
    expect([tokens.asset('ring'), tokens.asset('cash'), tokens.amount('cash')]).toEqual([
      '[[A1]]',
      '[[A2]]',
      '[[R2]]',
    ]);
    expect([tokens.share('husband'), tokens.share('daughter')]).toEqual(['[[S1]]', '[[S2]]']);
    expect(tokensFor(answers).person('daughter')).toBe(tokens.person('daughter'));
  });

  it('have no token for what the answers do not hold', () => {
    expect(() => tokens.amount('ring')).toThrow('no token for amount:ring');
    expect(() => tokens.person('nobody')).toThrow('no token for person:nobody');
  });

  it('are found in a piece of text, repeats included', () => {
    expect(tokensIn('I leave [[A1]] to [[P3]]. If [[P3]] dies, [[P12]] takes it.')).toEqual([
      '[[A1]]',
      '[[P3]]',
      '[[P3]]',
      '[[P12]]',
    ]);
    expect(tokensIn('No tokens here, and [P1] is not one.')).toEqual([]);
  });
});

describe('writing tokens out', () => {
  it('uses the client’s own description, the amount in words and the share', () => {
    const resolve = createResolver(answers, tokens);
    expect(resolve('I leave [[A1]] and [[R2]] to [[P3]], who also takes [[S1]] of the rest.')).toBe(
      'I leave my wedding ring and R150 000 (one hundred and fifty thousand rand) to Sipho Mokoena (identity number 6507125123081), who also takes 60% of the rest.',
    );
    expect(resolve('[[P3]] and [[P4]]')).toBe(
      'Sipho Mokoena and Naledi Mokoena (born on 2 April 2016)',
    );
  });

  it('starts afresh for each will it writes', () => {
    const first = createResolver(answers, tokens);
    first('[[P3]]');
    expect(createResolver(answers, tokens)('[[P3]]')).toContain('identity number');
  });

  it('fails loudly on a token nobody issued', () => {
    const simple = simpleWill();
    const resolve = createResolver(simple, tokensFor(simple));
    expect(() => resolve('I leave everything to [[P99]].')).toThrow('Unknown token [[P99]]');
  });
});
