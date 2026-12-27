/**
 * The investment calculators, checked against figures worked out by hand.
 *
 * A return of 12.682503% a year is 1% a month, which keeps the sums short:
 * R1,000 at the end of each month for a year grows to
 * 1,000 × (1.01^12 − 1) ÷ 0.01 = R12,682.50.
 */
import { describe, expect, it } from 'vitest';
import { TAX_YEAR } from '../../tax/taxYear';
import {
  educationFees,
  educationFundingCalculator as education,
  educationSavingNeeded,
  runEducationFund,
} from '../investment/educationFunding';
import { feeImpactCalculator as fees } from '../investment/feeImpact';
import { offshoreAllowanceCalculator as offshore } from '../investment/offshoreAllowance';
import { taxFreeSavingsCalculator as tfsa } from '../investment/taxFreeSavings';
import {
  compareWrappers,
  wrapperComparisonCalculator as wrappers,
} from '../investment/wrapperComparison';
import { openingInputs, type CalculatorResult } from '../types';

const ONE_PERCENT_A_MONTH = 12.682503;

const figure = (result: CalculatorResult, label: string) => {
  const found = result.figures.find((f) => f.label.startsWith(label));
  if (!found) throw new Error(`No figure "${label}"`);
  return found.value;
};

describe('fee impact', () => {
  it('compounds a lump sum at the return less each fee', () => {
    const result = fees.compute({
      lumpSum: 100_000,
      monthlyContribution: 0,
      years: 10,
      annualReturn: 10,
      feesA: 2,
      feesB: 1,
    });
    // 100,000 × 1.08^10, × 1.09^10 and × 1.10^10, in whole rands, and the
    // differences of those rands.
    expect(figure(result, 'First option')).toBe(215_892);
    expect(figure(result, 'Second option')).toBe(236_736);
    expect(figure(result, 'Difference at the end')).toBe(20_844);
    expect(figure(result, 'Cost of fees, first option')).toBe(259_374 - 215_892);
    expect(result.headline).toContain('the second option leaves R20,844 more');
    expect(result.tables[0].rows).toHaveLength(10);
  });

  it('adds monthly contributions paid at the end of each month', () => {
    const result = fees.compute({
      lumpSum: 0,
      monthlyContribution: 1000,
      years: 1,
      annualReturn: ONE_PERCENT_A_MONTH,
      feesA: 0,
      feesB: 0,
    });
    // R12,682.50, shown in whole rands.
    expect(figure(result, 'First option')).toBe(12_683);
    expect(figure(result, 'Paid in over the term')).toBe(12_000);
    expect(result.headline).toContain('the fees are the same');
  });

  it('asks for something to invest and a sensible fee', () => {
    expect(fees.problem({ ...fees.defaults, lumpSum: 0, monthlyContribution: 0 })).toContain(
      'amount invested now',
    );
    expect(fees.problem({ ...fees.defaults, feesA: 11 })).toContain('yearly fees');
    expect(fees.problem({ ...fees.defaults, years: 0 })).toContain('1 and 60');
  });
});

