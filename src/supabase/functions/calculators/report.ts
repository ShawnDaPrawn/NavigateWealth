/**
 * A visitor's calculator report, worked out again on the server.
 *
 * The browser sends only the inputs. The answer, every label and every word
 * of the email come from the calculator's own definition, so what is emailed
 * from the firm's address is what the website showed, and nothing a caller
 * types other than their name reaches it.
 *
 * Pure: no I/O.
 */
import {
  formatCalculatorInput,
  formatCalculatorNumber,
} from '../../../shared/calculators/format.ts';
import { PUBLIC_CALCULATOR_DEFINITIONS } from '../../../shared/calculators/publicDefinitions.ts';
import { readScreen } from '../../../shared/calculators/screen.ts';
import type {
  CalculatorDefinition,
  CalculatorField,
  CalculatorInputs,
  CalculatorValues,
} from '../../../shared/calculators/types.ts';

/** The largest amount a field accepts: well past any household's figures. */
const MAX_AMOUNT = 1e12;

export interface ReportLine {
  label: string;
  value: string;
  meta?: string;
}

export interface CalculatorReport {
  calculatorId: string;
  title: string;
  headline: string;
  figures: ReportLine[];
  /** The facts the visitor gave, then the assumptions, as the screen lists them. */
  inputs: ReportLine[];
  notes: string[];
}

function acceptsValue(field: CalculatorField, value: unknown): boolean {
  switch (field.kind) {
    case 'toggle':
      return typeof value === 'boolean';
    case 'select':
      return field.options?.some((option) => option.value === value) ?? false;
    default:
      return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_AMOUNT;
  }
}

/**
 * The inputs as the calculator's screen held them, or the reason they are
 * not a calculator's inputs. A key the calculator does not have is refused,
 * not dropped, so a caller cannot smuggle text in under one.
 */
export function readInputs(
  calculator: CalculatorDefinition<CalculatorValues>,
  values: Record<string, unknown>,
  unanswered: readonly string[],
): CalculatorInputs | string {
  const fields = new Map(calculator.fields.map((field) => [field.key, field]));
  for (const [key, value] of Object.entries(values)) {
    const field = fields.get(key);
    if (!field) return `This calculator has no input called "${key}".`;
    if (!acceptsValue(field, value)) return `"${field.label}" is not a value it accepts.`;
  }
  for (const key of unanswered) {
    if (!fields.has(key)) return `This calculator has no input called "${key}".`;
  }
  return {
    values: { ...calculator.defaults, ...(values as CalculatorValues) },
    unanswered: [...new Set(unanswered)],
  };
}

export type ReportOutcome =
  { ok: true; report: CalculatorReport } | { ok: false; status: 400 | 404 | 422; message: string };

/** The report for these inputs, if the calculator is public and they give an answer. */
export function workOutReport(
  calculatorId: string,
  values: Record<string, unknown>,
  unanswered: readonly string[],
): ReportOutcome {
  const calculator = PUBLIC_CALCULATOR_DEFINITIONS.get(calculatorId);
  if (!calculator) return { ok: false, status: 404, message: 'There is no such calculator.' };

  const inputs = readInputs(calculator, values, unanswered);
  if (typeof inputs === 'string') return { ok: false, status: 400, message: inputs };

  const screen = readScreen(calculator, inputs);
  if (!screen.result) {
    return {
      ok: false,
      status: 422,
      message: screen.problem ?? 'Fill in the figures the calculator asks for first.',
    };
  }

  const line = (field: CalculatorField): ReportLine => ({
    label: field.label,
    value: formatCalculatorInput(field, inputs.values[field.key]),
  });
  return {
    ok: true,
    report: {
      calculatorId,
      title: calculator.title,
      headline: screen.result.headline,
      figures: screen.result.figures.map((figure) => ({
        label: figure.label,
        value: formatCalculatorNumber(figure.value, figure.format),
        ...(figure.meta ? { meta: figure.meta } : {}),
      })),
      inputs: [...screen.facts, ...screen.assumptions].map(line),
      notes: screen.result.notes,
    },
  };
}

/**
 * What Submissions keeps: readable in the admin's generic view, which turns
 * each object into a group of labelled rows.
 */
export function submissionPayload(report: CalculatorReport): Record<string, unknown> {
  const rows = (lines: ReportLine[]) =>
    Object.fromEntries(lines.map((entry) => [entry.label, entry.value]));
  return {
    calculator: report.title,
    calculatorId: report.calculatorId,
    answer: report.headline,
    results: rows(report.figures),
    theirFigures: rows(report.inputs),
  };
}
