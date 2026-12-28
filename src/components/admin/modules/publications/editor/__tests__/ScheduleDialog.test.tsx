/** The schedule window did not hold the keyboard, and Escape did not close it. */
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ScheduleDialog } from '../ScheduleDialog';

const confirm = vi.fn();

function Editor({ isProcessing = false }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [notify, setNotify] = useState(true);
  return (
    <>
      <button onClick={() => setOpen(true)}>Schedule this article</button>
      <ScheduleDialog
        showScheduleDialog={open}
        setShowScheduleDialog={setOpen}
        scheduledDate={date}
        setScheduledDate={setDate}
        notifyOnScheduledPublish={notify}
        setNotifyOnScheduledPublish={setNotify}
        handleScheduleConfirm={confirm}
        isProcessing={isProcessing}
      />
    </>
  );
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const opener = () => screen.getByText('Schedule this article');
const open = () => {
  act(() => opener().focus());
  fireEvent.click(opener());
};
const escape = () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T08:00:00Z') });
});
afterEach(() => vi.useRealTimers());

it('sends the moment of the South African time that was chosen, and only one still to come', () => {
  render(<Editor />);
  open();
  const when = screen.getByLabelText(/Publication Date & Time/);
  expect(button('Schedule').disabled).toBe(true);
  fireEvent.change(when, { target: { value: '2026-06-15T09:59' } });
  expect(screen.getByText('Choose a time in the future.')).toBeTruthy();
  expect(button('Schedule').disabled).toBe(true);
  fireEvent.change(when, { target: { value: '2026-06-16T09:00' } });
  fireEvent.click(button('Schedule'));
  expect(confirm).toHaveBeenCalledWith('2026-06-16T07:00:00.000Z');
});

it('closes with Escape and gives the keyboard back, but not while it is scheduling', async () => {
  const { rerender } = render(<Editor />);
  open();
  expect(screen.getByRole('dialog', { name: 'Schedule Publication' })).toBeTruthy();
  rerender(<Editor isProcessing />);
  escape();
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(button('Cancel').disabled).toBe(true);
  rerender(<Editor />);
  escape();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(document.activeElement).toBe(opener());
});
