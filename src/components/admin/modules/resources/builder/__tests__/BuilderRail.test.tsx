import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test/utils';
import { BuilderRail } from '../shell/BuilderRail';
import type { FormBlock } from '../types';

const blocks: FormBlock[] = [
  { id: 'h1', type: 'section_header', data: { number: '1.', title: 'Personal details' } },
  {
    id: 'g1',
    type: 'field_grid',
    data: {
      columns: 2,
      fields: [
        { label: 'Full name' },
        { label: 'ID number' },
        { label: 'Date of birth' },
        { label: 'Email' },
      ],
    },
    visibilityRule: {
      matchAny: false,
      conditions: [{ fieldKey: 'x', operator: 'not_empty' }],
    },
  },
  { id: 'p1', type: 'page_break', data: {} },
  { id: 'h2', type: 'section_header', data: { number: '2', title: 'Declaration' } },
];

function rail(over: Partial<Parameters<typeof BuilderRail>[0]> = {}) {
  return (
    <BuilderRail
      tab="add"
      onTabChange={vi.fn()}
      blocks={blocks}
      selectedBlockId={null}
      onSelectBlock={vi.fn()}
      onAddBlock={vi.fn()}
      onAddAtEnd={vi.fn()}
      checkedIds={new Set<string>()}
      {...over}
    />
  );
}

describe('BuilderRail', () => {
  it('groups blocks by purpose, in plain names, and adds one on click', () => {
    const onAddBlock = vi.fn();
    render(rail({ onAddBlock }));
    expect(screen.getByRole('heading', { name: 'Questions' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Signing' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Details grid/ }));
    expect(onAddBlock).toHaveBeenCalledWith('field_grid');
  });

  it('finds a block by name or by what it is for', () => {
    render(rail());
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a block' }), {
      target: { value: 'debit order' },
    });
    expect(screen.getByRole('button', { name: /Bank details/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Details grid/ })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a block' }), {
      target: { value: 'zzzz' },
    });
    expect(screen.getByText('No block matches “zzzz”.')).toBeTruthy();
  });

  it('outlines the form with numbered sections, pages and rules, and selects on click', () => {
    const onSelectBlock = vi.fn();
    render(rail({ tab: 'outline', onSelectBlock, selectedBlockId: 'g1' }));
    const list = screen.getByRole('list');
    const rows = within(list).getAllByRole('button');
    expect(rows.map((r) => r.textContent)).toEqual([
      '1Personal details',
      'Details gridFull name, ID number, Date of birth and 1 moreRule',
      'Page 2',
      '2Declaration',
    ]);
    fireEvent.click(rows[3]);
    expect(onSelectBlock).toHaveBeenCalledWith('h2');
  });

  it('says where a new block goes, and can put it at the end instead', () => {
    const onAddAtEnd = vi.fn();
    const { rerender } = render(rail());
    expect(screen.getByText('Adds at the end of the form')).toBeTruthy();
    rerender(rail({ selectedBlockId: 'g1', onAddAtEnd }));
    expect(screen.getByText('Details grid · Section 1 · Personal details')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add at the end' }));
    expect(onAddAtEnd).toHaveBeenCalled();
    rerender(rail({ selectedBlockId: 'h2' }));
    expect(screen.getByText('Section 2 · Declaration')).toBeTruthy();
  });

  it('marks a block with something to check in the outline', () => {
    render(rail({ tab: 'outline', checkedIds: new Set(['h2']) }));
    const rows = within(screen.getByRole('list')).getAllByRole('button');
    expect(rows[3].textContent).toBe('2DeclarationCheck');
    expect(rows[0].textContent).toBe('1Personal details');
  });
});
