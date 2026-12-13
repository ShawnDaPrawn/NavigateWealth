/**
 * The calculator contract.
 *
 * Every calculator in the app is one `CalculatorDefinition`: what it is for,
 * the inputs it asks for and a pure `compute` that turns those inputs into a
 * result. The admin workspace, the printed report and (later) the client
 * portal all render from this one shape, so a calculator is written once and
 * looks and behaves the same wherever it is opened.
 *
 * Definitions are pure: no I/O, no clock, no UI imports. Amounts in a result
 * are raw numbers with a format, never pre-formatted strings, so the screen
 * and the report format them the same way.
 */

/** The planning areas calculators are grouped under, in display order. */
export const CALCULATOR_AREAS = [
  { id: 'retirement', label: 'Retirement' },
  { id: 'risk', label: 'Risk and insurance' },
  { id: 'investment', label: 'Investment' },
  { id: 'tax', label: 'Tax' },
  { id: 'estate', label: 'Estate' },
  { id: 'debt', label: 'Debt and cash flow' },
  { id: 'utilities', label: 'Everyday tools' },
] as const;

export type CalculatorArea = (typeof CALCULATOR_AREAS)[number]['id'];

export type CalculatorValue = number | string | boolean;
export type CalculatorValues = Record<string, CalculatorValue>;

export type CalculatorFieldKind =
  /** Rand amount. */
  | 'currency'
  /** A percentage typed as 7.5 for 7.5%. */
  | 'percent'
  /** A plain number: an age, a count of years or months. */
  | 'number'
  | 'select'
  | 'toggle';

export interface CalculatorField<V extends CalculatorValues = CalculatorValues> {
  key: keyof V & string;
  label: string;
  kind: CalculatorFieldKind;
  /** One line under the control, only where the label alone could mislead. */
  help?: string;
  /** Word shown after a number: "years", "months". */
  unit?: string;
  options?: ReadonlyArray<{ value: string; label: string }>;
  /** An assumption (a rate the adviser may leave alone) rather than a fact about the client. */
  assumption?: boolean;
  /**
   * The heading this field sits under. Fields that share a group and follow
   * one another are drawn together, on the screen and in the report.
   */
  group?: string;
  /**
   * False while the other inputs make this field irrelevant: it is then left
   * off the screen and the report. It keeps its value, so `compute` must not
   * use a field its own `visible` would hide.
   */
  visible?: (values: V) => boolean;
  /** Decimal places a `number` field takes. Whole numbers when omitted. */
  decimals?: number;
}

/**
 * True for an input that opens empty: a figure about the person (an amount,
 * an age, a term, a rate that is theirs). An assumption keeps the house
 * figure, and a choice or a switch always has a position.
 */
export function startsEmpty(field: Pick<CalculatorField, 'kind' | 'assumption'>): boolean {
  return !field.assumption && field.kind !== 'select' && field.kind !== 'toggle';
}

/**
 * True for an input the answer waits for while it is empty. An amount left
 * empty is nothing, R0. An age, a count, a term or a rate left empty is not
 * zero, so nothing is worked out until it is given.
 */
export function waitsWhenEmpty(field: Pick<CalculatorField, 'kind' | 'assumption'>): boolean {
  return startsEmpty(field) && field.kind !== 'currency';
}

/** The fields the current inputs call for, in order. */
export function visibleFields<V extends CalculatorValues>(
  fields: ReadonlyArray<CalculatorField<V>>,
  values: V,
): Array<CalculatorField<V>> {
  return fields.filter((field) => field.visible?.(values) ?? true);
}

/** Consecutive fields that share a group, kept in the order they were written. */
export function groupFields<F extends { group?: string }>(
  fields: ReadonlyArray<F>,
): Array<{ group: string | undefined; fields: F[] }> {
  const runs: Array<{ group: string | undefined; fields: F[] }> = [];
  for (const field of fields) {
    const last = runs[runs.length - 1];
    if (last && last.group === field.group) last.fields.push(field);
    else runs.push({ group: field.group, fields: [field] });
  }
  return runs;
}

export type CalculatorNumberFormat = 'currency' | 'percent' | 'number' | 'years' | 'months';

export type CalculatorTone = 'neutral' | 'ok' | 'warn' | 'bad';

/** A headline figure. */
export interface CalculatorFigure {
  label: string;
  value: number;
  format: CalculatorNumberFormat;
  /** One short line under the figure. */
  meta?: string;
  tone?: CalculatorTone;
}

export interface CalculatorTableColumn {
  label: string;
  /** Omitted for a text column. */
  format?: CalculatorNumberFormat;
}

export interface CalculatorTable {
  title: string;
  columns: CalculatorTableColumn[];
  rows: Array<Array<number | string>>;
}

export interface CalculatorResult {
  /** The answer in one plain sentence. */
  headline: string;
  figures: CalculatorFigure[];
  tables: CalculatorTable[];
  /** The assumptions and limits a reader needs to interpret the figures. */
  notes: string[];
}

