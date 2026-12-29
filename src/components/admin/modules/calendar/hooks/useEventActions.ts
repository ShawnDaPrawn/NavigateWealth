import { useConfirm } from '../../../layout/page';
import { repeatInWords } from '../components/eventFormHelpers';
import type { CalendarEvent, EventMark, UpdateEventInput } from '../types';

/**
 * Mark an event, or delete it. One that repeats is stored once, so either goes for all of
 * its meetings, whichever day it was opened from: that is asked first.
 */
export function useEventActions(
  update: (input: UpdateEventInput) => Promise<unknown>,
  remove: (id: string) => Promise<unknown>,
) {
  const { confirm, confirmDialog } = useConfirm();

  /** Tells whether it was done. What failed says so itself. */
  const run = (what: string, action: Promise<unknown>) =>
    action.then(
      () => true,
      (error: unknown) => {
        console.error(`Failed to ${what}:`, error);
        return false;
      },
    );
  const series = (event: CalendarEvent, becomes: string) => {
    const repeats = repeatInWords(event.recurrence_rule);
    return repeats && `This event repeats ${repeats.replace('Every', 'every')}. ${becomes}`;
  };
  const END_IT =
    'To end it from a certain day instead, press Edit and choose the day the repeat ends.';

  const markEvent = async (event: CalendarEvent, mark: EventMark) => {
    const all =
      mark === 'cancelled'
        ? series(event, `All of its meetings leave the calendar, the past ones too. ${END_IT}`)
        : series(event, 'All of its meetings are marked as completed, the coming ones too.');
    if (all && mark !== 'scheduled') {
      const ok = await confirm({
        title: mark === 'cancelled' ? 'Cancel all meetings?' : 'Mark all meetings as completed?',
        description: all,
        confirmLabel: mark === 'cancelled' ? 'Cancel all meetings' : 'Mark all as completed',
        cancelLabel: 'Leave as it is',
      });
      if (!ok) return false;
    }
    return run('update event status', update({ id: event.id, status: mark }));
  };

  const deleteEvent = async (event: CalendarEvent) => {
    const all = series(event, 'All of its meetings are deleted, the past ones too.');
    const ok = await confirm({
      title: 'Delete event',
      description: all
        ? `${all} This action cannot be undone. ${END_IT}`
        : 'Delete this event from the calendar? This action cannot be undone.',
      confirmLabel: all ? 'Delete all meetings' : 'Delete',
      destructive: true,
    });
    return ok && run('delete event', remove(event.id));
  };

  return { markEvent, deleteEvent, confirmDialog };
}
