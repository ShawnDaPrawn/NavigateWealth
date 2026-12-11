import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import { Tabs } from '@/components/ui/tabs';
import { SegmentedList } from '@/components/admin/layout/page';
import { FNASectionTrigger, FNAStep1Problems } from '../FNAStep1Sections';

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

  // Codex review on #657: the notice follows the inputs, and an Investment
  // goal's name is in its text, so scrolling on every change pulled the page
  // away from the field being typed in. It scrolls when it appears, only.
  it('scrolls into view when it appears, not each time its text changes', () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      const problem = (detail: string) => [{ section: 'goals', label: 'Goals', detail }];
      const { rerender } = render(<FNAStep1Problems problems={[]} onOpen={vi.fn()} />);
      expect(scrollIntoView).not.toHaveBeenCalled();

      rerender(<FNAStep1Problems problems={problem('Goal "R": add an amount')} onOpen={vi.fn()} />);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);

      rerender(
        <FNAStep1Problems problems={problem('Goal "Re": add an amount')} onOpen={vi.fn()} />,
      );
      rerender(
        <FNAStep1Problems problems={problem('Goal "Ret": add an amount')} onOpen={vi.fn()} />,
      );
      expect(scrollIntoView).toHaveBeenCalledTimes(1);

      // Fixed, then refused again: it appears again, so it scrolls again.
      rerender(<FNAStep1Problems problems={[]} onOpen={vi.fn()} />);
      rerender(<FNAStep1Problems problems={problem('Add at least one goal')} onOpen={vi.fn()} />);
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});

describe('FNASectionTrigger', () => {
  // Medical Aid's five tabs scroll sideways at 390px. The screen-reader text
  // of a tab with a problem is positioned absolutely, and when the tab was
  // scrolled off the strip it escaped it and widened the page by 18px (found
  // in the browser, 2026-12-11). The tab must be its containing block.
  it('keeps its "has problems" text inside the tab', () => {
    render(
      <Tabs value="a">
        <SegmentedList aria-label="Information sections">
          <FNASectionTrigger value="a" label="Household" />
          <FNASectionTrigger value="b" label="Late joiner penalty" hasProblem />
        </SegmentedList>
      </Tabs>,
    );
    const tab = screen.getByRole('tab', { name: /^Late joiner penalty/ });
    expect(tab.textContent).toContain('(has problems)');
    expect(tab.className.split(/\s+/)).toContain('relative');
  });
});
