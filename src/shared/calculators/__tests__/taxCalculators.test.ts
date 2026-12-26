/**
 * The tax calculators, checked against figures worked out by hand from the
 * 2026/27 tables.
 */
import { describe, expect, it } from 'vitest';
import { capitalGainsTaxCalculator as cgt } from '../tax/capitalGainsTax';
import { donationsTaxCalculator as donations } from '../tax/donationsTax';
import { incomeTaxCalculator as incomeTax } from '../tax/incomeTax';
import { investmentIncomeTaxCalculator as investmentIncome } from '../tax/investmentIncomeTax';
import { medicalCreditsCalculator as medical } from '../tax/medicalCredits';
import { provisionalTaxCalculator as provisional } from '../tax/provisionalTax';
import { travelAllowanceCalculator as travel, travelCostBand } from '../tax/travelAllowance';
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

describe('donations tax', () => {
  it('taxes what is above the R150,000 exemption at 20%', () => {
    const result = donations.compute(donations.defaults);
    expect(figure(result, 'Covered by the exemption')).toBe(150_000);
    expect(figure(result, 'Taxable donation')).toBe(350_000);
    expect(figure(result, 'Donations tax')).toBeCloseTo(70_000, 6);
    expect(figure(result, 'Cost to the donor')).toBeCloseTo(570_000, 6);
    expect(figure(result, 'Exemption left')).toBe(0);
  });

  it('charges nothing inside the exemption and says what is left of it', () => {
    const result = donations.compute({ ...donations.defaults, donation: 100_000 });
    expect(figure(result, 'Donations tax')).toBe(0);
    expect(figure(result, 'Exemption left')).toBe(50_000);
    expect(result.headline).toContain('R50,000 of the exemption is left');
  });

  it('lets earlier donations of the year use the exemption first', () => {
    const result = donations.compute({
      ...donations.defaults,
      donation: 100_000,
      earlierThisYear: 100_000,
    });
    expect(figure(result, 'Covered by the exemption')).toBe(50_000);
    expect(figure(result, 'Donations tax')).toBeCloseTo(10_000, 6);
  });

  it('gives a company or a trust only the R20,000 casual gift exemption', () => {
    const casual = donations.compute({ ...donations.defaults, donor: 'entity', casualGift: true });
    expect(figure(casual, 'Taxable donation')).toBe(480_000);
    expect(figure(casual, 'Donations tax')).toBeCloseTo(96_000, 6);
    // A donation that is not a casual gift has no exemption at all.
    const other = donations.compute({ ...donations.defaults, donor: 'entity', casualGift: false });
    expect(figure(other, 'Covered by the exemption')).toBe(0);
    expect(figure(other, 'Donations tax')).toBeCloseTo(100_000, 6);
    // The question is only asked of a company or a trust.
    const field = donations.fields.find((f) => f.key === 'casualGift');
    expect(field?.visible?.({ ...donations.defaults, donor: 'individual' })).toBe(false);
    expect(field?.visible?.({ ...donations.defaults, donor: 'entity' })).toBe(true);
  });

  it('charges 25% on lifetime taxable donations above R30 million', () => {
    // R2,150,000 less the exemption is R2 million: R1 million reaches the
    // R30 million mark at 20%, and the second million is at 25%.
    const straddling = donations.compute({
      ...donations.defaults,
      donation: 2_150_000,
      lifetimeTaxable: 29_000_000,
    });
    expect(figure(straddling, 'Donations tax')).toBeCloseTo(450_000, 6);
    expect(straddling.tables[0].rows.map((r) => r[0])).toContain('Tax at 25% on R1,000,000');

    // Earlier donations this year above the exemption count towards the mark.
    const above = donations.compute({
      ...donations.defaults,
      donation: 400_000,
      earlierThisYear: 1_150_000,
      lifetimeTaxable: 29_000_000,
    });
    expect(figure(above, 'Donations tax')).toBeCloseTo(100_000, 6);
  });

  it('needs a donation', () => {
    expect(donations.problem({ ...donations.defaults, donation: 0 })).toMatch(/amount/);
    expect(donations.problem({ ...donations.defaults, earlierThisYear: -1 })).not.toBeNull();
  });
});

