/**
 * What a calculator's screen shows for the inputs on it, wherever it is drawn:
 * the admin workspace and the public website read their state from here, so
 * the two can never disagree about when an answer is ready.
 *
 * Pure: no React, no I/O.
 */
import {
  startsEmpty,
  visibleFields,
  waitsWhenEmpty,
  type CalculatorDefinition,
  type CalculatorField,
  type CalculatorHandOff,
  type CalculatorInputs,
  type CalculatorResult,
  type CalculatorValue,
  type CalculatorValues,
} from './types.ts';

export interface CalculatorScreen {
  /** The facts about the person the inputs call for, in order. */
  facts: CalculatorField[];
  /** The assumptions the inputs call for, in order. */
  assumptions: CalculatorField[];
  /** Inputs on screen the answer cannot do without, which nobody has given. */
  waiting: CalculatorField[];
  /** True while no figure about the person is on the screen at all. */
  noFigures: boolean;
  /** The calculator's own reason the inputs cannot be worked out, once they are all given. */
  problem: string | null;
  /** The answer, once every input is given and the calculator accepts them. */
  result: CalculatorResult | null;
}

export function readScreen(
  calculator: CalculatorDefinition<CalculatorValues>,
  { values, unanswered }: CalculatorInputs,
): CalculatorScreen {
  const shown = visibleFields(calculator.fields, values);
  const personal = shown.filter(startsEmpty);
  const waiting = shown.filter((field) => unanswered.includes(field.key));
  const noFigures =
    personal.length > 0 &&
    personal.every((field) =>
      waitsWhenEmpty(field) ? unanswered.includes(field.key) : values[field.key] === 0,
    );
  const ready = !noFigures && waiting.length === 0;
  const problem = ready ? calculator.problem(values) : null;
  return {
    facts: shown.filter((field) => !field.assumption),
    assumptions: shown.filter((field) => field.assumption),
    waiting,
    noFigures,
    problem,
    result: ready && !problem ? calculator.compute(values) : null,
  };
}

/** The inputs after one has been typed, chosen or (with `undefined`) emptied. */
export function enterInput(
  calculator: CalculatorDefinition<CalculatorValues>,
  current: CalculatorInputs,
  key: string,
  value: CalculatorValue | undefined,
): CalculatorInputs {
  const field = calculator.fields.find((candidate) => candidate.key === key);
  const waits = value === undefined && field !== undefined && waitsWhenEmpty(field);
  return {
    values: { ...current.values, [key]: value ?? 0 },
    unanswered: waits
      ? [...new Set([...current.unanswered, key])]
      : current.unanswered.filter((other) => other !== key),
  };
}

/** The inputs with figures from elsewhere (a profile) laid over them. */
export function fillInputs(
  current: CalculatorInputs,
  given: Partial<CalculatorValues>,
): CalculatorInputs {
  const keys = Object.keys(given);
  return {
    values: { ...current.values, ...given } as CalculatorValues,
    unanswered: current.unanswered.filter((key) => !keys.includes(key)),
  };
}

export interface OfferedHandOff {
  to: string;
  label: string;
  values: CalculatorValues;
}

/**
 * The calculators an answer leads to, each with what it would open with.
 * `allowed`, where given, limits them to calculators that can be opened here.
 */
export function offeredHandOffs(
  calculator: CalculatorDefinition<CalculatorValues>,
  values: CalculatorValues,
  result: CalculatorResult | null,
  allowed?: (id: string) => boolean,
): OfferedHandOff[] {
  if (!result) return [];
  const handOffs = (calculator.handOffs ?? []) as ReadonlyArray<CalculatorHandOff>;
  return handOffs.flatMap((handOff) => {
    if (allowed && !allowed(handOff.to)) return [];
    const carry = handOff.carry(values, result);
    return carry ? [{ to: handOff.to, label: handOff.label, values: carry }] : [];
  });
}
