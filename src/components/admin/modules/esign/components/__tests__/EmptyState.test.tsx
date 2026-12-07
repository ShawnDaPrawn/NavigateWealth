import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { EmptyState } from '../EmptyState';

describe('esign EmptyState', () => {
  it('uses the shared DsState inside a ds-card, not a bespoke layout', () => {
    const { container } = render(<EmptyState />);
    expect(container.querySelector('.ds-card .ds-state')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'No envelopes yet' })).toBeTruthy();
  });

  it('carries no marketing feature grid (§8.5 rule 2)', () => {
    render(<EmptyState onUpload={() => {}} />);
    expect(screen.queryByText('Upload PDF')).toBeNull();
    expect(screen.queryByText('Track Progress')).toBeNull();
  });

  it('shows one quiet action, not a second violet primary (§8.3)', () => {
    const onUpload = vi.fn();
    render(<EmptyState onUpload={onUpload} />);
    const button = screen.getByRole('button', { name: /new envelope/i });
    expect(button.className).not.toMatch(/ds-btn-primary/);
    fireEvent.click(button);
    expect(onUpload).toHaveBeenCalledTimes(1);
  });

  it('shows no action without a handler, and takes custom copy', () => {
    render(<EmptyState title="Nothing here" description="Custom line." />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Custom line.')).toBeTruthy();
  });
});
