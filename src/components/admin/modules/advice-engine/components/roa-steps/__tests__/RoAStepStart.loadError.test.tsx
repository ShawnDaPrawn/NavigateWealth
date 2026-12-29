/** Draft RoA start: failed saved-draft load is an error, and Begin still works. */
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RoAStepStart } from '../RoAStepStart';
import type { RoADraft, RoAModule } from '../../../types';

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

describe('RoAStepStart — how far a draft is', () => {
  const module = (id: string, authoringMode: 'form' | 'conversation') =>
    ({
      id,
      title: id,
      description: '',
      category: '',
      authoringMode,
      fields: [{ key: 'cover', label: 'Cover', type: 'text', required: true }],
      disclosures: [],
      compileOrder: [],
    }) as RoAModule;
  const show = (draft: Partial<RoADraft>) =>
    render(
      <RoAStepStart
        onCreateNew={vi.fn()}
        onResume={vi.fn()}
        existingDrafts={
          [
            {
              id: 'd1',
              version: 1,
              status: 'draft',
              selectedModules: ['form', 'talk'],
              moduleData: {},
              ...draft,
            },
          ] as unknown as RoADraft[]
        }
        finalisedDrafts={[]}
        modules={[module('form', 'form'), module('talk', 'conversation')]}
      />,
    );

  it('counts a finished conversation, which leaves no form answers', () => {
    show({ moduleConversationStatus: { talk: 'complete' } });
    expect(screen.getByText('50% complete')).toBeTruthy();
  });

  it('counts a form once nothing it requires is missing', () => {
    show({ moduleData: { form: { note: 'Half way' } } as RoADraft['moduleData'] });
    expect(screen.getByText('0% complete')).toBeTruthy();
    cleanup();
    show({
      moduleData: { form: { cover: 'Life' } } as RoADraft['moduleData'],
      moduleConversationStatus: { talk: 'complete' },
    });
    expect(screen.getByText('100% complete')).toBeTruthy();
  });
});
