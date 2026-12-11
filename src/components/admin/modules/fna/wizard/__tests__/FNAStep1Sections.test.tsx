import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import { FNAStep1Problems } from '../FNAStep1Sections';

describe('FNAStep1Problems', () => {
  it('renders nothing without problems', () => {
    const { container } = render(<FNAStep1Problems problems={[]} onOpen={vi.fn()} />);
    expect(container.textContent).toBe('');
  });

  it('names each section with its problem, as a button that opens it', () => {
    const onOpen = vi.fn();
    render(
      <FNAStep1Problems
        problems={[
          { section: 'goals', label: 'Goals', detail: 'Add at least one investment goal' },
        ]}
        onOpen={onOpen}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Goals: Add at least one investment goal' }),
    );
    expect(onOpen).toHaveBeenCalledWith('goals');
  });

  // A long message ran off a 390px screen and widened the page (found in the
  // browser, 2026-12-11): the shared Button never wraps its text.
  it('wraps a long message instead of widening the page', () => {
    render(
      <FNAStep1Problems
        problems={[
          {
            section: 'profile',
            label: 'Client profile',
            detail: 'Enter the client’s current age (18 or older)',
          },
        ]}
        onOpen={vi.fn()}
      />,
    );
    const button = screen.getByRole('button', { name: /Client profile/ });
    expect(button.className).not.toContain('whitespace-nowrap');
    expect(button.className).toContain('max-w-full');
  });
});
