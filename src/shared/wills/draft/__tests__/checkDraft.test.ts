import { describe, expect, it } from 'vitest';
import { checkDraft, DRAFT_LIMITS } from '../checkDraft';
import type { DraftItem } from '../draftTasks';

const item: DraftItem = {
  id: 'bequest:gun',
  about: 'a firearm',
  requirements: [
    'Leave [[A1]] to [[P2]].',
    'The firearm passes only to a person who obtains the licence the Firearms Control Act 60 of 2000 requires.',
    'If that person dies before the testator, [[P3]] takes their place.',
  ],
  requiredTokens: ['[[A1]]', '[[P2]]', '[[P3]]'],
};
const good = [
  'I leave [[A1]] to [[P2]], who receives it only on obtaining the licence that the Firearms Control Act 60 of 2000 requires.',
  'If [[P2]] dies before me, [[P3]] takes the place of [[P2]].',
];
const codes = (paragraphs: string[]) => checkDraft(item, paragraphs).map((problem) => problem.code);

describe('a draft that may enter a will', () => {
  it('uses every token of its task, no other, and no figure of its own', () => {
    expect(checkDraft(item, good)).toEqual([]);
  });

  it('may cite a statute as the requirements cite it', () => {
    expect(codes(good)).not.toContain('figure');
  });
});

describe('a draft that is refused', () => {
  it('says nothing', () => {
    expect(codes([])).toEqual(['empty']);
    expect(codes(['  ', ''])).toEqual(['empty']);
  });

  it('drops a beneficiary', () => {
    const problems = checkDraft(item, ['I leave [[A1]] to [[P2]] under the Firearms Control Act.']);
    expect(problems).toEqual([{ code: 'missing_token', detail: 'The draft leaves out [[P3]].' }]);
  });

  it('names somebody the task did not', () => {
    const problems = checkDraft(item, [...good, 'If [[P3]] has also died, [[P9]] takes it.']);
    expect(problems).toEqual([
      { code: 'unknown_token', detail: 'The draft uses [[P9]], which is not part of this item.' },
    ]);
  });

  it.each([
    'I leave [[A1]] to [P2] and then to [[P2]] or [[P3]].',
    'I leave [[A1]] to [[P2]] and then to [[P3]], or to [[the residue.',
    'I leave [[A1]] to [[P2]] and then to [[P3]] ]] in full.',
  ])('mistypes a token: %s', (paragraph) => {
    expect(codes([paragraph])).toContain('broken_token');
  });

  it.each([
    ['an amount', 'I also leave R5 000 to [[P2]].', '5, 000'],
    ['a share', '[[P3]] takes 50% of it.', '50'],
    ['a survivorship period', 'if [[P2]] dies within 30 days of my death.', '30'],
    ['a clause number', 'subject to clause 7.2 of this will.', '7.2'],
    ['an age', 'when [[P3]] turns 21.', '21'],
  ])('writes %s of its own', (_what, sentence, figures) => {
    const problems = checkDraft(item, [...good, sentence]);
    expect(problems).toHaveLength(1);
    expect(problems[0].code).toBe('figure');
    expect(problems[0].detail).toContain(`The draft writes ${figures}.`);
  });

  it('uses a statute\u2019s number or year for something else', () => {
    const problems = checkDraft(item, [
      ...good,
      '[[P2]] receives it only on turning 60 within 2000 days of my death.',
    ]);
    expect(problems.map((problem) => problem.code)).toEqual(['figure']);
    expect(problems[0].detail).toContain('The draft writes 60, 2000.');
  });

  it('cites a statute the requirements do not', () => {
    expect(codes([...good, 'This is subject to the Wills Act 7 of 1953.'])).toEqual(['figure']);
  });

  it('does not mistake a token’s own number for a figure', () => {
    expect(codes(['I leave [[A1]] to [[P2]] and, failing [[P2]], to [[P3]].'])).toEqual([]);
  });

  it('runs on too long', () => {
    const many = Array.from({ length: DRAFT_LIMITS.paragraphs + 1 }, () => good[0]);
    expect(codes([...many, good[1]])).toEqual(['too_long']);
    const long = `${good.join(' ')} ${'and so on '.repeat(200)}`;
    expect(codes([long])).toEqual(['too_long']);
  });
});
