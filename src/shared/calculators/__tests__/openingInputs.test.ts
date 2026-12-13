/**
 * What a calculator opens with. The worked example in `defaults` is never
 * shown as though it were somebody's: the figures about the person open
 * empty, and only the assumptions, choices and switches start set.
 */
import { describe, expect, it } from 'vitest';
import { CALCULATORS } from '../catalogue';
import { bondRepaymentCalculator } from '../debt/bondRepayment';
import { vehicleFinanceCalculator } from '../debt/vehicleFinance';
import { retirementPlannerCalculator } from '../retirement/retirementPlanner';
import {
  openingInputs,
  startsEmpty,
  visibleFields,
  waitsWhenEmpty,
  type CalculatorDefinition,
  type CalculatorValue,
  type CalculatorValues,
} from '../types';

describe('openingInputs', () => {
  it('opens with the figures about the person empty and the assumptions set', () => {
    const { values, unanswered } = openingInputs(retirementPlannerCalculator);
    expect(values.currentAge).toBe(0);
    expect(values.grossMonthlyIncome).toBe(0);
    expect(values.currentRetirementSavings).toBe(0);
    expect(values.monthlyContribution).toBe(0);
    // The house assumptions are not the client's figures, and stay.
    expect(values.inflation).toBe(retirementPlannerCalculator.defaults.inflation);
    expect(values.preRetirementReturn).toBe(
      retirementPlannerCalculator.defaults.preRetirementReturn,
    );
    // An age is waited for; an amount left empty is R0.
    expect(unanswered).toEqual(['currentAge', 'retirementAge']);
  });

  it('keeps what was given and leaves the rest empty', () => {
    const { values, unanswered } = openingInputs(bondRepaymentCalculator, {
      loanAmount: 900_000,
      termYears: 0,
      interestRate: 'eleven',
      notAField: 5,
    });
    expect(values).toEqual({ loanAmount: 900_000, interestRate: 0, termYears: 0, extraMonthly: 0 });
    // A term given as 0 was given; a rate of the wrong kind was not.
    expect(unanswered).toEqual(['interestRate']);
  });

  it('opens a whole saved set with nothing left to enter', () => {
    const { values, unanswered } = openingInputs(
      bondRepaymentCalculator,
      bondRepaymentCalculator.defaults,
    );
    expect(values).toEqual(bondRepaymentCalculator.defaults);
    expect(unanswered).toEqual([]);
  });

  it('keeps the regulated vehicle finance fees, which are not the client’s to supply', () => {
    const { values } = openingInputs(vehicleFinanceCalculator);
    expect(values.initiationFee).toBe(vehicleFinanceCalculator.defaults.initiationFee);
    expect(values.monthlyFee).toBe(vehicleFinanceCalculator.defaults.monthlyFee);
    expect(values.price).toBe(0);
  });
});

/** Every combination of the choices and switches a calculator has. */
function choiceCombinations(
  calculator: CalculatorDefinition<CalculatorValues>,
): Array<Record<string, CalculatorValue>> {
  let combinations: Array<Record<string, CalculatorValue>> = [{}];
  for (const field of calculator.fields) {
    const positions: CalculatorValue[] =
      field.kind === 'toggle'
        ? [false, true]
        : field.kind === 'select'
          ? (field.options ?? []).map((option) => option.value)
          : [];
    if (positions.length === 0) continue;
    combinations = combinations.flatMap((combination) =>
      positions.map((position) => ({ ...combination, [field.key]: position })),
    );
  }
  return combinations;
}

describe('every calculator, from an empty screen', () => {
  it.each(CALCULATORS.map((calculator) => [calculator.id, calculator] as const))(
    '%s opens with no figure about the person',
    (_id, calculator) => {
      const { values, unanswered } = openingInputs(calculator);
      for (const field of calculator.fields) {
        if (startsEmpty(field)) {
          expect(values[field.key], field.key).toBe(0);
          expect(unanswered.includes(field.key), field.key).toBe(waitsWhenEmpty(field));
        } else {
          expect(values[field.key], field.key).toBe(calculator.defaults[field.key]);
        }
      }
      // Something about the person is asked for: no calculator opens on an answer.
      expect(calculator.fields.some(startsEmpty)).toBe(true);
    },
  );

  // An input that is not on screen stays empty, so the answer must not depend
  // on it. If it did, a calculator opened empty could never be completed, or
  // would quietly work from a figure nobody can see.
  it.each(CALCULATORS.map((calculator) => [calculator.id, calculator] as const))(
    '%s gives the same answer once the inputs on screen are entered',
    (_id, calculator) => {
      for (const choices of choiceCombinations(calculator)) {
        const example = { ...calculator.defaults, ...choices };
        const entered = { ...openingInputs(calculator).values, ...choices };
        for (const field of visibleFields(calculator.fields, example)) {
          entered[field.key] = example[field.key];
        }
        const context = JSON.stringify(choices);
        expect(
          visibleFields(calculator.fields, entered).map((field) => field.key),
          context,
        ).toEqual(visibleFields(calculator.fields, example).map((field) => field.key));
        expect(calculator.problem(entered), context).toBe(calculator.problem(example));
        if (calculator.problem(example) === null) {
          expect(calculator.compute(entered), context).toEqual(calculator.compute(example));
        }
      }
    },
  );
});
