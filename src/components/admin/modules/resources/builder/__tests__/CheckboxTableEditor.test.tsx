import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CheckboxTableBlock } from '../blocks/CheckboxTableBlock';
import type { FormBlock } from '../types';

describe('the tick list editor', () => {
  it('sets the heading printed over the items', () => {
    const onChange = vi.fn();
    const block = {
      id: 'c',
      type: 'checkbox_table',
      data: { columns: ['Mark with (X)'], rows: ['Gap cover'] },
    } as unknown as FormBlock;
    const Editor = CheckboxTableBlock.editor;
    render(<Editor block={block} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Item heading'), {
      target: { value: 'Medical Aid, Health Insurance & GAP' },
    });
    expect(onChange).toHaveBeenCalledWith('itemHeader', 'Medical Aid, Health Insurance & GAP');
  });
});
