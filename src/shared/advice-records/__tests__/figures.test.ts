import { describe, expect, it } from 'vitest';

import { openChecks, unsupported } from '../figures.ts';
import { sampleContent } from './sampleRecord.ts';

describe('amounts that no source has', () => {
  const sources =
    'Quote: Life cover R4,400,000. Premium R1 312.00 pm, up 5% pa. Bond 1.4m. EAC 1,42 %. Salary R85k. Old cover R1900000.';

  it('knows an amount however it is written', () => {
    expect(
      unsupported(
        'R4.4 million of cover for R1,312 a month, rising 5% a year. The home loan is R1,400,000. It costs 1.42% a year. You earn R85,000. R1.9 million is missing.',
        sources,
      ),
    ).toEqual([]);
  });

  it('names what was added up, rounded away or made up, once', () => {
    expect(
      unsupported(
        'R3,000,000 and again R3,000,000, at 6% and R13,380.50, and R4.5 million',
        sources,
      ),
    ).toEqual(['R3,000,000', '6%', 'R13,380.50', 'R4.5 million']);
  });

  it('leaves years, ages and small counts alone', () => {
    expect(
      unsupported('In March 2029 you will be 48, with 2 children of 9 and 12, for 12 years.', ''),
    ).toEqual([]);
  });

  it('is done with a figure once it is changed', () => {
    const content = sampleContent();
    content.toCheck = [
      { topicId: 'risk-replacement', figure: 'R1,312' },
      { topicId: 'risk-replacement', figure: 'R999' },
      { topicId: null, figure: 'R1.9 million' },
      { topicId: 'gone', figure: 'R1' },
    ];
    expect(openChecks(content).map(({ figure }) => figure)).toEqual(['R1,312', 'R1.9 million']);
  });
});
