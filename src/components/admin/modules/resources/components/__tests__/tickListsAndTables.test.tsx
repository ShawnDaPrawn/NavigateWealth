/**
 * Tick lists and tables of the author's own on the printed form: a list's
 * heading, room for its items, long lists two to a row, and columns sized to
 * the words they hold.
 */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { renderBlock } from '../renderBlock';
import { resolveNestedKey } from '../DynamicFormRenderer';
import { staticColumnShares, tickItemShare } from '../renderBlockBasics';
import type { FormBlock } from '../../builder/types';

const draw = (block: unknown, data: Record<string, unknown> = {}) =>
  render(<div>{renderBlock(block as FormBlock, data, resolveNestedKey)}</div>);

const headOf = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('thead th')).map((cell) => cell.textContent);
const rowsOf = (container: HTMLElement) => Array.from(container.querySelectorAll('tbody tr'));
const widthsOf = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('col')).map((col) => (col as HTMLElement).style.width);

const providers = Array.from({ length: 11 }, (_, i) => `Provider ${i + 1}`);

describe('a tick list', () => {
  it('prints its heading over the items, even when the choice is short', () => {
    const { container } = draw({
      id: 'c',
      type: 'checkbox_table',
      data: { itemHeader: 'Personal Risk', columns: ['Yes'], rows: ['Life cover', 'Disability'] },
    });
    expect(headOf(container)).toEqual(['Personal Risk', 'Yes']);
    expect(rowsOf(container)).toHaveLength(2);
  });

  it('gives the items the room the tick columns do not need', () => {
    expect(tickItemShare(1)).toBe(86);
    expect(tickItemShare(2)).toBe(72);
    expect(tickItemShare(6)).toBe(34);
    const { container } = draw({
      id: 'c',
      type: 'checkbox_table',
      data: { itemHeader: 'Services', columns: ['Mark with (X)'], rows: ['Gap cover'] },
    });
    expect((container.querySelector('thead th') as HTMLElement).style.width).toBe('86%');
  });

  it('prints a long one-column list two to a row, reading down the left side first', () => {
    const { container } = draw(
      {
        id: 'c',
        type: 'checkbox_table',
        data: { itemHeader: 'Providers', columns: ['Mark with (X)'], rows: providers },
      },
      { chk_c_6_0: true },
    );
    expect(headOf(container)).toEqual(['Providers', 'Mark with (X)', 'Providers', 'Mark with (X)']);
    const rows = rowsOf(container);
    expect(rows).toHaveLength(6);
    const items = (row: Element) =>
      Array.from(row.querySelectorAll('th')).map((c) => c.textContent);
    expect(items(rows[0])).toEqual(['Provider 1', 'Provider 7']);
    expect(items(rows[5])).toEqual(['Provider 6']);
    // Provider 7 sits beside Provider 1, and its box is the one ticked.
    const boxes = rows[0].querySelectorAll('.nwf-box');
    expect(boxes[0].querySelector('svg')).toBeNull();
    expect(boxes[1].querySelector('svg')).not.toBeNull();
  });

  it('keeps a long list with several options in one column of rows', () => {
    const { container } = draw({
      id: 'c',
      type: 'checkbox_table',
      data: { columns: ['Increase cover', 'Reduce cover'], rows: providers },
    });
    expect(rowsOf(container)).toHaveLength(11);
  });
});

describe('a table of fixed text', () => {
  const suppliers = {
    id: 't',
    type: 'table',
    data: {
      hasColumnHeaders: true,
      hasRowHeaders: false,
      columnHeaders: ['Product supplier', 'FSP number', 'Contact number'],
      rowHeaders: [],
      rows: [
        {
          id: 'r1',
          cells: [
            { type: 'static', value: 'Discovery Life Investment Services (Pty) Ltd' },
            { type: 'static', value: '30277' },
            { type: 'static', value: '0860 675777' },
          ],
        },
      ],
    },
  };

  it('sizes each column to the words it holds', () => {
    const { container } = draw(suppliers);
    const widths = widthsOf(container).map((w) => parseFloat(w));
    expect(widths).toHaveLength(3);
    expect(widths[0]).toBeGreaterThan(widths[2]);
    expect(widths[2]).toBeGreaterThan(widths[1]);
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 0);
  });

  it('leaves a table with answers to fill in at even columns', () => {
    const { container } = draw({
      ...suppliers,
      data: {
        ...suppliers.data,
        rows: [
          {
            id: 'r1',
            cells: [
              { type: 'static', value: 'Name' },
              { type: 'field', value: 'x' },
            ],
          },
        ],
      },
    });
    expect(container.querySelector('col')).toBeNull();
  });

  it('weighs long headings less than the cells under them', () => {
    const shares = staticColumnShares([
      ['A very long heading over a column of short answers', 'Yes'],
      ['Categories', 'Long-Term Insurance subcategory B2-A'],
    ]);
    expect(shares[1]).toBeGreaterThan(shares[0]);
  });
});
