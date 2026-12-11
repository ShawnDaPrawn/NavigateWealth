import { describe, expect, it } from 'vitest';
import { person } from '../../__tests__/fixtures';
import { listOf, longDate, numberInWords, percent, personInFull, randAmount } from '../wording';

describe('numbers in words', () => {
  it.each([
    [0, 'zero'],
    [7, 'seven'],
    [19, 'nineteen'],
    [40, 'forty'],
    [99, 'ninety-nine'],
    [100, 'one hundred'],
    [342, 'three hundred and forty-two'],
    [1000, 'one thousand'],
    [1005, 'one thousand and five'],
    [1100, 'one thousand one hundred'],
    [150000, 'one hundred and fifty thousand'],
    [1000000, 'one million'],
    [1000005, 'one million and five'],
    [1200000, 'one million two hundred thousand'],
    [2500342, 'two million five hundred thousand three hundred and forty-two'],
    [1000000000, 'one billion'],
  ])('%d is "%s"', (value, words) => {
    expect(numberInWords(value)).toBe(words);
  });
});

describe('an amount', () => {
  it('is written in figures and in words', () => {
    expect(randAmount(150000)).toBe('R150 000 (one hundred and fifty thousand rand)');
    expect(randAmount(500)).toBe('R500 (five hundred rand)');
    expect(randAmount(1250000)).toBe(
      'R1 250 000 (one million two hundred and fifty thousand rand)',
    );
  });

  it('keeps the cents when there are any', () => {
    expect(randAmount(1999.5)).toBe(
      'R1 999,50 (one thousand nine hundred and ninety-nine rand and fifty cents)',
    );
    // 0.1 + 0.2 is not 0.3 in floating point; the will still says thirty cents.
    expect(randAmount(0.1 + 0.2)).toBe('R0,30 (zero rand and thirty cents)');
  });
});

describe('shares, dates and lists', () => {
  it('writes a share without trailing noise', () => {
    expect(percent(50)).toBe('50%');
    expect(percent(0.035 * 100)).toBe('3.5%');
    expect(percent(100 / 3)).toBe('33.33%');
  });

  it('writes a date in full', () => {
    expect(longDate('2015-03-20')).toBe('20 March 2015');
    expect(longDate('2000-02-29')).toBe('29 February 2000');
  });

  it('joins names the way a sentence does', () => {
    expect(listOf([])).toBe('');
    expect(listOf(['A'])).toBe('A');
    expect(listOf(['A', 'B'])).toBe('A and B');
    expect(listOf(['A', 'B', 'C'])).toBe('A, B and C');
  });
});

describe('a person named in full', () => {
  it('carries what tells them apart from another of the same name', () => {
    expect(
      personInFull(
        person({
          id: 'a',
          fullName: 'Lerato Mokoena',
          idType: 'sa_id',
          idNumber: '850615 0123 089',
        }),
      ),
    ).toBe('Lerato Mokoena (identity number 8506150123089)');
    expect(
      personInFull(
        person({ id: 'b', fullName: 'Ana Silva', idType: 'passport', idNumber: 'A1234567' }),
      ),
    ).toBe('Ana Silva (passport number A1234567)');
    expect(
      personInFull(person({ id: 'c', fullName: 'Naledi Mokoena', dateOfBirth: '2016-04-02' })),
    ).toBe('Naledi Mokoena (born on 2 April 2016)');
    expect(
      personInFull(
        person({
          id: 'd',
          kind: 'organisation',
          fullName: 'Tshwane Animal Shelter',
          registrationNumber: '012-345-NPO',
        }),
      ),
    ).toBe('Tshwane Animal Shelter (registration number 012-345-NPO)');
    expect(personInFull(person({ id: 'e', fullName: 'Someone Else' }))).toBe('Someone Else');
  });
});
