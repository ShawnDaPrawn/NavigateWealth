/**
 * A client's saved scenarios for one calculator, side by side: the inputs
 * that differ between them and the figures each one comes to. Pure, so it can
 * be tested without the screen.
 */
import {
  restoreCalculatorValues,
  visibleFields,
  type CalculatorDefinition,
  type CalculatorNumberFormat,
  type CalculatorValues,
} from '../../../../../../shared/calculators/types';
import {
  formatCalculatorInput,
  formatCalculatorNumber,
} from '../../../../../../shared/calculators/format';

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
    const values = restoreCalculatorValues(calculator, scenario.inputs);
    const problem = calculator.problem(values);
    return {
      name: scenario.name,
      values,
      shown: new Set(visibleFields(calculator.fields, values).map((field) => field.key)),
      problem,
      result: problem ? null : calculator.compute(values),
    };
  });

  const inputs = calculator.fields
    .map((field) => ({
      // Two fields in different groups can share a label ("Owed" under each debt).
      label: field.group ? `${field.group}: ${field.label}` : field.label,
      values: runs.map((run) =>
        run.shown.has(field.key)
          ? formatCalculatorInput(field, run.values[field.key])
          : NOT_IN_SCENARIO,
      ),
    }))
    .filter((row) => new Set(row.values).size > 1);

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
