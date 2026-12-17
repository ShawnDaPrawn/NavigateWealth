/**
 * A tick list's heading and a table of fixed text on the page a client fills
 * in from a link: the Legislated Disclosure Notice lists its product
 * suppliers in a table, and the Financial Services Required form heads each
 * group of services.
 */
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { RequestCompletionBlocks } from '../sections/RequestCompletionBlocks';

const show = (blocks: unknown[]) =>
  render(
    <RequestCompletionBlocks
      blocks={blocks as never}
      responses={{}}
      invalidKeys={new Set()}
      onChange={() => {}}
    />,
  );

describe('the client link page', () => {
  it("heads a tick list with the list's own heading", () => {
    show([
      {
        id: 'c',
        type: 'checkbox_table',
        data: { itemHeader: 'Retirement Planning', columns: ['Mark with (X)'], rows: ['RA'] },
      },
    ]);
    expect(screen.getByRole('columnheader', { name: 'Retirement Planning' })).toBeTruthy();
    expect(screen.getByLabelText('RA: Mark with (X)')).toBeTruthy();
  });

  it('still heads a list without a heading of its own "Item"', () => {
    show([{ id: 'c', type: 'checkbox_table', data: { columns: ['Yes'], rows: ['RA'] } }]);
    expect(screen.getByRole('columnheader', { name: 'Item' })).toBeTruthy();
  });

  it('shows a table of fixed text to read, row headings and all', () => {
    show([
      {
        id: 't',
        type: 'table',
        data: {
          hasColumnHeaders: false,
          hasRowHeaders: true,
          rowHeaders: ['Full name', 'Contact number'],
          rows: [
            { id: 'a', cells: [{ type: 'static', value: 'Shawn Francisco' }] },
            { id: 'b', cells: [{ type: 'static', value: '012 667 2505' }] },
          ],
        },
      },
    ]);
    const table = screen.getByRole('table');
    const name = within(table).getByRole('rowheader', { name: 'Full name' });
    expect(name.closest('tr')?.textContent).toBe('Full nameShawn Francisco');
    expect(within(table).queryByRole('checkbox')).toBeNull();
    expect(within(table).queryByRole('textbox')).toBeNull();
  });
});