describe('tax-free savings', () => {
  const T = TAX_YEAR.taxFreeSavings;
  const empty = {
    currentValue: 0,
    contributedToDate: 0,
    contributedThisYear: 0,
    monthlyContribution: 5000,
    contributionEscalation: 0,
    years: 20,
    annualReturn: 0,
    annualFees: 0,
    inflation: 0,
  };

  it('raises the planned payment yearly, still respecting annual and lifetime room', () => {
    const values = {
      ...empty,
      monthlyContribution: 3_600,
      contributionEscalation: 10,
      contributedToDate: 400_000,
      years: 4,
    };
    const result = tfsa.compute(values);
    expect(result.tables[0].rows.map((r) => r[1])).toEqual([43_200, 46_000, 10_800, 0]);
    expect(figure(result, 'Value at the end')).toBeCloseTo(100_000, 2);
    expect(tfsa.problem({ ...values, contributionEscalation: 51 })).toContain(
      'yearly contribution increase',
    );
  });

  it('distinguishes an annual excess already paid from future monthly plans', () => {
    const result = (paid: number) =>
      tfsa.compute({
        ...empty,
        contributedToDate: paid,
        contributedThisYear: paid,
        monthlyContribution: 0,
      });
    const room = (paid: number) =>
      result(paid).figures.find((x) => x.label === 'Room left this tax year');
    expect(room(T.annualLimit)?.tone).toBe('neutral');
    expect(room(T.annualLimit + 4000)?.tone).toBe('warn');
    expect(room(T.annualLimit + 4000)?.meta).toContain('R1,600');
    expect(result(T.annualLimit + 4000).notes.join(' ')).toContain('R4,000 already paid');
  });
  it('pays in no more than the yearly limit, and stops at the lifetime limit', () => {
    const result = tfsa.compute(empty);
    const rows = result.tables[0].rows;
    // 5,000 a month is 60,000 a year: 14,000 over the 46,000 limit.
    expect(rows[0].slice(0, 3)).toEqual([1, T.annualLimit, T.annualLimit]);
    expect(rows[0][3]).toBeCloseTo(T.annualLimit, 6);
    // Ten full years are 460,000, so year 11 has room for 40,000 and no more.
    expect(rows[10][1]).toBe(40_000);
    expect(rows[11][1]).toBe(0);
    expect(figure(result, 'Lifetime limit reached in year')).toBe(11);
    // With no return, the account is worth exactly what went in.
    expect(figure(result, 'Value at the end')).toBeCloseTo(T.lifetimeLimit, 2);
    expect(figure(result, 'Tax-free growth')).toBeCloseTo(0, 2);
    expect(result.notes.join(' ')).toContain('R14,000 more than the yearly limit');
    expect(result.notes.join(' ')).toContain('a penalty of R5,600');
  });

  it("takes this tax year's contributions off the room left", () => {
    const result = tfsa.compute({
      ...empty,
      contributedToDate: 130_000,
      contributedThisYear: 30_000,
      monthlyContribution: 1000,
    });
    expect(figure(result, 'Room left this tax year')).toBe(16_000);
    expect(figure(result, 'Room left in a lifetime')).toBe(370_000);
    // 12,000 planned fits the 16,000 left.
    expect(result.tables[0].rows[0][1]).toBe(12_000);
    expect(result.notes.join(' ')).not.toContain('penalty of');
  });

  it('grows what is in the account at the return less fees', () => {
    const result = tfsa.compute({
      ...empty,
      monthlyContribution: 1000,
      years: 1,
      annualReturn: ONE_PERCENT_A_MONTH + 1,
      annualFees: 1,
    });
    expect(figure(result, 'Value at the end')).toBeCloseTo(12_682.5, 1);
    expect(result.figures[0].meta).toBe('In 1 year');
    expect(result.headline).toContain('in 1 year,');
  });

  it('leaves no more room this year than the lifetime limit allows', () => {
    // R490,000 of the R500,000 is used: R10,000 can still go in, not R46,000.
    const result = tfsa.compute({
      ...empty,
      contributedToDate: 490_000,
      monthlyContribution: 1000,
    });
    expect(figure(result, 'Room left this tax year')).toBe(10_000);
    expect(figure(result, 'Room left in a lifetime')).toBe(10_000);
    expect(result.tables[0].rows[0][1]).toBe(10_000);
  });

  it('does not call a plan over the limit because of what was paid in earlier this year', () => {
    // R30,000 paid in and R3,800 a month is only over if twelve more months
    // fall in this tax year, which the calculator cannot know.
    const result = tfsa.compute({
      ...empty,
      contributedToDate: 30_000,
      contributedThisYear: 30_000,
      monthlyContribution: 3_800,
    });
    const notes = result.notes.join(' ');
    expect(notes).not.toContain('a penalty of');
    expect(notes).toContain('R16,000 of room is left');
    expect(notes).toContain('4 months at R3,800 a month');
    const room = result.figures.find((f) => f.label === 'Room left this tax year');
    expect(room?.meta).toBe('Used up in 4 months at this saving');
    expect(room?.tone).toBe('warn');
  });

  it('pays the planned amount each month until the room runs out', () => {
    // R10,000 of lifetime room at R1,000 a month and 1% a month: ten payments,
    // then two months of growth, not R10,000 spread over twelve months.
    const result = tfsa.compute({
      ...empty,
      contributedToDate: 490_000,
      monthlyContribution: 1000,
      years: 1,
      annualReturn: ONE_PERCENT_A_MONTH,
    });
    expect(result.tables[0].rows[0][1]).toBe(10_000);
    expect(result.tables[0].rows[0][3]).toBeCloseTo(10_672.5, 1);
  });

  it('rejects a year that is larger than the total', () => {
    expect(
      tfsa.problem({ ...tfsa.defaults, contributedToDate: 10_000, contributedThisYear: 20_000 }),
    ).toContain('cannot be more');
  });
});

