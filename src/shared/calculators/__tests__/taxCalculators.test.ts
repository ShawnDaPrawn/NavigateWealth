/**
 * The tax calculators, checked against figures worked out by hand from the
 * 2026/27 tables.
 */
import { describe, expect, it } from 'vitest';
import { capitalGainsTaxCalculator as cgt } from '../tax/capitalGainsTax';
import { incomeTaxCalculator as incomeTax } from '../tax/incomeTax';
import { investmentIncomeTaxCalculator as investmentIncome } from '../tax/investmentIncomeTax';
import { restoreCalculatorValues, type CalculatorResult } from '../types';

const figure = (result: CalculatorResult, label: string) => {
  const found = result.figures.find((f) => f.label.startsWith(label));
  if (!found) throw new Error(`No figure "${label}"`);
  return found.value;
};
const row = (result: CalculatorResult, table: number, label: string) => {
  const found = result.tables[table].rows.find((r) => String(r[0]).startsWith(label));
  if (!found) throw new Error(`No row "${label}"`);
  return found;
};

describe('income tax', () => {
  it('works a R50,000 salary by hand', () => {
    // Gross R600,000, less R60,000 contributions: taxable R540,000.
    // R125,599 + 36% × R9,800 = R129,127; less R17,820 rebate and R9,024 credits.
    const result = incomeTax.compute(incomeTax.defaults);
    expect(figure(result, 'Taxable income')).toBe(540_000);
    expect(figure(result, 'Income tax for the year')).toBeCloseTo(102_283, 6);
    expect(figure(result, 'Income tax a month')).toBeCloseTo(102_283 / 12, 6);
    expect(figure(result, 'Marginal rate')).toBe(36);
    expect(figure(result, 'Average rate')).toBeCloseTo((102_283 / 600_000) * 100, 6);
    // UIF is 1% of the R17,712 ceiling, not of the salary.
    expect(row(result, 0, 'Unemployment insurance')[1]).toBeCloseTo(2_125.44, 6);
    expect(figure(result, 'Take-home pay a month')).toBeCloseTo(
      (600_000 - 60_000 - 102_283 - 2_125.44) / 12,
      6,
    );
  });

  it('refuses retirement contributions larger than the income they come from', () => {
    // R15,000 a month out of a R10,000 salary printed a take-home pay of -R5,100.
    expect(
      incomeTax.problem({
        ...incomeTax.defaults,
        monthlySalary: 10_000,
        monthlyRetirementContribution: 15_000,
      }),
    ).toBe('Retirement contributions cannot be more than the income.');
    expect(
      incomeTax.problem({
        ...incomeTax.defaults,
        monthlySalary: 10_000,
        monthlyRetirementContribution: 10_000,
      }),
    ).toBeNull();
  });

  it('adds up the brackets to the tax on the tables', () => {
    const result = incomeTax.compute(incomeTax.defaults);
    const brackets = result.tables[1];
    expect(brackets.rows).toHaveLength(4);
    expect(brackets.rows[0][0]).toBe('Up to R245,100');
    expect(brackets.rows[3][0]).toBe('R530,201 to R695,800');
    const total = brackets.rows.reduce((sum, r) => sum + (r[3] as number), 0);
    expect(total).toBeCloseTo(129_127, 0);
    const income = brackets.rows.reduce((sum, r) => sum + (r[2] as number), 0);
    expect(income).toBeCloseTo(540_000, 6);
  });

  it('caps the retirement deduction at 27.5% of income and says what carries forward', () => {
    const result = incomeTax.compute({
      ...incomeTax.defaults,
      monthlyRetirementContribution: 20_000,
    });
    // 27.5% of R600,000 is R165,000 of the R240,000 paid in.
    expect(figure(result, 'Taxable income')).toBe(435_000);
    expect(result.notes.join(' ')).toContain('R75,000 of the contributions is above');
  });

  it('charges nothing below the threshold, and the higher rebates from 65', () => {
    const low = incomeTax.compute({
      ...incomeTax.defaults,
      monthlySalary: 8_000,
      monthlyRetirementContribution: 0,
      medicalMembers: 0,
    });
    expect(figure(low, 'Income tax for the year')).toBe(0);
    expect(figure(low, 'Marginal rate')).toBe(0);
    expect(low.headline).toContain('no income tax is payable');

    const at40 = incomeTax.compute({ ...incomeTax.defaults, medicalMembers: 0 });
    const at66 = incomeTax.compute({ ...incomeTax.defaults, medicalMembers: 0, age: 66 });
    expect(
      figure(at40, 'Income tax for the year') - figure(at66, 'Income tax for the year'),
    ).toBeCloseTo(9_765, 6);
  });

  it('says what is missing', () => {
    expect(incomeTax.problem({ ...incomeTax.defaults, age: 5 })).toMatch(/age/);
    expect(incomeTax.problem({ ...incomeTax.defaults, monthlySalary: 0 })).toMatch(/salary/);
    expect(incomeTax.problem({ ...incomeTax.defaults, medicalMembers: 40 })).toMatch(/medical/);
  });

  it("starts from the client's tax figures, and only the ones on record", () => {
    expect(
      incomeTax.prefill?.map({
        age: 52,
        employmentIncome: 720_000,
        variableIncome: 60_000,
        rentalIncome: 120_000,
        rentalExpenses: 20_000,
        raContributions: 36_000,
        medicalSchemeMembers: 3,
      }),
    ).toEqual({
      age: 52,
      monthlySalary: 60_000,
      annualBonus: 60_000,
      otherAnnualIncome: 100_000,
      monthlyRetirementContribution: 3_000,
      medicalMembers: 3,
    });
    expect(incomeTax.prefill?.map({ employmentIncome: 0, ageFromDateOfBirth: 30 })).toEqual({
      age: 30,
    });
  });
});

