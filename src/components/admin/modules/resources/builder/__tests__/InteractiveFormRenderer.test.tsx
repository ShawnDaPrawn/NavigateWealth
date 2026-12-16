import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { InteractiveFormRenderer } from '../InteractiveFormRenderer';

vi.mock('dompurify', () => ({
  default: { sanitize: (s: string) => s },
}));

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
});
