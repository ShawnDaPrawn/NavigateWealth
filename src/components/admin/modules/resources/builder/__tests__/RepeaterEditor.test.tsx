import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { RepeaterBlock } from '../blocks/RepeaterBlock';
import type { FormBlock } from '../types';

function renderEditor(data: Record<string, unknown>) {
  const onChange = vi.fn();
  const block = {
    id: 'r',
    type: 'repeater',
    data: { title: 'Products', columns: [{ header: 'Product', key: 'product' }], ...data },
  } as unknown as FormBlock;
  const Editor = RepeaterBlock.editor;
  render(<Editor block={block} onChange={onChange} />);
  return { onChange, box: screen.getByLabelText('Blank rows on paper') as HTMLInputElement };
}

describe('the list editor', () => {
  it('shows the three blank rows a list prints when it does not say', () => {
    expect(renderEditor({}).box.value).toBe('3');
  });

  it('sets the blank rows printed on paper, within reason', () => {
    const { onChange, box } = renderEditor({ blankRows: 5 });
    expect(box.value).toBe('5');
    fireEvent.change(box, { target: { value: '9' } });
    expect(onChange).toHaveBeenLastCalledWith('blankRows', 9);
    fireEvent.change(box, { target: { value: '90' } });
    expect(onChange).toHaveBeenLastCalledWith('blankRows', 20);
    fireEvent.change(box, { target: { value: '0' } });
    expect(onChange).toHaveBeenLastCalledWith('blankRows', 1);
  });

  it('saves nothing while the box is emptied to type a new figure', () => {
    const { onChange, box } = renderEditor({ blankRows: 5 });
    fireEvent.change(box, { target: { value: '' } });
    expect(onChange).not.toHaveBeenCalledWith('blankRows', expect.anything());
  });
});
