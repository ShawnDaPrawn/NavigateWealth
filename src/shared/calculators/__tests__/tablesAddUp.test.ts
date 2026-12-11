/**
 * Every calculator's tables add up as shown.
 *
 * The maths keeps cents and the screen and the PDF show whole rands. Where a
 * row is the sum of the rows above it (a total, a net figure, a shortfall), or
 * one column is the sum or difference of two others, the whole rands shown
 * must add up too: an adviser checking a table by hand should never find it
 * a rand out.
 *
 * The test finds those sums itself, from the unrounded values, over the
 * starting figures and a fixed run of varied inputs, so a new calculator is
 * covered without being listed here.
 */
import { describe, expect, it } from 'vitest';
import { CALCULATORS } from '../catalogue';
import type { CalculatorDefinition, CalculatorResult, CalculatorValues } from '../types';

const TRIALS = 120;

/** A small fixed-seed generator, so a failure is the same on every run. */
const sequence = (seed: number) => {
  let state = seed;
  return () => (state = (state * 16_807) % 2_147_483_647) / 2_147_483_647;
};

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a));
const isNumber = (value: unknown): value is number => typeof value === 'number';
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function variedInputs(
  calculator: CalculatorDefinition<CalculatorValues>,
  next: () => number,
): CalculatorValues {
  const values: CalculatorValues = { ...calculator.defaults };
  for (const field of calculator.fields) {
    const start = values[field.key];
    if (!isNumber(start) || start <= 0) continue;
    if (field.kind === 'percent')
      values[field.key] = Math.round(start * (0.6 + 0.8 * next()) * 10) / 10;
    else if (field.kind === 'number')
      values[field.key] = Math.max(1, Math.round(start * (0.5 + next())));
    else if (field.kind === 'currency')
      values[field.key] = Math.round(start * (0.5 + next())) + Math.round(next() * 999);
  }
  return values;
}

/**
 * Tables whose rows are alternatives, not parts of a whole, so a row that
 * happens to equal the sum of others is not a total. The late-joiner bands
 * are 5%, 25%, 50% and 75% of one contribution, and 25% + 50% is 75%.
 */
const NOT_TOTALS = new Set(['The penalty bands']);

/** Each sum in the result's currency columns whose whole rands do not add up. */
function sumsThatDoNotAddUp(result: CalculatorResult): string[] {
  const out: string[] = [];
  for (const table of result.tables) {
    const currency = table.columns.map((column) => column.format === 'currency');
    // Rows that are years or months run in time and are not parts of a total.
    const rowsAreItems = !table.columns[0].format && !NOT_TOTALS.has(table.title);

    // A row that is the sum of the run of rows just above it.
    currency.forEach((isCurrency, c) => {
      if (!isCurrency || !rowsAreItems) return;
      const cells = table.rows.map((row) => row[c]);
      for (let k = 2; k < cells.length; k++) {
        const total = cells[k];
        if (!isNumber(total) || Math.abs(total) <= 1) continue;
        for (let j = k - 2; j >= 0; j--) {
          const run = cells.slice(j, k);
          if (!run.every(isNumber)) break;
          if (!same(sum(run), total)) continue;
          const shown = sum(run.map(Math.round));
          if (shown !== Math.round(total))
            out.push(
              `${table.title}: "${table.rows[k][0]}" shows ${Math.round(total)}, its rows ${shown}`,
            );
          break;
        }
      }
    });

    // A column that is the sum or difference of two others in every row.
    const cols = currency.flatMap((isCurrency, i) =>
      isCurrency && table.rows.every((row) => isNumber(row[i])) ? [i] : [],
    );
    const cell = (row: (typeof table.rows)[number], i: number) => row[i] as number;
    for (const a of cols)
      for (const b of cols)
        for (const c of cols) {
          if (a >= b || c === a || c === b) continue;
          for (const sign of [1, -1]) {
            const holds = (row: (typeof table.rows)[number]) =>
              same(cell(row, a) + sign * cell(row, b), cell(row, c));
            if (table.rows.length < 2 || !table.rows.every(holds)) continue;
            for (const row of table.rows) {
              if (
                Math.round(cell(row, a)) + sign * Math.round(cell(row, b)) !==
                Math.round(cell(row, c))
              )
                out.push(
                  `${table.title}, row "${row[0]}": column ${c} is not column ${a} ${sign > 0 ? '+' : '−'} column ${b}`,
                );
            }
          }
        }
  }
  return out;
}

describe('every table adds up in whole rands', () => {
  it.each(CALCULATORS.map((calculator) => [calculator.id, calculator] as const))(
    '%s',
    (_, calculator) => {
      const next = sequence(7);
      const problems = new Set<string>();
      for (let trial = 0; trial < TRIALS; trial++) {
        const values = trial === 0 ? calculator.defaults : variedInputs(calculator, next);
        if (calculator.problem(values)) continue;
        for (const problem of sumsThatDoNotAddUp(calculator.compute(values))) problems.add(problem);
      }
      expect([...problems]).toEqual([]);
    },
  );
});
