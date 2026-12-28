import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunicationLog } from '../../../../communication/types';
import { HistoryDialog } from '../HistoryDialog';

const message = {
  id: 'm1',
  subject: 'Your annual review',
  category: 'General',
  created_at: '2026-04-14T11:02:00Z',
  read: true,
} as CommunicationLog;
const onViewDetail = vi.fn();
const onDelete = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  render(
    <HistoryDialog
      open
      onOpenChange={vi.fn()}
      communications={[message]}
      isLoading={false}
      onViewDetail={onViewDetail}
      onDelete={onDelete}
      inline
    />,
  );
});

describe('a message in the history of a client', () => {
  // Its subject is a real button, so the browser turns Enter and Space into its click.
  it('opens with the button that carries its subject', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Your annual review' }));
    expect(onViewDetail).toHaveBeenCalledExactlyOnceWith(message);
  });

  // The row took both keys, so Delete could be pressed with the mouse only; and
  // inside a row that is itself a button, a screen reader does not find it.
  it('leaves the keys pressed on its delete button to that button', () => {
    const remove = screen.getByRole('button', { name: 'Delete Your annual review' });
    expect(remove.parentElement?.closest('button, [role="button"]')).toBeNull();
    for (const key of ['Enter', ' ']) expect(fireEvent.keyDown(remove, { key })).toBe(true);
    expect(onViewDetail).not.toHaveBeenCalled();
    fireEvent.click(remove);
    expect(onDelete).toHaveBeenCalledOnce();
  });
});
