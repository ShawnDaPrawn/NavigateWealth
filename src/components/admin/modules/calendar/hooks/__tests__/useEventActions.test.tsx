import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';
import type { CalendarEvent, EventMark } from '../../types';
import { useEventActions } from '../useEventActions';

const update = vi.fn();
const remove = vi.fn();
const once = { id: 'ev-1', title: 'Annual review', recurrence_rule: null } as CalendarEvent;
const weekly = {
  ...once,
  recurrence_rule: '{"frequency":"weekly","interval":2,"endDate":"2026-08-30"}',
} as CalendarEvent;

let actions: ReturnType<typeof useEventActions>;
function Page() {
  actions = useEventActions(update, remove);
  return actions.confirmDialog;
}
/** Starts what a menu entry does and answers its question, if there is one, with this button. */
async function start(what: Promise<boolean>, answer?: string) {
  if (answer) fireEvent.click(await screen.findByRole('button', { name: answer }));
  let done: boolean | undefined;
  await act(async () => {
    done = await what;
  });
  return done;
}
const mark = (event: CalendarEvent, as: EventMark) => {
  let done!: Promise<boolean>;
  act(() => {
    done = actions.markEvent(event, as);
  });
  return done;
};
const words = () => screen.getByRole('alertdialog').textContent;

beforeEach(() => {
  vi.clearAllMocks();
  update.mockResolvedValue({});
  remove.mockResolvedValue(undefined);
  render(<Page />);
});

describe('an event that is held once', () => {
  it('is marked at once, and says when the server refused', async () => {
    expect(await start(mark(once, 'cancelled'))).toBe(true);
    expect(update).toHaveBeenCalledWith({ id: 'ev-1', status: 'cancelled' });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    update.mockRejectedValueOnce(new Error('offline'));
    expect(await start(mark(once, 'completed'))).toBe(false);
    quiet.mockRestore();
  });

  it('is deleted after a question', async () => {
    let done!: Promise<boolean>;
    act(() => {
      done = actions.deleteEvent(once);
    });
    await waitFor(() => expect(words()).toContain('Delete this event from the calendar?'));
    expect(await start(done, 'Delete')).toBe(true);
    expect(remove).toHaveBeenCalledWith('ev-1');
  });
});

describe('an event that repeats', () => {
  it('asks before all of its meetings are cancelled, and says how to end it instead', async () => {
    const done = mark(weekly, 'cancelled');
    await waitFor(() => screen.getByRole('alertdialog'));
    expect(words()).toContain('This event repeats every 2 weeks until 30 Aug 2026.');
    expect(words()).toContain('All of its meetings leave the calendar, the past ones too.');
    expect(words()).toContain('choose the day the repeat ends');
    expect(await start(done, 'Leave as it is')).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(await start(mark(weekly, 'cancelled'), 'Cancel all meetings')).toBe(true);
    expect(update).toHaveBeenCalledWith({ id: 'ev-1', status: 'cancelled' });
  });

  it('asks before all are marked as completed, and not when they are scheduled again', async () => {
    const done = mark(weekly, 'completed');
    await waitFor(() => screen.getByRole('alertdialog'));
    expect(words()).toContain('the coming ones too');
    expect(await start(done, 'Mark all as completed')).toBe(true);
    expect(await start(mark(weekly, 'scheduled'))).toBe(true);
    expect(update).toHaveBeenLastCalledWith({ id: 'ev-1', status: 'scheduled' });
  });

  it('says that every meeting is deleted', async () => {
    let done!: Promise<boolean>;
    act(() => {
      done = actions.deleteEvent(weekly);
    });
    await waitFor(() => screen.getByRole('alertdialog'));
    expect(words()).toContain('All of its meetings are deleted, the past ones too.');
    expect(await start(done, 'Delete all meetings')).toBe(true);
    expect(remove).toHaveBeenCalledWith('ev-1');
  });
});
