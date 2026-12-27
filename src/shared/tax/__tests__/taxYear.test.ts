/**
 * The tax-year table checked against itself, against worked examples, and
 * against the copies of its figures that cannot import it.
 */
import { describe, expect, it } from 'vitest';
import { TAX_YEAR_END } from '../taxPeriod';
import { RETIREMENT_S11F } from '../../fna-calculations/retirement';
import {
  additionalMedicalCredit,
  interestExemptionForAge,
  marginalRate,
  medicalSchemeCredit,
  normalTax,
  rebatesForAge,
  retirementDeductionLimit,
  taxBeforeRebates,
  taxThreshold,
} from '../incomeTax';
import { TAX_YEAR } from '../taxYear';

describe('the tax-year table', () => {
  const { brackets, rebates } = TAX_YEAR.incomeTax;

  it('is internally consistent: each base is the tax on the bracket below it', () => {
    for (let i = 1; i < brackets.length; i++) {
      const below = brackets[i - 1];
      const expected = below.base + (brackets[i].threshold - below.threshold) * below.rate;
      expect(brackets[i].base, `bracket starting at ${brackets[i].threshold}`).toBe(
        Math.round(expected),
      );
      expect(brackets[i].rate).toBeGreaterThan(below.rate);
    }
    expect(brackets[0]).toEqual({ threshold: 0, base: 0, rate: 0.18 });
  });

  it('gives the tax thresholds SARS publishes: the rebates divided by the first rate', () => {
    expect(taxThreshold(40)).toBeCloseTo(99_000, 6);
    expect(taxThreshold(65)).toBeCloseTo(153_250, 6);
    expect(taxThreshold(75)).toBeCloseTo(171_300, 6);
    expect(rebates.primary + rebates.secondary + rebates.tertiary).toBe(30_834);
  });

  // retirement.ts ships inside the Edge Function, which is at its size limit,
  // so it keeps its own copy of the s11F figures instead of importing the table.
  it('ends on the day the Edge Function takes ages on', () => {
    const day = new Date(TAX_YEAR_END).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    expect(TAX_YEAR.endsOn).toBe(day);
  });

  it('agrees with the copy of the retirement deduction the Edge Function ships', () => {
    expect(RETIREMENT_S11F.DEDUCTION_RATE).toBe(TAX_YEAR.retirementFundDeduction.rate);
    expect(RETIREMENT_S11F.ANNUAL_CAP).toBe(TAX_YEAR.retirementFundDeduction.annualCap);
  });
});

describe('income tax', () => {
  it('taxes nothing on nothing, and the first bracket at 18%', () => {
    expect(taxBeforeRebates(0)).toBe(0);
    expect(taxBeforeRebates(-5)).toBe(0);
    expect(taxBeforeRebates(100_000)).toBeCloseTo(18_000, 6);
    expect(marginalRate(0)).toBe(0.18);
  });

  it('is continuous across every bracket boundary', () => {
    for (const bracket of TAX_YEAR.incomeTax.brackets.slice(1)) {
      const below = taxBeforeRebates(bracket.threshold - 1);
      const at = taxBeforeRebates(bracket.threshold);
      expect(at - below).toBeLessThan(1);
      expect(at - below).toBeGreaterThan(0);
    }
  });

  it('works a R600,000 taxable income by hand', () => {
    // R125,599 + 36% of (R600,000 − R530,200) = R150,727; less the R17,820 primary rebate.
    expect(taxBeforeRebates(600_000)).toBeCloseTo(150_727, 6);
    expect(normalTax(600_000, 40)).toBeCloseTo(132_907, 6);
    expect(marginalRate(600_000)).toBe(0.36);
    // At 66 the secondary rebate comes off too.
    expect(normalTax(600_000, 66)).toBeCloseTo(132_907 - 9_765, 6);
  });

  it('charges no tax at or below the threshold, and never a negative amount', () => {
    expect(normalTax(taxThreshold(40), 40)).toBeCloseTo(0, 6);
    expect(normalTax(50_000, 40)).toBe(0);
    expect(normalTax(600_000, 40, 1_000_000)).toBe(0);
  });

  it('gives the rebates and the interest exemption by age', () => {
    expect(rebatesForAge(64).total).toBe(17_820);
    expect(rebatesForAge(65).total).toBe(27_585);
    expect(rebatesForAge(75).total).toBe(30_834);
    expect(interestExemptionForAge(64)).toBe(23_800);
    expect(interestExemptionForAge(65)).toBe(34_500);
  });

  it('counts the medical scheme credit per member', () => {
    expect(medicalSchemeCredit(0)).toBe(0);
    // No member count is no credit. The FNA once gave one member's credit here.
    expect(medicalSchemeCredit(undefined as unknown as number)).toBe(0);
    expect(medicalSchemeCredit(Number.NaN)).toBe(0);
    expect(medicalSchemeCredit(1)).toBe(376 * 12);
    expect(medicalSchemeCredit(2)).toBe(752 * 12);
    expect(medicalSchemeCredit(4)).toBe((752 + 2 * 254) * 12);
    expect(medicalSchemeCredit(1, 6)).toBe(376 * 6);
  });

  it('works the additional medical credit under 65 and from 65', () => {
    const schemeCredit = medicalSchemeCredit(2); // R9,024
    // Under 65: 25% × [(60,000 − 4 × 9,024) + 40,000 − 7.5% × 500,000] = 25% × 26,404.
    expect(
      additionalMedicalCredit({
        age: 50,
        hasDisability: false,
        contributions: 60_000,
        outOfPocket: 40_000,
        schemeCredit,
        taxableIncome: 500_000,
      }),
    ).toBeCloseTo(6_601, 6);
    // From 65: 33.3% × [(60,000 − 3 × 9,024) + 40,000].
    expect(
      additionalMedicalCredit({
        age: 70,
        hasDisability: false,
        contributions: 60_000,
        outOfPocket: 40_000,
        schemeCredit,
        taxableIncome: 500_000,
      }),
    ).toBeCloseTo(0.333 * 72_928, 6);
    expect(
      additionalMedicalCredit({
        age: 50,
        hasDisability: false,
        contributions: 0,
        outOfPocket: 0,
        schemeCredit,
        taxableIncome: 500_000,
      }),
    ).toBe(0);
  });

  it('limits the retirement deduction to 27.5% of the larger base, up to the cap', () => {
    expect(retirementDeductionLimit(600_000, 500_000)).toBeCloseTo(165_000, 6);
    expect(retirementDeductionLimit(400_000, 800_000)).toBeCloseTo(220_000, 6);
    expect(retirementDeductionLimit(5_000_000, 5_000_000)).toBe(430_000);
    expect(retirementDeductionLimit(0, -10)).toBe(0);
  });
  it('keeps the travel cost table in rising bands, the last one open-ended', () => {
    const table = TAX_YEAR.travel.costTable;
    expect(table[table.length - 1].upTo).toBeNull();
    for (let i = 1; i < table.length; i++) {
      const previous = table[i - 1];
      expect(previous.upTo).not.toBeNull();
      if (table[i].upTo !== null) expect(table[i].upTo).toBeGreaterThan(previous.upTo as number);
      expect(table[i].fixed).toBeGreaterThan(previous.fixed);
      expect(table[i].fuel).toBeGreaterThan(previous.fuel);
      expect(table[i].maintenance).toBeGreaterThan(previous.maintenance);
    }
  });
});
