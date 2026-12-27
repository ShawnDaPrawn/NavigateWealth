/**
 * What each calculator hands to the next: the figure the adviser would
 * otherwise copy across by hand.
 */
import { describe, expect, it } from 'vitest';
import { findCalculator } from '../catalogue';
import { figureValue, openingInputs, type CalculatorValues } from '../types';
import { readScreen } from '../screen';

function carry(from: string, to: string, changes: CalculatorValues = {}) {
  const calculator = findCalculator(from);
  if (!calculator) throw new Error(`No calculator "${from}"`);
  const handOff = calculator.handOffs?.find((candidate) => candidate.to === to);
  if (!handOff) throw new Error(`No hand-off from "${from}" to "${to}"`);
  const values = { ...calculator.defaults, ...changes };
  return handOff.carry(values, calculator.compute(values));
}

describe('hand-offs', () => {
  it('takes what is left after a retirement lump sum into an annuity', () => {
    // 6,000,000 less the 2,000,000 taken in cash.
    expect(carry('retirement-lump-sum', 'living-annuity')).toEqual({ capital: 4_000_000 });
    expect(carry('retirement-lump-sum', 'annuity-comparison')).toEqual({ capital: 4_000_000 });
    // Nothing is left to annuitise when all of it is taken.
    expect(
      carry('retirement-lump-sum', 'living-annuity', { fundValue: 300_000, lumpSum: 300_000 }),
    ).toBeNull();
  });

  it('takes an estate into the liquidity check without counting cover or capital gains tax twice', () => {
    const carried = carry('estate-duty', 'estate-liquidity');
    expect(carried).toMatchObject({ lifeCoverToEstate: 0, capitalGainsTax: 0, assets: 12_000_000 });
    const liquidity = findCalculator('estate-liquidity');
    const values = { ...liquidity?.defaults, ...carried };
    expect(liquidity?.problem(values)).toBeNull();
    // Estate duty does not ask how much is cash, so none is carried: the
    // liquidity check asks for it rather than assume it.
    expect(carried).not.toHaveProperty('liquidAssets');
    const small = carry('estate-duty', 'estate-liquidity', { assets: 800_000, liabilities: 0 });
    expect(liquidity?.problem({ ...liquidity.defaults, ...small })).toContain(
      'cannot be more than the assets',
    );
  });

  it("works the same duty in the liquidity check, a spouse's unused abatement included", () => {
    const changes = { policiesToBeneficiaries: 0, portedAbatement: 3_500_000 };
    const duty = findCalculator('estate-duty');
    const dutyResult = duty?.compute({ ...duty.defaults, ...changes });
    const carried = carry('estate-duty', 'estate-liquidity', changes);
    expect(carried?.portedAbatement).toBe(3_500_000);
    const liquidity = findCalculator('estate-liquidity');
    const result = liquidity?.compute({ ...liquidity.defaults, ...carried });
    const dutyOf = (r: typeof result) => r?.figures.find((f) => f.label === 'Estate duty')?.value;
    expect(dutyOf(result)).toBe(dutyOf(dutyResult));
    expect(dutyOf(result)).toBe(583_400);
  });

  it('carries life cover paid to beneficiaries: duty counts it, the executor never has it', () => {
    const duty = findCalculator('estate-duty');
    const dutyResult = duty?.compute(duty.defaults);
    const carried = carry('estate-duty', 'estate-liquidity');
    expect(carried?.policiesToBeneficiaries).toBe(2_000_000);
    const liquidity = findCalculator('estate-liquidity');
    const values = { ...liquidity?.defaults, ...carried };
    const result = liquidity?.compute(values);
    const figure = (r: typeof result, label: string) =>
      r?.figures.find((f) => f.label === label)?.value;
    expect(figure(result, 'Estate duty')).toBe(figure(dutyResult, 'Estate duty'));
    expect(figure(result, 'Estate duty')).toBe(1_683_400);
    // The policies raise the duty to be paid but add nothing to the cash available.
    const without = liquidity?.compute({ ...values, policiesToBeneficiaries: 0 });
    expect(figure(result, 'Cash the estate has')).toBe(figure(without, 'Cash the estate has'));
    expect(figure(result, 'Estate duty')).toBe(figure(without, 'Estate duty')! + 400_000);
  });

  it('offers the annuity link only for ages it accepts', () => {
    for (const retirementAge of [39, 40, 99, 100]) {
      const next = carry('retirement', 'living-annuity', { currentAge: 32, retirementAge });
      if (retirementAge === 39 || retirementAge === 100) expect(next).toBeNull();
      else expect(next?.age).toBe(retirementAge);
    }
  });

  it('takes the projected capital and the retirement age into a living annuity', () => {
    const planner = findCalculator('retirement');
    const result = planner?.compute(planner.defaults);
    const atRetirement =
      result?.figures.find((figure) => figure.label === 'Capital at retirement')?.value ?? 0;
    // The living annuity reads its figures as today's money: 25 years at 6% inflation.
    expect(carry('retirement', 'living-annuity')).toEqual({
      capital: atRetirement / Math.pow(1.06, 25),
      age: 65,
      annualReturn: 8,
      annualFees: 0,
      inflation: 6,
    });
  });

  it.each([
    [0, 2160, 3600],
    [2, 0, 0],
  ])(
    'retains credits for %i scheme members after opening and restoring the linked calculators',
    (medicalMembers, saving, tax) => {
      const source = { monthlySalary: 10_000, monthlyRetirementContribution: 0, medicalMembers };
      for (const [id, values, label, expected] of [
        ['ra-tax-benefit', { contributionMonthly: 1000 }, 'Tax saved in the year', saving],
        ['capital-gains-tax', { proceeds: 200_000, baseCost: 100_000 }, 'Capital gains tax', tax],
      ] as const) {
        const destination = findCalculator(id)!;
        const linked = openingInputs(destination, {
          ...carry('income-tax', id, source),
          ...values,
        });
        const saved = JSON.parse(JSON.stringify(linked.values));
        const restored = openingInputs(destination, saved);
        expect(restored.values.medicalMembers).toBe(medicalMembers);
        expect(figureValue(readScreen(destination, restored).result!, label)).toBe(expected);
        delete saved.medicalMembers;
        const legacy = openingInputs(destination, saved);
        expect(legacy.values.medicalMembers).toBe(0);
        expect(readScreen(destination, legacy).result).toBeTruthy();
      }
    },
  );

  it('takes income before the retirement deduction into the retirement annuity sum', () => {
    // 50,000 × 12, with the 5,000 a month already contributed carried separately.
    expect(carry('income-tax', 'ra-tax-benefit')).toEqual({
      age: 40,
      taxableIncome: 600_000,
      existingMonthly: 5000,
      medicalMembers: 2,
    });
    // Capital gains tax starts from taxable income: 600,000 less the 60,000 deducted.
    expect(carry('income-tax', 'capital-gains-tax')).toEqual({
      owner: 'individual',
      taxableIncome: 540_000,
      medicalMembers: 2,
      age: 40,
    });
    expect(carry('income-tax', 'wrapper-comparison')).toEqual({ marginalRate: 36 });
  });

  it('takes the affordable loan into the repayment and rent-or-buy sums', () => {
    const repayment = carry('bond-affordability', 'bond-repayment');
    expect(repayment).toMatchObject({ interestRate: 10.75, termYears: 20 });
    expect(repayment?.loanAmount).toBeCloseTo(2_363_999, 0);
    const buy = carry('bond-affordability', 'rent-or-buy');
    expect(buy).toMatchObject({ deposit: 200_000, interestRate: 10.75, termYears: 20 });
    expect(buy?.price).toBeCloseTo(2_563_999, 0);
    // No loan, nothing to carry.
    expect(carry('bond-affordability', 'bond-repayment', { livingExpenses: 60_000 })).toBeNull();
  });

  it('carries an extra bond payment only when there is one', () => {
    expect(carry('bond-repayment', 'bond-or-invest')).toEqual({
      loanBalance: 1_500_000,
      interestRate: 10.5,
      yearsLeft: 20,
    });
    expect(carry('bond-repayment', 'bond-or-invest', { extraMonthly: 2500 })).toMatchObject({
      extraMonthly: 2500,
    });
  });

  it('sets an emergency fund from a budget without the saving', () => {
    // 44,500 of spending less the 4,500 saved; 500 is left over to save.
    expect(carry('budget', 'emergency-fund')).toEqual({
      monthlyExpenses: 40_000,
      saved: 60_000,
      monthlySaving: 500,
    });
    // A budget that is short has nothing to put towards it.
    expect(carry('budget', 'emergency-fund', { housing: 20_000 })).toMatchObject({
      monthlySaving: 0,
    });
  });

  it('projects the saving a goal needs', () => {
    const goal = findCalculator('savings-goal');
    const needed = goal
      ?.compute(goal.defaults)
      .figures.find((figure) => figure.label === 'Monthly saving needed')?.value;
    expect(carry('savings-goal', 'savings-growth')).toMatchObject({
      lumpSum: 50_000,
      monthlyContribution: needed,
      years: 10,
    });
    // The projection ends at the cost of the goal.
    const growth = findCalculator('savings-growth');
    const carried = carry('savings-goal', 'savings-growth');
    const projected = growth?.compute({ ...growth.defaults, ...carried });
    const cost = goal
      ?.compute(goal.defaults)
      .figures.find((f) => f.label === 'Cost of the goal then');
    expect(projected?.figures[0].value).toBeCloseTo(cost?.value ?? 0, 0);
  });

  // The links between the public calculators: each carries only figures the
  // visitor gave or the answer worked out, under the next calculator's keys.
  it('takes a retirement saving into the cost of putting it off', () => {
    const planner = findCalculator('retirement')!.defaults;
    expect(carry('retirement', 'cost-of-delay')).toMatchObject({
      monthlyContribution: planner.monthlyContribution,
      years: Number(planner.retirementAge) - Number(planner.currentAge),
    });
    expect(carry('retirement', 'cost-of-delay', { monthlyContribution: 0 })).toBeNull();
    expect(carry('retirement', 'cost-of-delay', { currentAge: 64, retirementAge: 65 })).toBeNull();
  });

  it.each([
    { salaryEscalation: 7, annualFees: 0, inflation: 6 },
    { salaryEscalation: 8.5, annualFees: 1.5, inflation: 0 },
    { salaryEscalation: 0, annualFees: 1, inflation: 5 },
  ])('projects the same contributions before and after the delay hand-off with %o', (rates) => {
    const planner = findCalculator('retirement')!;
    const delay = findCalculator('cost-of-delay')!;
    const values = {
      ...rates,
      currentAge: 40,
      retirementAge: 65,
      grossMonthlyIncome: 50_000,
      currentRetirementSavings: 0,
      monthlyContribution: 7_500,
      preRetirementReturn: 10,
    };
    const plan = readScreen(planner, openingInputs(planner, values)).result!;
    const inputs = openingInputs(delay, {
      ...carry('retirement', 'cost-of-delay', values),
      delayYears: 5,
    });
    const comparison = readScreen(delay, inputs).result!;
    const deflator = (1 + rates.inflation / 100) ** 25;
    const now = figureValue(plan, 'Capital at retirement')! / deflator;
    // Only the first five years of payments are lost, with their growth to age 65.
    const yearFive = Number(plan.tables[0].rows[4][4]);
    const lost = (yearFive * (1 + (10 - rates.annualFees) / 100) ** 20) / deflator;
    expect(figureValue(comparison, 'Starting now')).toBeCloseTo(now, 2);
    expect(figureValue(comparison, 'Starting later')).toBeCloseTo(now - lost, 2);
    expect(comparison.tables[0].rows[5][2]).toBeCloseTo(lost, 2);
  });

  it('takes the age and years to retirement from a withdrawal into the retirement check', () => {
    expect(carry('two-pot', 'retirement')).toMatchObject({ currentAge: 40, retirementAge: 65 });
    expect(carry('two-pot', 'retirement', { yearsToRetirement: 0 })).toBeNull();
  });

  it('takes age, salary and retirement saving from income tax into the retirement check', () => {
    const tax = findCalculator('income-tax')!.defaults;
    expect(carry('income-tax', 'retirement')).toEqual({
      currentAge: tax.age,
      grossMonthlyIncome: tax.monthlySalary,
      monthlyContribution: tax.monthlyRetirementContribution,
    });
  });

  it('takes the bond into the debts life cover would clear', () => {
    expect(carry('bond-repayment', 'life-cover')).toEqual({ debts: 1_500_000 });
  });

  it('sets a savings goal from an emergency fund target, only while it is short', () => {
    const fund = findCalculator('emergency-fund')!;
    const target = fund.compute(fund.defaults).figures.find((f) => f.label === 'Target')!.value;
    expect(carry('emergency-fund', 'savings-goal')).toEqual({
      goalToday: target,
      alreadySaved: fund.defaults.saved,
    });
    expect(carry('emergency-fund', 'savings-goal', { saved: target })).toBeNull();
  });

  it('takes the monthly saving a goal or school fees need into tax-free savings', () => {
    const goal = findCalculator('savings-goal')!;
    const monthly = goal.compute(goal.defaults).figures[0].value;
    expect(carry('savings-goal', 'tfsa')).toMatchObject({
      monthlyContribution: Math.round(monthly),
      years: goal.defaults.years,
    });
    const school = findCalculator('education-funding')!;
    const saving = school.compute(school.defaults).figures[0].value;
    expect(carry('education-funding', 'tfsa')).toMatchObject({
      monthlyContribution: Math.round(saving),
      contributionEscalation: school.defaults.contributionEscalation,
    });
  });

  it.each([0, 6])(
    'reaches the savings goal in a TFSA with a %i%% annual increase',
    (contributionEscalation) => {
      const values = {
        goalToday: 250_000,
        years: 10,
        alreadySaved: 0,
        contributionEscalation,
        annualReturn: 9,
        annualFees: 1,
        inflation: 5,
      };
      const link = carry('savings-goal', 'tfsa', values)!;
      expect(link.contributionEscalation).toBe(contributionEscalation);
      const tfsa = findCalculator('tfsa')!;
      const result = readScreen(tfsa, openingInputs(tfsa, link)).result!;
      const projected = figureValue(result, 'Value at the end')!;
      // The linked monthly debit order is rounded to the nearest rand.
      expect(Math.abs(projected - values.goalToday * 1.05 ** 10)).toBeLessThan(150);
    },
  );

  it('passes assets and debts between life cover and estate duty, either way', () => {
    const life = findCalculator('life-cover')!.defaults;
    expect(carry('life-cover', 'estate-duty')).toEqual({
      assets: life.assets,
      liabilities: life.debts,
    });
    expect(carry('estate-duty', 'life-cover')).toEqual({ assets: 12_000_000, debts: 1_500_000 });
    expect(carry('life-cover', 'estate-duty', { assets: 0 })).toBeNull();
  });
});
