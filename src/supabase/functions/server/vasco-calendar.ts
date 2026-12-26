import { eventOnDay } from './calendar-digest-occurrence.ts';

type Row = Record<string, unknown>;

/** Match the daily digest, retaining one-off events without an end time.
 * A calendar window starts and ends at midnight in South Africa (no DST). */
export function agendaOccurrences(events: Row[], start: Date, end: Date): Row[] {
  const from = start.getTime();
  const until = end.getTime();
  const occurrences: Row[] = [];
  for (const event of events) {
    const { start_at, end_at, recurrence_rule } = event;
    if (event.status === 'cancelled' || typeof start_at !== 'string') continue;
    const time = Date.parse(start_at);
    if (!Number.isFinite(time) || time >= until) continue;
    if (typeof recurrence_rule !== 'string' || !recurrence_rule || typeof end_at !== 'string') {
      if (time >= from) occurrences.push(event);
      continue;
    }
    const series = { ...event, start_at, end_at, recurrence_rule };
    for (let day = from; day < until; day += 86_400_000) {
      occurrences.push(...eventOnDay(series, new Date(day)));
    }
  }
  return occurrences.sort(
    (a, b) => Date.parse(String(a.start_at)) - Date.parse(String(b.start_at)),
  );
}
