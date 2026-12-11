import { describe, expect, it } from 'vitest';
import { TAX_YEAR } from '@/shared/tax/taxYear';
import { RETIREMENT_FUND_LIMIT_TEXT, WIZARD_STEPS, TAX_YEAR_2026_2027 } from '../constants';

describe('tax-planning-fna/constants', () => {
  it('WIZARD_STEPS has 4 steps', () => {
    expect(WIZARD_STEPS.length).toBe(4);
  });

  it('WIZARD_STEPS steps are numbered 1–4', () => {
    WIZARD_STEPS.forEach((s, i) => {
      expect(s.step).toBe(i + 1);
    });
  });

  it('each wizard step has a title and description', () => {
    WIZARD_STEPS.forEach((s) => {
      expect(typeof s.title).toBe('string');
      expect(typeof s.description).toBe('string');
    });
  });

  it('TAX_YEAR_2026_2027 has required tax constants', () => {
    expect(TAX_YEAR_2026_2027.RA_DEDUCTION_RATE).toBe(0.275);
    expect(TAX_YEAR_2026_2027.CGT_INCLUSION_RATE_INDIVIDUAL).toBe(0.4);
    expect(TAX_YEAR_2026_2027.INTEREST_EXEMPTION_UNDER_65).toBeGreaterThan(0);
  });

  it('words the retirement fund limit without a floating point tail', () => {
    // 0.275 * 100 is 27.500000000000004 in JavaScript, and the form printed it.
    expect(RETIREMENT_FUND_LIMIT_TEXT).toBe('R430,000 / 27.5%');
  });

  it('reads its figures from the shared tax-year table', () => {
    expect(TAX_YEAR_2026_2027.RA_ANNUAL_CAP).toBe(TAX_YEAR.retirementFundDeduction.annualCap);
    expect(TAX_YEAR_2026_2027.TFSA_ANNUAL_LIMIT).toBe(TAX_YEAR.taxFreeSavings.annualLimit);
    expect(TAX_YEAR_2026_2027.DIVIDEND_WITHHOLDING_RATE).toBe(TAX_YEAR.dividendsTaxRate);
  });
});