describe('medical tax credits', () => {
  it('saves no more tax than there is to save', () => {
    // At 70 on R150,000 there is no tax, so R33,975 of credits saves nothing.
    const values = {
      ...medical.defaults,
      age: 70,
      taxableIncome: 150_000,
      members: 2,
      monthlyContribution: 6_000,
      outOfPocket: 30_000,
    };
    expect(medical.problem(values)).toBeNull();
    const result = medical.compute(values);
    expect(figure(result, 'Total medical tax credits')).toBeCloseTo(33_975, 0);
    expect(figure(result, 'Tax saved in the year')).toBe(0);
    expect(figure(result, 'Tax saved a month')).toBe(0);
    expect(figure(result, 'Credit that cannot be used')).toBeCloseTo(33_975, 0);
    expect(result.headline).toContain('no tax to set them against');

    // With tax to spare, every rand of the credit is saved and nothing is lost.
    const full = medical.compute(medical.defaults);
    expect(figure(full, 'Tax saved in the year')).toBe(figure(full, 'Total medical tax credits'));
    expect(full.figures.some((f) => f.label === 'Credit that cannot be used')).toBe(false);
  });

  it('asks for the contribution that earns the scheme credit', () => {
    expect(medical.problem({ ...medical.defaults, monthlyContribution: 0 })).toBe(
      'Enter the monthly scheme contribution.',
    );
  });

  it('says there is no credit when nothing qualifies', () => {
    const result = medical.compute({
      ...medical.defaults,
      members: 0,
      monthlyContribution: 0,
      outOfPocket: 10_000,
    });
    expect(figure(result, 'Total medical tax credits')).toBe(0);
    expect(result.headline).toBe('No medical tax credit is due on these figures.');
  });

  it('works a family of three under 65 by hand', () => {
    // Scheme credit (376 + 376 + 254) × 12 = R12,072.
    // Contributions R72,000 − 4 × R12,072 = R23,712; plus R30,000 expenses;
    // less 7.5% × R600,000 = R45,000: R8,712 at 25% = R2,178.
    const result = medical.compute(medical.defaults);
    expect(figure(result, 'Scheme fees credit')).toBe(12_072);
    expect(figure(result, 'Additional medical expenses credit')).toBeCloseTo(2_178, 6);
    expect(figure(result, 'Total medical tax credits')).toBeCloseTo(14_250, 6);
    expect(figure(result, 'Tax saved a month')).toBeCloseTo(14_250 / 12, 6);
    expect(row(result, 0, 'Amount the credit is worked on')[1]).toBeCloseTo(8_712, 6);
  });

  it('uses the more generous rule from 65, with no income threshold', () => {
    // Scheme credit 752 × 12 = R9,024. R60,000 − 3 × R9,024 = R32,928;
    // plus R20,000: R52,928 at 33.3% = R17,625.02.
    const values = {
      ...medical.defaults,
      age: 66,
      members: 2,
      monthlyContribution: 5_000,
      outOfPocket: 20_000,
    };
    const result = medical.compute(values);
    expect(figure(result, 'Scheme fees credit')).toBe(9_024);
    expect(figure(result, 'Additional medical expenses credit')).toBeCloseTo(17_625.024, 6);
    expect(result.tables[0].rows.some((r) => String(r[0]).includes('of taxable income'))).toBe(
      false,
    );
    // A disability gives the same rule under 65.
    const disabled = medical.compute({ ...values, age: 40, hasDisability: true });
    expect(figure(disabled, 'Additional medical expenses credit')).toBeCloseTo(17_625.024, 6);
  });

  it('says how far short the expenses are when there is no additional credit', () => {
    const result = medical.compute({ ...medical.defaults, outOfPocket: 10_000 });
    expect(figure(result, 'Additional medical expenses credit')).toBe(0);
    // R45,000 − R23,712 − R10,000.
    expect(result.notes.join(' ')).toContain('R11,288 higher');
    expect(result.headline).toContain('all of it the scheme fees credit');
  });

  it('needs the people a contribution covers', () => {
    expect(medical.problem({ ...medical.defaults, members: 0 })).toMatch(/people/);
    expect(
      medical.problem({ ...medical.defaults, members: 0, monthlyContribution: 0, outOfPocket: 0 }),
    ).not.toBeNull();
    expect(medical.problem({ ...medical.defaults, members: 0, monthlyContribution: 0 })).toBeNull();
  });
});

