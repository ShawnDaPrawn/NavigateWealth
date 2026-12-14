/**
 * "Take this further": which links an answer offers, and the figures handed
 * to the next calculator once, in memory.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { findPublicCalculator } from '../../shared/calculators/publicCatalogue';
import { arrivalFor, handOver, publicHandOffs, settleArrival } from '../sections/calculatorHandOff';

function worked(id: string) {
  const calculator = findPublicCalculator(id)!;
  const { definition } = calculator;
  return {
    calculator,
    values: definition.defaults,
    result: definition.compute(definition.defaults),
  };
}

afterEach(() => {
  for (const id of ['bond-repayment', 'retirement']) settleArrival(id);
});

describe('publicHandOffs', () => {
  it('offers only the links that open another public calculator', () => {
    // Income tax also leads to admin calculators (RA tax benefit, CGT, wrappers).
    const { calculator, values, result } = worked('income-tax');
    expect(publicHandOffs(calculator, values, result).map((h) => h.to.id)).toEqual(['retirement']);
  });

  it('offers nothing before there is an answer, or when there is nothing to carry', () => {
    const { calculator, values, result } = worked('bond-affordability');
    expect(publicHandOffs(calculator, values, null)).toEqual([]);
    expect(publicHandOffs(calculator, values, result).map((h) => h.to.id)).toEqual([
      'bond-repayment',
    ]);
    const lifeCover = worked('life-cover');
    expect(
      publicHandOffs(lifeCover.calculator, { ...lifeCover.values, assets: 0 }, lifeCover.result),
    ).toEqual([]);
  });
});

describe('handing figures over', () => {
  it('gives them to the calculator they were meant for, until it settles them', () => {
    const { calculator, values, result } = worked('bond-affordability');
    const [handOff] = publicHandOffs(calculator, values, result);
    handOver('bond-affordability', handOff);
    expect(arrivalFor('retirement')).toBeNull();
    const arrival = arrivalFor('bond-repayment');
    expect(arrival?.from.id).toBe('bond-affordability');
    expect(arrival?.values).toEqual(handOff.values);
    settleArrival('bond-repayment');
    expect(arrivalFor('bond-repayment')).toBeNull();
  });
});
