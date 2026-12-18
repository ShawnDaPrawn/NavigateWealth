/**
 * The part of a block on one page: when a block runs over a page, each page
 * draws only its rows, under the block's heading row again.
 */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { renderBlock } from '../renderBlock';
import { resolveNestedKey } from '../DynamicFormRenderer';
import type { FormBlock } from '../../builder/types';
import type { RowWindow } from '../../templates/formSplit';

const draw = (block: unknown, rows?: RowWindow, data: Record<string, unknown> = {}) =>
  render(<div>{renderBlock(block as FormBlock, data, resolveNestedKey, { rows })}</div>);

const headOf = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('thead th')).map((cell) => cell.textContent);
const firstCells = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('tbody tr')).map(
    (row) => row.querySelector('th, td')?.textContent,
  );

const items = Array.from({ length: 6 }, (_, i) => `Item ${i + 1}`);

describe('part of a block', () => {
  it('draws only its rows of a table, under the heading row again', () => {
    const { container } = draw(
      {
        id: 't',
        type: 'table',
        data: {
          hasColumnHeaders: true,
          hasRowHeaders: true,
          columnHeaders: ['Detail'],
          rowHeaders: ['A', 'B', 'C', 'D'],
          rows: ['a', 'b', 'c', 'd'].map((v) => ({ cells: [{ type: 'static', value: v }] })),
        },
      },
      { from: 2, to: 4 },
    );
    expect(headOf(container)).toEqual(['', 'Detail']);
    expect(firstCells(container)).toEqual(['C', 'D']);
  });

  it('draws only its rows of a tick list, each still ticked as answered', () => {
    const { container } = draw(
      {
        id: 'c',
        type: 'checkbox_table',
        data: { itemHeader: 'Cover', columns: ['Yes', 'No'], rows: items },
      },
      { from: 4, to: 6 },
      { chk_c_5_1: true },
    );
    expect(headOf(container)).toEqual(['Cover', 'Yes', 'No']);
    expect(firstCells(container)).toEqual(['Item 5', 'Item 6']);
    const last = container.querySelectorAll('tbody tr')[1];
    expect(last.querySelectorAll('td')[1].querySelector('svg')).toBeTruthy();
  });

  it('lays a long list set two to a row out afresh on each page, reading down the left first', () => {
    const providers = Array.from({ length: 11 }, (_, i) => `P${i + 1}`);
    const block = {
      id: 'c',
      type: 'checkbox_table',
      data: { itemHeader: 'Providers', columns: ['Mark'], rows: providers },
    };
    const row = (tr: Element) => Array.from(tr.querySelectorAll('th')).map((c) => c.textContent);
    // Six rows in all; the first two hold P1 to P4, the rest P5 to P11.
    const first = draw(block, { from: 0, to: 2 }).container;
    expect(Array.from(first.querySelectorAll('tbody tr')).map(row)).toEqual([
      ['P1', 'P3'],
      ['P2', 'P4'],
    ]);
    const rest = draw(block, { from: 2, to: 6 }).container;
    expect(Array.from(rest.querySelectorAll('tbody tr')).map(row)).toEqual([
      ['P5', 'P9'],
      ['P6', 'P10'],
      ['P7', 'P11'],
      ['P8'],
    ]);
    expect(rest.querySelector('table.nwf-two-up')).toBeTruthy();
  });

  it('draws only its rows of a details grid', () => {
    const { container } = draw(
      {
        id: 'g',
        type: 'field_grid',
        data: {
          columns: 1,
          fields: ['First', 'Second', 'Third'].map((label) => ({ label, key: label })),
        },
      },
      { from: 1, to: 3 },
    );
    expect(firstCells(container)).toEqual(['Second', 'Third']);
  });

  it('draws only its rows of a repeater, blank rows included', () => {
    const { container } = draw(
      {
        id: 'r',
        type: 'repeater',
        data: { title: 'Policies', columns: [{ header: 'Insurer', key: 'insurer' }] },
      },
      { from: 2, to: 3 },
    );
    expect(headOf(container)).toEqual(['Insurer']);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it('draws only its paragraphs and list items of text', () => {
    const { container } = draw(
      {
        id: 'x',
        type: 'text',
        data: { content: '<p>One</p><ul><li>a</li><li>b</li></ul><p>Two</p>' },
      },
      { from: 2, to: 4 },
    );
    expect(container.querySelector('.nwf-text')?.innerHTML).toBe('<ul><li>b</li></ul><p>Two</p>');
  });
});
