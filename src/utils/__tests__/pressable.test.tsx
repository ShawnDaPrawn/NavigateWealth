import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { pressable } from '../pressable';

it('is pressed by the mouse, by Enter and by Space, and by no other key', () => {
  const press = vi.fn();
  render(<div {...pressable(press)}>Upload a logo</div>);
  const box = screen.getByRole('button', { name: 'Upload a logo' });
  expect(box.tabIndex).toBe(0);
  fireEvent.click(box);
  // `false`: the browser does not scroll the page on Space.
  expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(false);
  expect(fireEvent.keyDown(box, { key: ' ' })).toBe(false);
  expect(press).toHaveBeenCalledTimes(3);
  expect(fireEvent.keyDown(box, { key: 'Tab' })).toBe(true);
  expect(press).toHaveBeenCalledTimes(3);
  // The press itself is handed no event, so a setter can be passed as it is.
  expect(press.mock.calls.flat()).toEqual([]);
});

it('leaves a key alone that belongs to something inside it', () => {
  const press = vi.fn();
  render(
    <div {...pressable(press)}>
      <input aria-label="Name" />
    </div>,
  );
  expect(fireEvent.keyDown(screen.getByLabelText('Name'), { key: ' ' })).toBe(true);
  expect(press).not.toHaveBeenCalled();
});
