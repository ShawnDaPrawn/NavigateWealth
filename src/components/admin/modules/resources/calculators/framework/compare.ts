/**
 * A client's saved scenarios for one calculator, side by side: the inputs
 * that differ between them and the figures each one comes to. Pure, so it can
 * be tested without the screen.
 */
import {
  openingInputs,
  type CalculatorDefinition,
  type CalculatorNumberFormat,
  type CalculatorValues,
} from '../../../../../../shared/calculators/types';
import {
  formatCalculatorInput,
  formatCalculatorNumber,
} from '../../../../../../shared/calculators/format';
import { readScreen } from '../../../../../../shared/calculators/screen';
import { formatCurrency } from '../../../../../../utils/currencyFormatter';

export interface ComparedScenario {
  name: string;
  /** Why the saved inputs can no longer be calculated, or null. */
  problem: string | null;
  headline: string | null;
}

export interface ScenarioComparison {
  scenarios: ComparedScenario[];
  /** One row for each input that is not the same in every scenario. */
  inputs: Array<{ label: string; values: string[] }>;
  /**
   * One row for each figure any scenario gives, with the line each figure
   * carries under it ('' for none): "No assets entered" is what tells a 0% with
   * nothing to measure against from a scenario with no debt.
   */
  figures: Array<{ label: string; values: string[]; notes: string[] }>;
}

/** What a column shows where a scenario has no such input or figure. */
export const NOT_IN_SCENARIO = '–';

export function compareScenarios(
  calculator: CalculatorDefinition<CalculatorValues>,
  saved: ReadonlyArray<{ name: string; inputs: Record<string, unknown> }>,
): ScenarioComparison {
  const runs = saved.map((scenario) => {
    // A comparison must ask for the same missing figures as reopening this plan.
    const inputs = openingInputs(calculator, scenario.inputs);
    const { facts, assumptions, waiting, problem, result } = readScreen(calculator, inputs);
    const missing = waiting.map((field) => field.label).join(', ');
    return {
      name: scenario.name,
      values: inputs.values,
      shown: new Set(
        [...facts, ...assumptions]
          .filter((field) => !waiting.includes(field))
          .map((field) => field.key),
      ),
      problem:
        problem ??
        (result ? null : missing ? `Please enter ${missing}.` : 'Enter the missing figures.'),
      result,
    };
  });

  const inputs = calculator.fields.flatMap((field) => {
    const raw = runs.map((run) => (run.shown.has(field.key) ? run.values[field.key] : undefined));
    if (new Set(raw).size < 2) return [];
    // Compare before formatting. Only expand precision when rounding would
    // make two different amounts or rates look the same.
    const formatted = raw.map((value) =>
      value === undefined ? NOT_IN_SCENARIO : formatCalculatorInput(field, value),
    );
    const rounded = new Set(formatted).size < new Set(raw).size;
    const values = raw.map((value, i) => {
      if (rounded && typeof value === 'number') {
        if (field.kind === 'currency') return formatCurrency(value);
        if (field.kind === 'percent') return `${value}%`;
      }
      return formatted[i];
    });
    // Two fields in different groups can share a label ("Owed" under each debt).
    const label = field.group ? `${field.group}: ${field.label}` : field.label;
    return [{ label, values }];
  });

  const formats = new Map<string, CalculatorNumberFormat>();
  for (const run of runs) {
    for (const figure of run.result?.figures ?? []) {
      if (!formats.has(figure.label)) formats.set(figure.label, figure.format);
    }
  }
  const figures = [...formats.keys()].map((label) => {
    const found = runs.map((run) =>
      run.result?.figures.find((candidate) => candidate.label === label),
    );
    return {
      label,
      values: found.map((figure) =>
        figure ? formatCalculatorNumber(figure.value, figure.format) : NOT_IN_SCENARIO,
      ),
      notes: found.map((figure) => figure?.meta ?? ''),
    };
  });

  return {
    scenarios: runs.map((run) => ({
      name: run.name,
      problem: run.problem,
      headline: run.result?.headline ?? null,
    })),
    inputs,
    figures,
  };
}
