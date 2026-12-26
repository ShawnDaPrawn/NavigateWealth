import type { CalendarEvent } from './calendar-types.ts';

interface EventPage<T> {
  data: T[] | null;
  count: number | null;
  error: { message: string; code?: string } | null;
}
interface EventQuery<T> extends PromiseLike<EventPage<T>> {
  range(from: number, to: number): PromiseLike<EventPage<T>>;
}

/** Use with an ordered, exact-count query. A failed page must not send an
 * incomplete agenda or make an attendee appear to have no appointments. */
export async function readEventPages<T extends { id: string } = CalendarEvent>(
  query: EventQuery<T>,
): Promise<EventPage<T>> {
  const first = await query;
  if (first.error) return first;
  if (first.count == null) throw new Error('Missing calendar row count');
  if ((first.data?.length ?? 0) === first.count) return first;
  const data = [...(first.data ?? [])];
  const size = data.length;
  if (!size) throw new Error('Missing calendar page');
  while (data.length < first.count) {
    const next = await query.range(data.length, data.length + size - 1);
    if (next.error) return next;
    if (!next.data?.length || next.count !== first.count)
      throw new Error('Calendar changed during read');
    data.push(...next.data);
  }
  if (data.length !== first.count || new Set(data.map((row) => row.id)).size !== first.count)
    throw new Error('Calendar changed during read');
  return { ...first, data };
}
