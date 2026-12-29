import { LOCATION_TYPE_LABELS } from './constants';
import type { CalendarEvent } from './types';

/**
 * A birthday, a policy renewal or a due task: worked out from other records, so
 * it cannot be changed here, and about a day, not an hour.
 */
export function isSystemEvent(event: Pick<CalendarEvent, 'id'> | null | undefined): boolean {
  return !!event && /^(birthday|renewal|task)-/.test(event.id);
}

/** How a meeting is held: "In person", "Phone call". Nothing for what is no meeting. */
export function heldAs(event: CalendarEvent): string {
  if (isSystemEvent(event) || !event.location_type) return '';
  return LOCATION_TYPE_LABELS[event.location_type] ?? event.location_type;
}
