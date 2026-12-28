/** The chosen networks were shown by their colour and a tick alone. */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Label } from '../../../../../ui/label';
import { PlatformPicker } from '../PlatformPicker';

describe('PlatformPicker', () => {
  it('names the row and says which networks are chosen', () => {
    const onPress = vi.fn();
    render(
      <div>
        <Label>Target platforms</Label>
        <PlatformPicker chosen={['linkedin', 'x']} onPress={onPress} />
      </div>,
    );
    expect(screen.getByRole('group', { name: 'Target platforms' })).toBeTruthy();
    const chosen = screen.getAllByRole('button', { pressed: true });
    expect(chosen.map((button) => button.textContent)).toEqual(['LinkedIn', 'X (Twitter)']);

    fireEvent.click(screen.getByRole('button', { name: 'Facebook', pressed: false }));
    expect(onPress).toHaveBeenCalledWith('facebook');
  });
});
