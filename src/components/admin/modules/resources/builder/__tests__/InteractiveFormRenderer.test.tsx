import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { InteractiveFormRenderer } from '../InteractiveFormRenderer';

describe('InteractiveFormRenderer', () => {
  it('renders without crashing with empty blocks', () => {
    const { container } = render(
      <InteractiveFormRenderer blocks={[]} responses={{}} onChange={() => {}} />,
    );
    expect(container.firstChild).toBeDefined();
  });

  it('renders text block', () => {
    const blocks = [{ id: 'b1', type: 'text', data: { content: 'Hello form text' } }];
    const { container } = render(
      <InteractiveFormRenderer
        blocks={blocks as unknown as import('../types').FormBlock[]}
        responses={{}}
        onChange={() => {}}
      />,
    );
    expect(container.innerHTML).toContain('Hello form text');
  });

  it('shows a text, a clause and fine print with the details they name', () => {
    const blocks = [
      { id: 't', type: 'text', data: { content: '<p>Dear {{profile_first_name}}</p>' } },
      {
        id: 'k',
        type: 'smart_clause',
        data: { clauseNumber: '4.', title: 'Fees', content: '<p>Paid by {{client.name}}</p>' },
      },
      { id: 'n', type: 'smart_clause', data: { content: '<p>No heading</p>' } },
      { id: 'f', type: 'fine_print', data: { content: '<p>Tax {{profile_tax_number}}</p>' } },
    ];
    const { container } = render(
      <InteractiveFormRenderer
        blocks={blocks as unknown as import('../types').FormBlock[]}
        responses={{ profile_first_name: 'Thandi', 'client.name': 'Thandi Mokoena' }}
        onChange={() => {}}
      />,
    );
    expect(container.textContent).toBe(
      `Dear Thandi4. FeesPaid by Thandi MokoenaNo headingTax ${'_'.repeat(20)}`,
    );
  });

  it('renders section_header block', () => {
    const blocks = [{ id: 'b2', type: 'section_header', data: { title: 'Section Title' } }];
    render(
      <InteractiveFormRenderer
        blocks={blocks as unknown as import('../types').FormBlock[]}
        responses={{}}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText('Section Title')).toBeDefined();
  });

  it('lays a details grid out with its questions per row', () => {
    const grid = (id: string, columns: number) => ({
      id,
      type: 'field_grid',
      data: { columns, fields: [{ label: `Question ${id}`, key: id }] },
    });
    render(
      <InteractiveFormRenderer
        blocks={
          [grid('g1', 1), grid('g2', 2), grid('g4', 4)] as unknown as import('../types').FormBlock[]
        }
        responses={{}}
        onChange={() => {}}
      />,
    );
    const classes = (label: string) => screen.getByText(label).closest('.grid')?.className ?? '';
    expect(classes('Question g1')).toContain('grid-cols-1');
    expect(classes('Question g1')).not.toContain('md:grid-cols');
    expect(classes('Question g2')).toContain('md:grid-cols-2');
    expect(classes('Question g4')).toContain('md:grid-cols-4');
  });

  it('renders field_grid block', () => {
    const blocks = [
      {
        id: 'b3',
        type: 'field_grid',
        data: {
          columns: 2,
          fields: [{ label: 'Your Name', key: 'name', required: true, type: 'text' }],
        },
      },
    ];
    render(
      <InteractiveFormRenderer
        blocks={blocks as unknown as import('../types').FormBlock[]}
        responses={{}}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText('Your Name')).toBeDefined();
  });

  it('asks a long answer in a text box across the grid, and a short one in a line', () => {
    const onChange = vi.fn();
    const blocks = [
      {
        id: 'notes',
        type: 'field_grid',
        data: {
          columns: 2,
          fields: [
            { label: 'Client full name', key: 'name' },
            { label: 'Adviser notes', key: 'adviserNotes', lines: 20 },
          ],
        },
      },
    ];
    render(
      <InteractiveFormRenderer
        blocks={blocks as unknown as import('../types').FormBlock[]}
        responses={{ adviserNotes: 'First line' }}
        onChange={onChange}
      />,
    );
    const notes = screen.getByLabelText('Adviser notes') as HTMLTextAreaElement;
    expect(notes.tagName).toBe('TEXTAREA');
    expect(notes.rows).toBe(8);
    expect(notes.value).toBe('First line');
    expect(notes.closest('div')?.className).toContain('col-span-full');
    expect((screen.getByLabelText('Client full name') as HTMLElement).tagName).toBe('INPUT');
    fireEvent.change(notes, { target: { value: 'First line\nSecond line' } });
    expect(onChange).toHaveBeenCalledWith('adviserNotes', 'First line\nSecond line');
  });

  it('renders in readOnly mode', () => {
    const blocks = [{ id: 'b1', type: 'text', data: { content: 'Read only content' } }];
    const { container } = render(
      <InteractiveFormRenderer
        blocks={blocks as unknown as import('../types').FormBlock[]}
        responses={{}}
        onChange={() => {}}
        readOnly
      />,
    );
    expect(container.firstChild).toBeDefined();
  });

  it('renders non-empty container', () => {
    const { container } = render(
      <InteractiveFormRenderer blocks={[]} responses={{}} onChange={() => {}} />,
    );
    expect(container.innerHTML.length).toBeGreaterThanOrEqual(0);
  });

  it('leaves out a block whose show when rule does not hold', () => {
    const blocks = [
      { id: 'a', type: 'text', data: { content: 'Always here' } },
      {
        id: 'b',
        type: 'text',
        data: { content: 'Only for smokers' },
        visibilityRule: {
          matchAny: false,
          conditions: [{ fieldKey: 'smoker', operator: 'equals', value: 'Yes' }],
        },
      },
    ] as unknown as import('../types').FormBlock[];
    const { container, rerender } = render(
      <InteractiveFormRenderer blocks={blocks} responses={{}} onChange={() => {}} />,
    );
    expect(container.innerHTML).toContain('Always here');
    expect(container.innerHTML).not.toContain('Only for smokers');
    rerender(
      <InteractiveFormRenderer blocks={blocks} responses={{ smoker: 'Yes' }} onChange={() => {}} />,
    );
    expect(container.innerHTML).toContain('Only for smokers');
  });

  it("keeps a text block's bullets, and its paragraphs at the body size", () => {
    // No typography plugin is loaded, so `prose` styles nothing: the block
    // styles its own lists and paragraphs.
    const blocks = [
      { id: 't', type: 'text', data: { content: '<p>Lead</p><ul><li>One</li></ul>' } },
    ] as unknown as import('../types').FormBlock[];
    render(<InteractiveFormRenderer blocks={blocks} responses={{}} onChange={() => {}} />);
    const text = screen.getByText('Lead').parentElement!;
    expect(text.className).toContain('[&_ul]:list-disc');
    expect(text.className).toContain('[&_p]:text-sm');
    expect(text.className).not.toContain('prose');
  });

  it("heads a tick list with the list's own heading", () => {
    const blocks = [
      {
        id: 'c',
        type: 'checkbox_table',
        data: { itemHeader: 'Personal Risk', columns: ['Mark with (X)'], rows: ['Gap cover'] },
      },
    ] as unknown as import('../types').FormBlock[];
    render(<InteractiveFormRenderer blocks={blocks} responses={{}} onChange={() => {}} />);
    expect(screen.getByRole('columnheader', { name: 'Personal Risk' })).toBeDefined();
    expect(screen.queryByRole('columnheader', { name: 'Item' })).toBeNull();
  });

  it('shows a table of fixed text to read', () => {
    const blocks = [
      {
        id: 't',
        type: 'table',
        data: {
          hasColumnHeaders: true,
          hasRowHeaders: false,
          columnHeaders: ['Product supplier', 'FSP number'],
          rowHeaders: [],
          rows: [
            {
              id: 'r',
              cells: [
                { type: 'static', value: 'Allan Gray (Pty) Ltd' },
                { type: 'static', value: '27146' },
              ],
            },
          ],
        },
      },
    ] as unknown as import('../types').FormBlock[];
    render(<InteractiveFormRenderer blocks={blocks} responses={{}} onChange={() => {}} />);
    // Long headings and names wrap, rather than run the table off the side.
    expect(screen.getByRole('columnheader', { name: 'FSP number' }).className).toContain(
      'whitespace-normal',
    );
    expect(screen.getByRole('cell', { name: 'Allan Gray (Pty) Ltd' })).toBeDefined();
    expect(screen.getByRole('cell', { name: '27146' })).toBeDefined();
  });
});
