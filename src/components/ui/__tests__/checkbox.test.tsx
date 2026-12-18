/**
 * A tick box ticked for some of a list, not all, shows a dash rather than a
 * tick, so it does not read as "all ticked".
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Checkbox } from '../checkbox';

describe('Checkbox', () => {
  it('shows a tick when ticked, and a dash beside it hidden', () => {
    render(<Checkbox aria-label="All" checked />);
    const box = screen.getByRole('checkbox', { name: 'All' });
    expect(box.getAttribute('aria-checked')).toBe('true');
    expect(box.querySelector('.lucide-check')).toBeTruthy();
    expect(box.querySelector('.lucide-minus')?.getAttribute('class')).toContain('hidden');
  });

  it('shows a dash when some are ticked', () => {
    render(<Checkbox aria-label="Some" checked="indeterminate" />);
    const box = screen.getByRole('checkbox', { name: 'Some' });
    expect(box.getAttribute('aria-checked')).toBe('mixed');
    expect(box.querySelector('.lucide-minus')?.getAttribute('class')).toContain(
      'group-data-[state=indeterminate]/checkbox:block',
    );
    expect(box.querySelector('.lucide-check')?.getAttribute('class')).toContain(
      'group-data-[state=indeterminate]/checkbox:hidden',
    );
  });

  it('shows nothing when not ticked', () => {
    render(<Checkbox aria-label="None" />);
    expect(screen.getByRole('checkbox', { name: 'None' }).querySelector('svg')).toBeNull();
  });
});