describe('offshore allowance', () => {
  it('fills the discretionary allowance first, then the foreign investment allowance', () => {
    const result = offshore.compute(offshore.defaults);
    // 2,000,000 less 250,000 used leaves 1,750,000; the other 1,250,000 of the 3,000,000 needs a PIN.
    expect(figure(result, 'Discretionary allowance left')).toBe(1_750_000);
    expect(figure(result, 'Transfer without tax clearance')).toBe(1_750_000);
    expect(figure(result, 'Transfer needing a tax compliance PIN')).toBe(1_250_000);
    expect(figure(result, 'Transfer needing Reserve Bank approval')).toBe(0);
    expect(result.tables[0].rows[1]).toEqual([
      'Foreign investment',
      10_000_000,
      0,
      1_250_000,
      8_750_000,
    ]);
  });

  it('gives each adult both allowances and sends the rest for approval', () => {
    const result = offshore.compute({
      discretionaryUsed: 0,
      foreignInvestmentUsed: 0,
      plannedTransfer: 30_000_000,
      adults: 2,
    });
    expect(figure(result, 'Transfer without tax clearance')).toBe(4_000_000);
    expect(figure(result, 'Transfer needing a tax compliance PIN')).toBe(20_000_000);
    expect(figure(result, 'Transfer needing Reserve Bank approval')).toBe(6_000_000);
    expect(result.headline).toContain('R6,000,000 needs Reserve Bank approval');
  });

  it('says when a transfer needs no clearance, and what is left with none planned', () => {
    expect(offshore.compute({ ...offshore.defaults, plannedTransfer: 500_000 }).headline).toContain(
      'no tax clearance is needed',
    );
    expect(offshore.compute({ ...offshore.defaults, plannedTransfer: 0 }).headline).toContain(
      'R1,750,000 can still go abroad',
    );
  });
});

