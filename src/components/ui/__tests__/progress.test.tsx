import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Progress } from '../progress';

// The value was only drawn: every bar said "busy" to a screen reader, never how far.
it.each([
  [40, '40'],
  [0, '0'],
  [130, '100'],
  [Number.NaN, '0'],
])('says how far it is: %s', (value, says) => {
  render(<Progress aria-label="Client accounts created" value={value} />);
  const bar = screen.getByRole('progressbar', { name: 'Client accounts created' });
  expect(bar.getAttribute('aria-valuenow')).toBe(says);
  expect((bar.firstChild as HTMLElement).style.transform).toBe(
    `translateX(-${100 - Number(says)}%)`,
  );
});
