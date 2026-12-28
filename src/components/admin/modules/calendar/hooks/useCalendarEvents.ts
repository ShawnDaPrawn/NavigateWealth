/**
 * Calendar Events Utility Hook
 * Navigate Wealth Admin Dashboard
 *
 * Provides utility functions for working with calendar events,
 * including grouping by date and filtering.
 */

import { useMemo } from 'react';
import { format } from 'date-fns';
import { meetingsBetween } from '@/shared/calendar/recurrence';
import type { CalendarEvent } from '../types';

/**
 * Hook for organizing and accessing calendar events
 * @param events Array of calendar events
 * @param shown The first day and the end of the last day on screen. An event
 *   that repeats is on each of its days between them.
 * @returns Object with eventsByDate map and helper functions
 */
export function useCalendarEvents(
  events: CalendarEvent[],
  shown?: { start: Date; end: Date; showCancelled?: boolean },
) {
  const from = shown?.start.getTime();
  const to = shown?.end.getTime();
  const showCancelled = shown?.showCancelled ?? false;
  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};

    // Sort all active events by start time
    const sortedEvents = events
      .filter((e) => showCancelled || e.status !== 'cancelled')
      .flatMap((e) =>
        from === undefined || to === undefined
          ? e
          : meetingsBetween(e, new Date(from), new Date(to)),
      )
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

    // Group by 'yyyy-MM-dd'
    sortedEvents.forEach((event) => {
      const dateKey = format(new Date(event.start_at), 'yyyy-MM-dd');
      if (!map[dateKey]) {
        map[dateKey] = [];
      }
      map[dateKey].push(event);
    });

    return map;
  }, [events, from, to, showCancelled]);

  /**
   * Get all events for a specific date
   * @param date Date to get events for
   * @returns Array of events on that date
   */
  const getEventsOnDate = (date: Date) => {
    return eventsByDate[format(date, 'yyyy-MM-dd')] || [];
  };

  return {
    eventsByDate,
    getEventsOnDate,
  };
}
