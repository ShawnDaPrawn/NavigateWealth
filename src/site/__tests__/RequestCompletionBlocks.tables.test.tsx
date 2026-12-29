/**
 * A tick list's heading and a table of fixed text on the page a client fills
 * in from a link: the Legislated Disclosure Notice lists its product
 * suppliers in a table, and the Financial Services Required form heads each
 * group of services.
 */
import { readFileSync } from 'node:fs';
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

  it('lets a client read a clause and the fine print before signing', () => {
    const { container } = show([
      {
        id: 'k',
        type: 'smart_clause',
        data: {
          clauseNumber: '4.',
          title: 'Fees',
          content: '<p>{{profile_first_name}} pays {rate}.</p><script>1</script>',
          variables: [{ key: 'rate', label: 'Rate', defaultValue: '1%' }],
        },
      },
      { id: 'f', type: 'fine_print', data: { content: '<p>Small print</p>' } },
      { id: 'n', type: 'smart_clause', data: { content: '<p>No heading</p>' } },
    ]);
    // Nobody who opens the link is told what is on the client's record.
    expect(container.textContent).toBe(`4. Fees${'_'.repeat(20)} pays 1%.Small printNo heading`);
    expect(screen.getByText('4. Fees').tagName).toBe('STRONG');
    expect(container.querySelectorAll('strong')).toHaveLength(1);
  });

  it('asks a long answer in a text box across the grid', () => {
    show([
      {
        id: 'g',
        type: 'field_grid',
        data: {
          columns: 2,
          fields: [
            { label: 'Client full name', key: 'name' },
            { label: 'Your investment goal is', key: 'goal', lines: 4 },
          ],
        },
      },
    ]);
    const goal = screen.getByLabelText('Your investment goal is') as HTMLTextAreaElement;
    expect(goal.tagName).toBe('TEXTAREA');
    expect(goal.rows).toBe(4);
    expect(goal.closest('.nwrc-field')?.className).toContain('nwrc-field--wide');
    expect((screen.getByLabelText('Client full name') as HTMLElement).tagName).toBe('INPUT');
  });

  it("wraps a declaration's long blank line on a phone rather than running off the page", () => {
    // "I ______ confirm that I have read the above notice." is one unbroken run
    // of underscores, wider than a phone: the page's text must break inside it.
    const css = readFileSync('src/site/styles/request-completion.css', 'utf8');
    const rule = css.match(/\.nw-site \.nwrc-para \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('overflow-wrap: anywhere');
  });
});
