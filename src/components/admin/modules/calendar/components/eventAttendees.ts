import type { CalendarEvent, CreateEventInput } from '../types';

export interface SelectedClient {
  id: string;
  details: Record<string, unknown>;
}

/** The directory is a picker, never the source of an existing event's guest list. */
export function savedClients(event: CalendarEvent): SelectedClient[] {
  const entries = new Map<string, Record<string, unknown>>();
  if (event.client_id) {
    entries.set(
      event.client_id,
      event.client
        ? { name: event.client.full_name, email: event.client.email, type: 'client' }
        : {},
    );
  }
  if (Array.isArray(event.attendees)) {
    for (const attendee of event.attendees) {
      if (typeof attendee === 'string') {
        if (!entries.has(attendee)) entries.set(attendee, {});
      } else if (typeof attendee?.id === 'string') entries.set(attendee.id, attendee);
    }
  } else {
    for (const [id, details] of Object.entries(event.attendees ?? {}))
      entries.set(id, details ?? {});
  }
  return Array.from(entries, ([id, details]) => ({ id, details }));
}

export function attendeeFields(
  selected: SelectedClient[],
  event?: CalendarEvent | null,
): Pick<CreateEventInput, 'client_id' | 'attendees'> {
  const client_id = selected[0]?.id ?? null;
  // Legacy arrays may contain non-client guests with no ID. Keep those too.
  if (Array.isArray(event?.attendees)) {
    const guests = event.attendees.filter(
      (a): a is Record<string, unknown> =>
        typeof a === 'object' && a !== null && typeof a.id !== 'string',
    );
    return {
      client_id,
      attendees: [...guests, ...selected.map(({ id, details }) => ({ ...details, id }))],
    };
  }
  return {
    client_id,
    attendees: Object.fromEntries(selected.map(({ id, details }) => [id, details])),
  };
}