describe('wrapper comparison', () => {
  const oneYear = {
    contributedToDate: 0,
    contributedThisYear: 0,
    monthlyContribution: 1000,
    contributionEscalation: 0,
    years: 1,
    marginalRate: 40,
    retirementTaxRate: 20,
    annualReturn: ONE_PERCENT_A_MONTH,
    annualFees: 0,
    interestShare: 0,
  };
  const named = (v: typeof oneYear) =>
    Object.fromEntries(compareWrappers(v).map((wrapper) => [wrapper.label, wrapper]));

  it('grosses up the retirement annuity contribution and taxes it on the way out', () => {
    const ra = named(oneYear)['Retirement annuity'];
    // 1,000 of take-home pay at 40% buys 1,666.67, which grows to 21,137.51.
    expect(ra.invested).toBeCloseTo(1666.67, 2);
    expect(ra.value).toBeCloseTo(21_137.51, 1);
    // A third is a lump sum below the tax-free 550,000; the rest is taxed at 20%.
    expect(ra.tax).toBeCloseTo((21_137.51 * 2 * 0.2) / 3, 1);
    expect(ra.afterTax).toBeCloseTo(18_319.17, 1);
  });

  it('taxes growth in an endowment at 30% of the included gain, and nothing in tax-free savings', () => {
    const all = named(oneYear);
    expect(all['Tax-free savings'].afterTax).toBeCloseTo(12_682.5, 1);
    // The gain of 682.50 × 40% inclusion × 30%.
    expect(all.Endowment.tax).toBeCloseTo(81.9, 1);
    // The same gain is under the R50,000 annual exclusion in a unit trust.
    expect(all['Unit trust'].tax).toBe(0);
    expect(all['Unit trust'].afterTax).toBeCloseTo(12_682.5, 1);
  });

  it('taxes interest each year, leaving no gain to tax at the end', () => {
    const all = named({ ...oneYear, interestShare: 100 });
    // After 40% tax the return is 7.6095%.
    const monthly = Math.pow(1 + (ONE_PERCENT_A_MONTH / 100) * 0.6, 1 / 12) - 1;
    const expected = (1000 * (Math.pow(1 + monthly, 12) - 1)) / monthly;
    expect(all['Unit trust'].value).toBeCloseTo(expected, 2);
    expect(all['Unit trust'].tax).toBeCloseTo(0, 6);
    expect(all['Unit trust'].afterTax).toBeLessThan(all['Tax-free savings'].afterTax);
  });

  it('gives a loss no tax relief', () => {
    // Interest is never negative, so a loss is not reduced by income tax: the
    // unit trust loses as much as the tax-free account.
    const all = named({
      ...oneYear,
      years: 20,
      annualReturn: -10,
      interestShare: 100,
      marginalRate: 45,
    });
    expect(all['Unit trust'].value).toBeCloseTo(all['Tax-free savings'].value, 6);
    expect(all.Endowment.value).toBeCloseTo(all['Tax-free savings'].value, 6);
    expect(all['Unit trust'].afterTax).toBeCloseTo(all['Tax-free savings'].afterTax, 6);
  });

  it('prefers the endowment to the unit trust only above a 30% marginal rate', () => {
    const base = { ...wrappers.defaults, interestShare: 100 };
    const high = Object.fromEntries(
      compareWrappers({ ...base, marginalRate: 45 }).map((w) => [w.label, w.afterTax]),
    );
    const low = Object.fromEntries(
      compareWrappers({ ...base, marginalRate: 18 }).map((w) => [w.label, w.afterTax]),
    );
    expect(high.Endowment).toBeGreaterThan(high['Unit trust']);
    expect(low['Unit trust']).toBeGreaterThan(low.Endowment);
  });

  it.each([
    [500_000, 0, false],
    [140_001, 0, false],
    [140_000, 10_001, false],
    [140_000, 10_000, true],
    [0, 0, true],
  ] as const)(
    'carries tax-free contributions of %i total and %i this year into the comparison',
    (contributedToDate, contributedThisYear, fits) => {
      const values = {
        ...tfsa.defaults,
        currentValue: 0,
        monthlyContribution: 3_000,
        years: 10,
        contributedToDate,
        contributedThisYear,
      };
      const carried = tfsa.handOffs
        ?.find((h) => h.to === 'wrapper-comparison')
        ?.carry(values, tfsa.compute(values));
      expect(carried).toMatchObject({ contributedToDate, contributedThisYear });
      const { values: compared } = openingInputs(wrappers, {
        ...carried,
        marginalRate: 18,
        retirementTaxRate: 30,
      });
      expect(wrappers.problem(compared)).toBeNull();
      const result = wrappers.compute(compared);
      expect(result.headline.includes('tax-free savings leaves the most')).toBe(fits);
      expect(result.figures.some((f) => f.label === 'Tax-free savings')).toBe(fits);
      expect(result.tables[0].rows.some((row) => row[0] === 'Tax-free savings')).toBe(fits);
      if (!fits) expect(result.notes[0]).toContain('excluded');
    },
  );

  it.each([0, 6, -10])(
    'keeps a yearly change of %i percent to savings across all wrappers',
    (contributionEscalation) => {
      const values = {
        ...tfsa.defaults,
        currentValue: 0,
        contributedToDate: 0,
        monthlyContribution: 1_000,
        years: 10,
        contributionEscalation,
        annualReturn: 0,
        annualFees: 0,
      };
      const projection = tfsa.compute(values);
      const carried = tfsa.handOffs
        ?.find((h) => h.to === 'wrapper-comparison')
        ?.carry(values, projection);
      const { values: compared } = openingInputs(wrappers, {
        ...carried,
        marginalRate: 0,
        retirementTaxRate: 0,
      });
      expect(compared.contributionEscalation).toBe(contributionEscalation);
      expect(wrappers.problem(compared)).toBeNull();
      const expected = Math.round(figure(projection, 'Value at the end'));
      if (contributionEscalation === 6) expect(expected).toBe(158_170);
      expect(wrappers.compute(compared).figures.map((f) => f.value)).toEqual(
        Array(4).fill(expected),
      );
    },
  );

  it('checks the first year, every later year and lifetime room on the actual schedule', () => {
    const plan = { ...oneYear, contributionEscalation: 10, years: 2 };
    // R12,000 and R13,200 use exactly R25,200 over both years.
    expect(named({ ...plan, contributedToDate: 474_800 })['Tax-free savings']).toBeTruthy();
    expect(named({ ...plan, contributedToDate: 474_801 })['Tax-free savings']).toBeUndefined();
    expect(
      named({ ...plan, contributedToDate: 34_001, contributedThisYear: 34_001 })[
        'Tax-free savings'
      ],
    ).toBeUndefined();
    const exceeds = { ...plan, monthlyContribution: 3_600 };
    expect(named(exceeds)['Tax-free savings']).toBeUndefined();
    expect(wrappers.compute(exceeds).notes[0]).toContain('year 2');
  });

  it('applies the retirement deduction cap only in the years that exceed it', () => {
    const plan = {
      ...oneYear,
      years: 2,
      annualReturn: 0,
      monthlyContribution: 20_000,
      contributionEscalation: 50,
    };
    const all = named(plan);
    // R240k / 60% in year one, R360k + 40% of R430k in year two.
    expect(all['Retirement annuity'].value).toBeCloseTo(932_000, 2);
    expect(all['Retirement annuity'].tax).toBeCloseTo(((932_000 * 2) / 3) * 0.2, 2);
    expect(all['Unit trust'].value).toBeCloseTo(600_000, 2);
    expect(wrappers.compute(plan).notes.join(' ')).toContain('R430,000');
  });

  it('rejects inconsistent tax-free contribution history', () => {
    expect(wrappers.problem({ ...oneYear, contributedToDate: -1 })).toContain('zero or more');
    expect(wrappers.problem({ ...oneYear, contributedThisYear: 100 })).toContain('cannot exceed');
  });

  it('restores old comparisons with flat payments and checks new increases', () => {
    const saved: Record<string, number> = { ...oneYear, years: 10 };
    delete saved.contributionEscalation;
    const legacy = openingInputs(wrappers, saved);
    expect(legacy.unanswered).toEqual([]);
    expect(legacy.values.contributionEscalation).toBe(0);
    expect(wrappers.compute(legacy.values)).toEqual(wrappers.compute({ ...oneYear, years: 10 }));
    expect(wrappers.problem({ ...oneYear, contributionEscalation: 51 })).toContain(
      'yearly contribution',
    );
  });

  it('compounds the original payments for longer than the increased payments', () => {
    const values = { ...oneYear, years: 2, contributionEscalation: 10, marginalRate: 0 };
    const all = named(values);
    // The original payments grow for one more year before the final balance.
    const expected = 12_682.503 * (1.01 ** 12 + 1.1);
    for (const wrapper of Object.values(all)) expect(wrapper.value).toBeCloseTo(expected, 1);
  });

  it('names the best and the worst, and flags a saving above the tax-free limit', () => {
    const result = wrappers.compute({ ...wrappers.defaults, monthlyContribution: 5000 });
    expect(result.headline).toMatch(/leaves the most at R[\d,]+ and .+ the least at R[\d,]+/);
    expect(result.figures.filter((f) => f.tone === 'ok')).toHaveLength(1);
    expect(result.notes.join(' ')).toContain('more than the tax-free savings limit of R3,833');
    expect(wrappers.compute(wrappers.defaults).notes.join(' ')).toContain(
      'lifetime limit of R500,000 is reached',
    );
  });

  it('limits reinvested tax savings and offsets undeducted contributions just once on exit', () => {
    const inputs = {
      ...oneYear,
      monthlyContribution: 100_000,
      marginalRate: 45,
      retirementTaxRate: 45,
      annualReturn: 0,
    };
    const ra = named(inputs)['Retirement annuity'];
    // R430,000 deductible, with R963,500 that receives no deduction.
    expect(ra.invested * 12).toBe(1_393_500);
    expect(ra.tax).toBeCloseTo(193_500, 2);
    const result = wrappers.compute(inputs);
    expect(result.headline).toContain('all eligible wrappers leave the same amount');
    expect(result.figures.map((f) => f.value)).toEqual([1_200_000, 1_200_000, 1_200_000]);
    const twoYears = named({ ...inputs, years: 2 })['Retirement annuity'];
    expect(twoYears.afterTax).toBeCloseTo(2_400_000, 2);
  });

  it('says when the retirement annuity contribution passes the deduction cap', () => {
    const result = wrappers.compute({ ...wrappers.defaults, monthlyContribution: 30_000 });
    expect(result.notes.join(' ')).toContain('more than the R430,000 that can be deducted');
  });
});

