/** Draft RoA start: failed saved-draft load is an error, and Begin still works. */
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RoAStepStart } from '../RoAStepStart';
import type { RoADraft } from '../../../types';

describe('RoAStepStart — failed drafts load', () => {
  it('shows "Unable to load saved RoA drafts" with Try again, and keeps Begin RoA draft', () => {
    const onRetryDrafts = vi.fn();
    render(
      <RoAStepStart
        onCreateNew={vi.fn()}
        onResume={vi.fn()}
        existingDrafts={[]}
        finalisedDrafts={[]}
        draftsError={new Error('Request failed (400)')}
        onRetryDrafts={onRetryDrafts}
      />,
    );
    expect(screen.getByText('Unable to load saved RoA drafts')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Begin RoA draft/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(onRetryDrafts).toHaveBeenCalled();
  });
});

describe('RoAStepStart — a draft that was only begun', () => {
  const begun = (selectedModules: string[]) =>
    render(
      <RoAStepStart
        onCreateNew={vi.fn()}
        onResume={vi.fn()}
        existingDrafts={
          [
            { id: 'd1', version: 1, status: 'draft', selectedModules, moduleData: {} },
          ] as unknown as RoADraft[]
        }
        finalisedDrafts={[]}
      />,
    );

  it('announces its modules once it has any', () => {
    begun([]);
    expect(screen.getByRole('button', { name: /Resume/ })).toBeTruthy();
    expect(screen.queryByText('Selected Modules:')).toBeNull();
    cleanup();
    begun(['new_investment_proposal']);
    expect(screen.getByText('Selected Modules:')).toBeTruthy();
    expect(screen.getByText('New Investment Proposal')).toBeTruthy();
  });
});
