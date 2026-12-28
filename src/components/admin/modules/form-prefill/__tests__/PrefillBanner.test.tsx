import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import { PrefillBanner } from '../PrefillBanner';

describe('PrefillBanner', () => {
  it('counts the matches waiting for review and names them on the button', () => {
    const onReview = vi.fn();
    render(<PrefillBanner matchCount={11} resolverVersion="1.0.0" onReview={onReview} />);
    expect(screen.getByText('11 values found in the client record.')).toBeTruthy();
    // The resolver version is kept for support, not shown to the adviser.
    expect(screen.queryByText(/v1\.0\.0/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Review 11 matches' }));
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it('says how many fields were prefilled once applied', () => {
    render(<PrefillBanner matchCount={3} appliedCount={1} onReview={vi.fn()} />);
    expect(screen.getByText('Prefilled 1 field from the client record.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Review matches' })).toBeTruthy();
  });

  it('shows a working state while matching', () => {
    render(<PrefillBanner loading onReview={vi.fn()} />);
    expect(screen.getByText('Matching client data…')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Review matches' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('offers only "Load from policies" when nothing in the client record matched', () => {
    const onRefresh = vi.fn();
    render(
      <PrefillBanner
        matchCount={0}
        appliedCount={0}
        onReview={vi.fn()}
        onReapply={vi.fn()}
        onRefreshFromPolicies={onRefresh}
      />,
    );
    expect(screen.getByText('Nothing in the client record matches this form yet.')).toBeTruthy();
    // "Review matches" and "Re-apply" would have nothing to show or apply.
    expect(screen.queryByRole('button', { name: /Review/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Re-apply' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Load from policies' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('offers to compare a reopened draft, and claims nothing about it before', () => {
    const onReview = vi.fn();
    render(
      <PrefillBanner
        compared={false}
        missingProfileHints={['Date of birth']}
        onReview={onReview}
        onReapply={vi.fn()}
        onRefreshFromPolicies={vi.fn()}
      />,
    );
    expect(screen.queryByText(/Nothing in the client record matches/)).toBeNull();
    expect(screen.queryByText(/Profile may be incomplete/)).toBeNull();
    // Nothing was found that could be applied again.
    expect(screen.queryByRole('button', { name: 'Re-apply' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Compare with client record' }));
    expect(onReview).toHaveBeenCalledOnce();
  });

  it('keeps every action once something has matched', () => {
    render(
      <PrefillBanner
        matchCount={2}
        appliedCount={2}
        onReview={vi.fn()}
        onReapply={vi.fn()}
        onRefreshFromPolicies={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Review matches' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Re-apply' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Load from policies' })).toBeTruthy();
  });
});