describe('education funding', () => {
  const university = {
    childAge: 17,
    schoolStartAge: 6,
    schoolYears: 0,
    schoolCostToday: 0,
    universityStartAge: 18,
    universityYears: 1,
    universityCostToday: 100_000,
    savedAlready: 0,
    educationInflation: 10,
    annualReturn: 0,
    annualFees: 0,
    contributionEscalation: 0,
  };

  it('stops saving after the final payable fee even when a later phase is fully sponsored', () => {
    const plan = {
      ...university,
      childAge: 16,
      schoolStartAge: 6,
      schoolYears: 12,
      schoolCostToday: 60000,
      universityYears: 4,
      universityCostToday: 0,
      educationInflation: 0,
      savedAlready: 60000,
    };
    expect(educationFees(plan)).toEqual([60000, 60000]);
    expect(education.compute(plan)).toEqual(education.compute({ ...plan, universityYears: 0 }));
    expect(
      educationFees({
        ...plan,
        universityStartAge: 19,
        universityYears: 1,
        universityCostToday: 50000,
      }),
    ).toEqual([60000, 60000, 0, 50000]);
  });

  it('grows each fee at education inflation from today', () => {
    const due = educationFees(education.defaults);
    // Ages 3 to 21.
    expect(due).toHaveLength(19);
    expect(due[0]).toBe(0);
    // School at 6: 60,000 × 1.08^3. University at 18: 150,000 × 1.08^15.
    expect(due[3]).toBeCloseTo(75_582.72, 1);
    expect(due[15]).toBeCloseTo(475_825.37, 0);
  });

  it('solves the saving for one fee a year away', () => {
    // 110,000 in a year: twelve savings with no return.
    expect(figure(education.compute(university), 'Saving a month')).toBeCloseTo(110_000 / 12, 2);
    // At 1% a month, 110,000 ÷ 12.6825.
    expect(
      figure(
        education.compute({ ...university, annualReturn: ONE_PERCENT_A_MONTH }),
        'Saving a month',
      ),
    ).toBeCloseTo(110_000 / 12.682503, 1);
  });

  it('needs no saving when the fund already covers the fees', () => {
    const result = education.compute({ ...university, savedAlready: 110_000 });
    expect(figure(result, 'Saving a month')).toBe(0);
    expect(result.headline).toContain('no further saving is needed');
    expect(result.notes.join(' ')).toContain('R0 left after the final fee');
    const surplus = education.compute({ ...university, savedAlready: 130_000 });
    expect(surplus.notes.join(' ')).toContain('R20,000 left after the final fee');
  });

  it('reports the balance left when a large early fee sets the minimum saving', () => {
    const result = education.compute({
      ...university,
      childAge: 16,
      schoolStartAge: 17,
      schoolYears: 1,
      schoolCostToday: 120_000,
      universityCostToday: 30_000,
      educationInflation: 0,
    });
    expect(figure(result, 'Saving a month')).toBeCloseTo(10_000, 2);
    expect(result.tables[0].rows.at(-1)![3]).toBeCloseTo(90_000, 0);
    expect(result.notes.join(' ')).toContain('R90,000 left after the final fee');
    expect(result.headline).not.toContain('rising each year');
  });

  it('sets a fee already due apart from the saving for the rest', () => {
    const result = education.compute({
      ...university,
      childAge: 18,
      universityYears: 2,
      savedAlready: 40_000,
    });
    // 100,000 due now against 40,000 saved; 110,000 next year from twelve savings.
    expect(figure(result, "Short on this year's fees")).toBe(60_000);
    expect(figure(result, 'Saving a month')).toBeCloseTo(110_000 / 12, 2);
    expect(result.notes.join(' ')).toContain("R60,000 of this year's fees is not covered");
  });

  it('finds the least saving that pays every fee on the defaults', () => {
    const due = educationFees(education.defaults);
    const saving = educationSavingNeeded(education.defaults, due);
    expect(saving).toBeGreaterThan(0);
    expect(runEducationFund(education.defaults, due, saving).lowest).toBeGreaterThanOrEqual(-0.01);
    expect(runEducationFund(education.defaults, due, saving - 1).lowest).toBeLessThan(0);
    const result = education.compute(education.defaults);
    expect(result.tables[0].rows).toHaveLength(19);
    // Nothing is saved in the year the last fee is paid.
    expect(result.tables[0].rows[18][2]).toBe(0);
  });

  it('asks for fees that are still to come', () => {
    expect(education.problem({ ...university, childAge: 25 })).toContain('still to come');
    expect(education.problem({ ...university, universityCostToday: 0 })).toContain('still to come');
    expect(education.problem({ ...university, childAge: 31 })).toContain('from 0 to 30');
  });
});
