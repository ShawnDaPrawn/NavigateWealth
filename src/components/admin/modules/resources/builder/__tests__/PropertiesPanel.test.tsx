import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@/test/utils';
import { PropertiesPanel } from '../PropertiesPanel';
import type { FormBlock } from '../types';

const heading: FormBlock = {
  id: 'title',
  type: 'section_header',
  data: { number: '1', title: 'Member details' },
};
function section(id: string): FormBlock {
  return {
    id,
    type: 'container',
    data: { conditionVariable: 'answer', conditionValue: 'Yes', blocks: [heading] },
  };
}

describe('PropertiesPanel editor lifecycle', () => {
  it('keeps a nested editor open while typing but isolates other blocks and selections', () => {
    const update = vi.fn();
    const panel = (block: FormBlock | null) => (
      <PropertiesPanel block={block} onUpdate={update} onDelete={vi.fn()} />
    );
    const { rerender } = render(panel(section('a')));
    fireEvent.click(screen.getByText('Section Header'));
    fireEvent.change(screen.getByDisplayValue('Member details'), {
      target: { value: 'Applicant' },
    });
    expect(update).toHaveBeenCalledWith('a', {
      ...section('a').data,
      blocks: [{ ...heading, data: { ...heading.data, title: 'Applicant' } }],
    });
    rerender(panel({ ...section('a'), data: update.mock.calls[0][1] }));
    expect(screen.getByDisplayValue('Applicant')).toBeTruthy();
    rerender(panel(section('b')));
    expect(screen.queryByDisplayValue('Member details')).toBeNull();
    rerender(panel(heading));
    expect(screen.getByDisplayValue('Member details')).toBeTruthy();
    rerender(panel(null));
    expect(screen.getByText(/select a block on the canvas/i)).toBeTruthy();
    rerender(panel(section('a')));
    expect(screen.queryByDisplayValue('Member details')).toBeNull();
  });
});
