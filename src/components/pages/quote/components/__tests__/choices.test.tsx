/** A chosen answer in the quote forms was shown by its colour alone. */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Label } from '../../../../ui/label';
import { Choices } from '../Choices';
import { YES_OR_NO } from '../yesOrNo';

describe('Choices', () => {
  it.each(['chips', 'small', 'boxes', 'list'] as const)(
    'names the question and says which answer is chosen (%s)',
    (look) => {
      const onChange = vi.fn();
      render(
        <div>
          <Label>Are you employed?</Label>
          <Choices look={look} options={YES_OR_NO} value={false} onChange={onChange} />
        </div>,
      );
      expect(screen.getByRole('group', { name: 'Are you employed?' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'No', pressed: true })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Yes', pressed: false }));
      expect(onChange).toHaveBeenCalledWith(true);
    },
  );

  it('has nothing chosen before the first answer', () => {
    render(<Choices options={YES_OR_NO} value={null} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { pressed: true })).toBeNull();
  });
});
