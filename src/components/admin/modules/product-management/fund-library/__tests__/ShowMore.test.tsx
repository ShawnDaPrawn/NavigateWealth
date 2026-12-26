/** A long list is drawn a hundred rows at a time, and starts over on a new search. */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useShowMore } from '../ShowMore';

function List({ rows, of }: { rows: number[]; of: string }) {
  const { visible, more } = useShowMore(rows, of);
  return (
    <>
      <output>{visible.length}</output>
      {more}
    </>
  );
}

const rows = (n: number) => Array.from({ length: n }, (_, i) => i);
const drawn = () => Number(screen.getByRole('status').textContent);

describe('useShowMore', () => {
  it('draws a hundred, then the rest as asked', () => {
    render(<List rows={rows(230)} of="" />);
    expect(drawn()).toBe(100);
    expect(screen.getByText('Showing 100 of 230')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show 100 more' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show 30 more' }));
    expect(drawn()).toBe(230);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('starts over when the search changes', () => {
    const { rerender } = render(<List rows={rows(230)} of="" />);
    fireEvent.click(screen.getByRole('button', { name: 'Show 100 more' }));
    rerender(<List rows={rows(150)} of="equity" />);
    expect(drawn()).toBe(100);
  });
});
