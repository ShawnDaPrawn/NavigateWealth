import { describe, expect, it } from 'vitest';
import { shownTable, tickItemHeader } from '../shownTable';

describe('shownTable', () => {
  it('gives the headings and each row of a table of fixed text', () => {
    expect(
      shownTable({
        hasColumnHeaders: true,
        hasRowHeaders: true,
        columnHeaders: ['Details'],
        rowHeaders: ['Full name', 'Email'],
        rows: [
          { id: 'a', cells: [{ type: 'static', value: 'Shawn Francisco' }] },
          { id: 'b', cells: [{ type: 'static', value: 'shawn@example.com' }] },
        ],
      }),
    ).toEqual({
      columnHeaders: ['', 'Details'],
      rows: [
        { header: 'Full name', cells: ['Shawn Francisco'] },
        { header: 'Email', cells: ['shawn@example.com'] },
      ],
    });
  });

  it('shows no answer cell: a table’s cells are not asked on screen', () => {
    expect(
      shownTable({
        hasColumnHeaders: false,
        hasRowHeaders: false,
        rows: [
          {
            id: 'a',
            cells: [
              { type: 'field', value: 'client.name' },
              { type: 'static', value: 'Dear client,' },
            ],
          },
        ],
      }),
    ).toEqual({ columnHeaders: null, rows: [{ header: null, cells: ['', 'Dear client,'] }] });
  });

  it('copes with a table stored without its parts', () => {
    expect(shownTable({})).toEqual({ columnHeaders: null, rows: [] });
    expect(shownTable({ rows: 'nonsense' })).toEqual({ columnHeaders: null, rows: [] });
  });
});

describe('tickItemHeader', () => {
  it("uses the list's own heading, or Item", () => {
    expect(tickItemHeader({ itemHeader: ' Personal Risk ' })).toBe('Personal Risk');
    expect(tickItemHeader({ itemHeader: '' })).toBe('Item');
    expect(tickItemHeader({})).toBe('Item');
  });
});