describe('capital gains tax', () => {
  it('works an individual selling shares by hand', () => {
    // Gain R700,000, less R50,000: R650,000 × 40% = R260,000 on top of R600,000.
    // Tax on R860,000 is R249,253; on R600,000 it is R150,727.
    const result = cgt.compute(cgt.defaults);
    expect(figure(result, 'Capital gain')).toBe(700_000);
    expect(figure(result, 'Excluded')).toBe(50_000);
    expect(figure(result, 'Added to taxable income')).toBe(260_000);
    expect(figure(result, 'Capital gains tax')).toBeCloseTo(98_526, 6);
    expect(figure(result, 'Kept after tax')).toBeCloseTo(1_500_000 - 98_526, 6);
  });

  it('excludes the first R3 million on the home the owner lives in', () => {
    const small = cgt.compute({ ...cgt.defaults, asset: 'primary-residence' });
    expect(figure(small, 'Capital gains tax')).toBe(0);
    const large = cgt.compute({
      ...cgt.defaults,
      asset: 'primary-residence',
      proceeds: 6_000_000,
      baseCost: 1_000_000,
    });
    // R5m gain, less R3m and R50,000: R1,950,000 × 40% is included.
    expect(figure(large, 'Excluded')).toBe(3_050_000);
    expect(figure(large, 'Added to taxable income')).toBe(780_000);
  });

  it('lets other gains of the year use the annual exclusion first', () => {
    const some = cgt.compute({ ...cgt.defaults, otherGains: 30_000 });
    expect(figure(some, 'Excluded')).toBe(20_000);
    const all = cgt.compute({ ...cgt.defaults, otherGains: 80_000 });
    expect(figure(all, 'Excluded')).toBe(0);
    expect(figure(all, 'Added to taxable income')).toBe(280_000);
  });

  it('taxes a company and a trust at a flat rate with no exclusion', () => {
    const company = cgt.compute({ ...cgt.defaults, owner: 'company' });
    expect(figure(company, 'Capital gains tax')).toBeCloseTo(700_000 * 0.8 * 0.27, 6);
    expect(company.figures.some((f) => f.label === 'Excluded')).toBe(false);
    const trust = cgt.compute({ ...cgt.defaults, owner: 'trust' });
    expect(figure(trust, 'Capital gains tax')).toBeCloseTo(252_000, 6);
    expect(figure(trust, 'Tax as a share of the gain')).toBeCloseTo(36, 6);
  });

  it('charges nothing on a loss, and says it carries forward', () => {
    const result = cgt.compute({ ...cgt.defaults, proceeds: 500_000 });
    expect(figure(result, 'Capital loss')).toBe(300_000);
    // The same label as a sale at a gain, so two saved scenarios line up.
    expect(figure(result, 'Capital gains tax')).toBe(0);
    expect(result.notes.join(' ')).toContain('carries forward');
  });

  it('asks for the owner’s income and age only when an individual owns the asset', () => {
    const shown = (owner: string) =>
      cgt.fields
        .filter((field) => field.visible?.({ ...cgt.defaults, owner }) ?? true)
        .map((field) => field.key);
    expect(shown('individual')).toContain('taxableIncome');
    expect(shown('company')).toEqual(['owner', 'proceeds', 'baseCost']);
    expect(cgt.problem({ ...cgt.defaults, owner: 'company', age: 0 })).toBeNull();
    expect(cgt.problem({ ...cgt.defaults, age: 0 })).toMatch(/age/);
  });

  it('does not reopen a saved scenario on a choice that no longer exists', () => {
    const restored = restoreCalculatorValues(cgt, { owner: 'partnership', proceeds: 10 });
    expect(restored.owner).toBe('individual');
    expect(restored.proceeds).toBe(10);
    expect(restoreCalculatorValues(cgt, { owner: 'trust' }).owner).toBe('trust');
  });
});

describe('interest and dividends tax', () => {
  it('works interest above the exemption and dividends tax by hand', () => {
    // R60,000 − R23,800 = R36,200 at 36%; 20% of R40,000.
    const result = investmentIncome.compute(investmentIncome.defaults);
    expect(figure(result, 'Tax on interest')).toBeCloseTo(13_032, 6);
    expect(figure(result, 'Dividends tax')).toBeCloseTo(8_000, 6);
    expect(figure(result, 'Total tax')).toBeCloseTo(21_032, 6);
    expect(figure(result, 'Kept after tax')).toBeCloseTo(78_968, 6);
    expect(figure(result, 'Interest exemption unused')).toBe(0);
    expect(row(result, 0, 'Total')).toEqual(['Total', 100_000, 23_800, 21_032, 78_968]);
  });

  it('uses the higher exemption from 65 and reports what is unused', () => {
    const result = investmentIncome.compute({
      ...investmentIncome.defaults,
      age: 66,
      interest: 20_000,
    });
    expect(figure(result, 'Tax on interest')).toBe(0);
    expect(figure(result, 'Interest exemption unused')).toBe(14_500);
    expect(result.headline).toContain('R14,500 of the interest exemption is unused');
  });

  it('taxes 20/45 of a foreign dividend as income', () => {
    const result = investmentIncome.compute({
      ...investmentIncome.defaults,
      interest: 0,
      localDividends: 0,
      foreignDividends: 45_000,
    });
    // R20,000 taxable at 36%.
    expect(figure(result, 'Total tax')).toBeCloseTo(7_200, 6);
    expect(row(result, 0, 'Foreign dividends')[2]).toBeCloseTo(25_000, 6);
  });

  it('needs some investment income', () => {
    expect(
      investmentIncome.problem({ ...investmentIncome.defaults, interest: 0, localDividends: 0 }),
    ).toMatch(/interest or the dividends/);
  });
});