describe('provisional tax', () => {
  it('does not credit PAYE with covering tax that is nil', () => {
    const result = provisional.compute({
      ...provisional.defaults,
      taxableIncome: 90_000,
      employeesTaxFirstHalf: 0,
      employeesTaxYear: 0,
    });
    expect(figure(result, 'Tax for the year on the estimate')).toBe(0);
    expect(result.headline).not.toContain('PAYE covers');
    expect(result.headline).toContain('no tax is payable');
  });

  it('splits the tax on a R900,000 estimate by hand', () => {
    // R259,783 + 41% × R13,000 = R265,113; less the R17,820 rebate = R247,293.
    // First: half, R123,647 in whole rands, less R60,000 PAYE. Second: all,
    // less R120,000 PAYE and the first.
    const result = provisional.compute(provisional.defaults);
    expect(figure(result, 'Tax for the year on the estimate')).toBe(247_293);
    expect(figure(result, 'First payment')).toBe(63_647);
    expect(figure(result, 'Second payment')).toBe(63_646);
    expect(row(result, 0, 'Half of it')[1]).toBe(123_647);
    // 80% test: R900,000 ÷ 0.8.
    expect(figure(result, 'Actual income the estimate covers')).toBeCloseTo(1_125_000, 6);
  });

  it('extends uninterrupted cover through the basic amount and into the 80% band', () => {
    const covered = (taxableIncome: number, basicAmount: number) =>
      provisional
        .compute({ ...provisional.defaults, taxableIncome, basicAmount })
        .figures.find((f) => f.label === 'Actual income the estimate covers')!;
    expect(covered(700_000, 700_000)).toMatchObject({
      value: 1_000_000,
      meta: expect.stringContaining('basic amount'),
    });
    expect(covered(800_000, 700_000).value).toBe(1_000_000);
    expect(covered(840_000, 700_000).value).toBe(1_050_000);
    expect(covered(840_000, 850_000).value).toBeCloseTo(840_000 / 0.9);
    expect(covered(840_000, 0).value).toBeCloseTo(840_000 / 0.9);
  });

  it('uses the 90% test for a smaller estimate, and the medical credit', () => {
    // R79,998 + 31% × R116,900 = R116,237; less R17,820 = R98,417.
    const values = {
      ...provisional.defaults,
      taxableIncome: 500_000,
      employeesTaxFirstHalf: 0,
      employeesTaxYear: 0,
    };
    const result = provisional.compute(values);
    // Half is R49,208.50, shown and paid as R49,209; the second is the rest.
    expect(figure(result, 'First payment')).toBe(49_209);
    expect(figure(result, 'Second payment')).toBe(49_208);
    expect(figure(result, 'Actual income the estimate covers')).toBeCloseTo(500_000 / 0.9, 6);

    const withScheme = provisional.compute({ ...values, medicalMembers: 2 });
    expect(figure(withScheme, 'Tax for the year on the estimate')).toBeCloseTo(98_417 - 9_024, 6);
  });

  it('takes off the first payment actually made, not one worked out again on a new estimate', () => {
    // August: R49,209 paid on an estimate of R500,000. February: the
    // estimate is now R900,000, with tax of R247,293 for the year.
    const result = provisional.compute({
      ...provisional.defaults,
      employeesTaxFirstHalf: 0,
      employeesTaxYear: 0,
      firstPaid: true,
      firstPaymentMade: 49_209,
    });
    expect(figure(result, 'First payment')).toBe(49_209);
    expect(figure(result, 'Second payment')).toBe(247_293 - 49_209);
    expect(result.tables[0].rows).toContainEqual(['Less: first payment made', -49_209]);
    expect(result.headline).toBe(
      'On an estimated taxable income of R900,000, with R49,209 paid in August, the second payment is R198,084.',
    );
    const field = provisional.fields.find((f) => f.key === 'firstPaymentMade');
    expect(field?.visible?.(provisional.defaults)).toBe(false);
  });

  it('asks for nothing when PAYE covers the tax, and says what is refunded', () => {
    const result = provisional.compute({ ...provisional.defaults, taxableIncome: 500_000 });
    expect(figure(result, 'First payment')).toBe(0);
    expect(figure(result, 'Second payment')).toBe(0);
    expect(result.headline).toContain('no provisional payment is needed');
    expect(result.notes.join(' ')).toContain('R21,583 more');
  });

  it('says when the basic amount protects the estimate', () => {
    const result = provisional.compute({
      ...provisional.defaults,
      taxableIncome: 500_000,
      basicAmount: 450_000,
    });
    expect(result.notes.join(' ')).toContain('at least the basic amount of R450,000');
    const large = provisional.compute({ ...provisional.defaults, basicAmount: 450_000 });
    expect(large.notes.join(' ')).toContain('at least the basic amount');
    const over = provisional.compute({
      ...provisional.defaults,
      taxableIncome: 1_200_000,
      basicAmount: 450_000,
    });
    expect(over.notes.join(' ')).not.toContain('at least the basic amount');
  });

  it('does not take more PAYE in six months than in the year', () => {
    expect(
      provisional.problem({ ...provisional.defaults, employeesTaxFirstHalf: 130_000 }),
    ).toMatch(/first six months/);
    expect(provisional.problem({ ...provisional.defaults, taxableIncome: 0 })).not.toBeNull();
  });
});

