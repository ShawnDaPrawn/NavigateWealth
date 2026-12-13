/**
 * Run: npx vitest run src/components/portal/__tests__/PortalSheetDialog.test.tsx
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PortalSheetDialog } from '../PortalSheetDialog';

describe('PortalSheetDialog', () => {
  it('is named by its title and described by its description', () => {
    render(
      <PortalSheetDialog
        open
        onOpenChange={() => undefined}
        title="Add a person"
        description="Someone your will names."
      >
        <p>The form</p>
      </PortalSheetDialog>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Add a person' });
    expect(within(dialog).getByText('Someone your will names.')).toBeTruthy();
    expect(within(dialog).getByText('The form')).toBeTruthy();
    // One title: the kit adds a hidden one of its own when it finds none.
    expect(within(dialog).getAllByRole('heading')).toHaveLength(1);
  });

  it('still has a name when no description is given', () => {
    render(
      <PortalSheetDialog open onOpenChange={() => undefined} title="All steps">
        <p>The steps</p>
      </PortalSheetDialog>,
    );
    expect(screen.getByRole('dialog', { name: 'All steps' })).toBeTruthy();
  });

  it('shows nothing while it is shut', () => {
    render(
      <PortalSheetDialog open={false} onOpenChange={() => undefined} title="All steps">
        <p>The steps</p>
      </PortalSheetDialog>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks to be shut by its close button, and holds the actions it is given', () => {
    const onOpenChange = vi.fn();
    render(
      <PortalSheetDialog
        open
        onOpenChange={onOpenChange}
        title="Add a gift"
        footer={<button type="button">Save</button>}
      >
        <p>The form</p>
      </PortalSheetDialog>,
    );
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: 'Save' })).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