export interface CalculatorDefinition<V extends CalculatorValues = CalculatorValues> {
  id: string;
  title: string;
  area: CalculatorArea;
  /** What it does, in one sentence. Shown on the card before it is opened. */
  summary: string;
  /** The client question it answers. */
  answers: string;
  /** What the adviser needs to hand: shown before opening. */
  needs: string[];
  /** What comes out: shown before opening. */
  gives: string[];
  fields: ReadonlyArray<CalculatorField<V>>;
  /**
   * A worked example: one value for every field. A calculator opens with the
   * assumptions, choices and switches from it and with every figure about the
   * person empty (`openingInputs`), so the amounts, ages and terms here are
   * never shown as though they were somebody's. Tests use the whole example.
   */
  defaults: V;
  /** The reason the inputs cannot be calculated, or null when they can. */
  problem: (values: V) => string | null;
  compute: (values: V) => CalculatorResult;
  /**
   * Maps inputs saved under an older shape of this calculator onto today's
   * fields. Only needed when a calculator's fields have been renamed.
   */
  restore?: (stored: Record<string, unknown>) => Partial<V>;
  /**
   * Fills inputs from what the system already holds about a client. `source`
   * names where the figures come from; `map` turns them into this
   * calculator's fields and leaves out anything the profile does not have.
   */
  prefill?: {
    source: CalculatorPrefillSource;
    map: (data: Record<string, unknown>) => Partial<V>;
  };
  /**
   * The calculators this one's answer leads to. Each opens the next
   * calculator with some of its inputs already set from these inputs and this
   * result, for the same person.
   */
  handOffs?: ReadonlyArray<CalculatorHandOff<V>>;
}

export interface CalculatorHandOff<V extends CalculatorValues = CalculatorValues> {
  /** Id of the calculator that opens. */
  to: string;
  /** What the button says: the next thing to work out. */
  label: string;
  /**
   * The inputs the next calculator opens with, under its own field keys.
   * Null when this result has nothing to carry.
   */
  carry: (values: V, result: CalculatorResult) => CalculatorValues | null;
}

/** A figure from a result by the start of its label, or undefined. */
export function figureValue(result: CalculatorResult, labelStart: string): number | undefined {
  return result.figures.find((figure) => figure.label.startsWith(labelStart))?.value;
}

/** Where a client's figures are read from: the FNA auto-populate of that name. */
export type CalculatorPrefillSource = 'retirement' | 'tax';

/**
 * Saved inputs laid over a calculator's defaults. A stored value is used only
 * when the calculator still has that field, the value is of the same kind and,
 * for a choice, it is still one of the options: a scenario saved by an older
 * version can never put text where a number belongs, or select a choice that
 * no longer exists.
 */
export function restoreCalculatorValues<V extends CalculatorValues>(
  calculator: Pick<CalculatorDefinition<V>, 'defaults' | 'restore'> &
    Partial<Pick<CalculatorDefinition<V>, 'fields'>>,
  stored: Record<string, unknown>,
): V {
  const source = { ...stored, ...(calculator.restore?.(stored) ?? {}) } as Record<string, unknown>;
  const values = { ...calculator.defaults } as Record<string, CalculatorValue>;
  for (const key of Object.keys(calculator.defaults)) {
    const saved = source[key];
    if (typeof saved !== typeof calculator.defaults[key]) continue;
    if (typeof saved === 'number' && !Number.isFinite(saved)) continue;
    const options = calculator.fields?.find((field) => field.key === key)?.options;
    if (options && !options.some((option) => option.value === saved)) continue;
    values[key] = saved as CalculatorValue;
  }
  return values as V;
}

/** What is on a calculator's screen: a value for every field, and which of them are still empty. */
export interface CalculatorInputs<V extends CalculatorValues = CalculatorValues> {
  /** Complete, so `problem` and `compute` never meet a missing value: an empty input holds 0. */
  values: V;
  /** Keys of the inputs nothing can be worked out without (`waitsWhenEmpty`) that nobody has given. */
  unanswered: string[];
}

/**
 * What a calculator opens with: its assumptions, choices and switches as
 * written, and every figure about the person empty unless `given` has it.
 * `given` is read the way a saved scenario is, so a value of the wrong kind
 * or for a field that no longer exists is left out.
 */
export function openingInputs<V extends CalculatorValues>(
  calculator: Pick<CalculatorDefinition<V>, 'defaults' | 'restore' | 'fields'>,
  given: Record<string, unknown> = {},
): CalculatorInputs<V> {
  const restored = restoreCalculatorValues(calculator, given) as Record<string, CalculatorValue>;
  const source = { ...given, ...(calculator.restore?.(given) ?? {}) } as Record<string, unknown>;
  const values = { ...restored };
  const unanswered: string[] = [];
  for (const field of calculator.fields) {
    // Restoring keeps a given value only when it is usable, and then it is the given one.
    const wasGiven = source[field.key] !== undefined && restored[field.key] === source[field.key];
    if (!startsEmpty(field) || wasGiven) continue;
    values[field.key] = 0;
    if (waitsWhenEmpty(field)) unanswered.push(field.key);
  }
  return { values: values as V, unanswered };
}

/** A calculator that is planned but not built. Shown to super admins only. */
export interface PlannedCalculator {
  id: string;
  title: string;
  area: CalculatorArea;
  summary: string;
}