describe('travel allowance or company car', () => {
  it('needs an allowance to compare with the car', () => {
    expect(travel.problem({ ...travel.defaults, monthlyAllowance: 0 })).toBe(
      'Enter the monthly travel allowance.',
    );
  });

  it('finds the deemed-cost band for a vehicle value', () => {
    expect(travelCostBand(115_000).fixed).toBe(38_344);
    expect(travelCostBand(115_001).fixed).toBe(68_487);
    expect(travelCostBand(805_000).fixed).toBe(208_106);
    expect(travelCostBand(805_001).fixed).toBe(237_679);
    expect(travelCostBand(2_000_000).fixed).toBe(237_679);
  });

  it('works both options by hand', () => {
    // Band R345,001 to R460,000: R125,393 ÷ 30,000 km + R1.734 + R0.74 a km.
    // Each step is shown, and carried, in whole rands.
    const perKm = 125_393 / 30_000 + 1.734 + 0.74;
    const taxed = 96_000 - Math.round(12_000 * perKm);
    const result = travel.compute(travel.defaults);
    // R700,000 and both additions sit in the 39% bracket.
    expect(figure(result, 'Tax on the travel allowance')).toBe(Math.round(taxed * 0.39));
    // 3.5% × R450,000 × 12 = R189,000, less the 40% business share.
    expect(row(result, 1, 'Benefit at 3.5%')[1]).toBeCloseTo(189_000, 6);
    expect(row(result, 1, 'Benefit taxed')[1]).toBeCloseTo(113_400, 6);
    expect(figure(result, 'Tax on the company car')).toBe(44_226);
    expect(figure(result, 'Business share')).toBeCloseTo(40, 6);
    expect(result.headline).toContain('the travel allowance costs');
    expect(row(result, 0, '12,000 business kilometres')[0]).toContain('at R6.65 each');
  });

  it('uses 3.25% for a car with a maintenance plan', () => {
    const result = travel.compute({ ...travel.defaults, maintenancePlan: true });
    // R175,500 × 60% × 39%.
    expect(figure(result, 'Tax on the company car')).toBeCloseTo(41_067, 4);
  });

  it('stops the deduction at the allowance', () => {
    const result = travel.compute({ ...travel.defaults, businessKm: 30_000 });
    expect(figure(result, 'Tax on the travel allowance')).toBe(0);
    expect(figure(result, 'Tax on the company car')).toBe(0);
    expect(result.notes.join(' ')).toContain('The deduction stops at the allowance');
    expect(result.headline).toContain('the same');
  });

  it('taxes everything when there is no business travel', () => {
    const result = travel.compute({ ...travel.defaults, businessKm: 0 });
    expect(figure(result, 'Tax on the travel allowance')).toBeCloseTo(96_000 * 0.39, 4);
    // R189,000 takes the income past R887,000: the last R2,000 is at 41%.
    expect(figure(result, 'Tax on the company car')).toBeCloseTo(187_000 * 0.39 + 2_000 * 0.41, 4);
  });

  it('checks the kilometres', () => {
    expect(travel.problem({ ...travel.defaults, businessKm: 40_000 })).toMatch(/cannot be more/);
    expect(travel.problem({ ...travel.defaults, totalKm: 0 })).not.toBeNull();
  });
});
