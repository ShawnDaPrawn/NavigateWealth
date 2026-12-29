import { describe, expect, it } from 'vitest';
import { incomeFromApplication, incomeUnderBothNames, withBothIncomes } from '../income';

describe('withBothIncomes', () => {
  it('gives an amount stored under one name under both', () => {
    expect(withBothIncomes({ netIncome: 20_000 })).toEqual({
      netIncome: 20_000,
      netMonthlyIncome: 20_000,
    });
    // An older record: text, beside the R0 every new profile starts with.
    expect(withBothIncomes({ grossIncome: 0, grossMonthlyIncome: '30000' })).toEqual({
      grossIncome: 30_000,
      grossMonthlyIncome: 30_000,
    });
  });

  it("takes the client's own amount where the two differ, since staff's page stores both", () => {
    expect(withBothIncomes({ netIncome: 25_000, netMonthlyIncome: 20_000 })).toEqual({
      netIncome: 25_000,
      netMonthlyIncome: 25_000,
    });
  });

  it('keeps an income that the client took out, and not the R0 a new profile starts with', () => {
    const month = { netIncome: 0, netMonthlyIncome: 45_000 };
    expect(withBothIncomes({ ...month, netAnnualIncome: 0 })).toEqual({
      netIncome: 0,
      netMonthlyIncome: 0,
      netAnnualIncome: 0,
    });
    for (const year of [{ netAnnualIncome: 540_000 }, {}]) {
      expect(withBothIncomes({ ...month, ...year })).toMatchObject({
        netIncome: 45_000,
        netMonthlyIncome: 45_000,
      });
    }
  });

  it('adds nothing to a record without an income, and leaves words alone', () => {
    const none = { firstName: 'Sam', netIncome: 0 };
    expect(withBothIncomes(none)).toEqual(none);
    expect(withBothIncomes({ grossIncome: 'on request' })).toMatchObject({
      grossMonthlyIncome: 'on request',
    });
  });
});

describe('incomeUnderBothNames', () => {
  it('makes a change to one name to both, also a change to R0', () => {
    expect(incomeUnderBothNames({ netIncome: 0 })).toEqual({ netIncome: 0, netMonthlyIncome: 0 });
    expect(incomeUnderBothNames({ grossMonthlyIncome: 9_000 })).toEqual({
      grossIncome: 9_000,
      grossMonthlyIncome: 9_000,
    });
  });

  it('leaves everything else of a change as it is', () => {
    const change = { title: 'Dr', grossIncome: 1, grossMonthlyIncome: 2 };
    expect(incomeUnderBothNames(change)).toEqual(change);
  });
});

describe('incomeFromApplication', () => {
  it.each([
    ['45500', 45_500],
    ['45500.5', 45_500.5],
    ['R 30 000', 30_000],
    ['R30,000.00', 30_000],
    ['1,234,567', 1_234_567],
    ['30000,50', 30_000.5],
  ])('reads the amount %s', (answer, amount) => {
    expect(incomeFromApplication(answer)).toEqual({
      grossIncome: amount,
      grossMonthlyIncome: amount,
      grossAnnualIncome: amount * 12,
    });
  });

  it.each(['R50,001 – R75,000', 'over R100 000', '30.000', '', null, undefined])(
    'takes %s for no amount',
    (answer) => {
      expect(incomeFromApplication(answer).grossMonthlyIncome).toBe(0);
    },
  );
});
