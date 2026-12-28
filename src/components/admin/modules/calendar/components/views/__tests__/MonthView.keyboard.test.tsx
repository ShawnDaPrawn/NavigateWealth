import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MonthView } from '../MonthView';
import type { CalendarEvent } from '../../../types';

const event = {
  id: 'e1',
  user_id: 'u1',
  title: 'Annual review',
  description: null,
  event_type: 'meeting',
  start_at: '2026-11-10T09:00:00.000Z',
  end_at: '2026-11-10T10:00:00.000Z',
  location_type: 'in_person',
  location: null,
  video_link: null,
  status: 'scheduled',
  client_id: null,
  created_by: 'u1',
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-11-01T00:00:00.000Z',
  recurrence_rule: null,
} as unknown as CalendarEvent;

describe('MonthView keyboard', () => {
  const show = () => {
    const onDateChange = vi.fn();
    const onViewChange = vi.fn();
    const onViewEvent = vi.fn();
    render(
      <MonthView
        events={[event]}
        currentDate={new Date('2026-11-14T12:00:00.000Z')}
        onDateChange={onDateChange}
        onViewChange={onViewChange}
        onViewEvent={onViewEvent}
      />,
    );
    return { onDateChange, onViewChange, onViewEvent };
  };

  it('opens a day with the button of its number', () => {
    const { onDateChange, onViewChange } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Tuesday 10 November: 1 item' }));
    expect(onViewChange).toHaveBeenCalledExactlyOnceWith('day');
    expect(onDateChange.mock.calls[0][0].getDate()).toBe(10);
  });

  // The whole day was a button once: a screen reader then says the day only,
  // and the events in it cannot be found.
  it('leaves an event its own button, outside of any other', () => {
    const { onViewChange, onViewEvent } = show();
    const button = screen.getByRole('button', { name: /Annual review/ });
    expect(button.parentElement?.closest('button, [role="button"]')).toBeNull();
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
    fireEvent.click(button);
    expect(onViewEvent).toHaveBeenCalledWith(event);
    expect(onViewChange).not.toHaveBeenCalled();
  });
});
