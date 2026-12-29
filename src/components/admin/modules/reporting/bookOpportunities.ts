/**
 * Opportunities, narrowed and exported. The server sends every person behind
 * every screen, so one adviser's view is a filter here rather than a request.
 */
import type { BookOpportunity, BookOpportunityPerson } from './types';
import { saToday } from '../../../../shared/compliance/calendar';
import { toCsv } from '../../../../shared/formatting/csv';

export const ALL_ADVISERS = 'all';

/** Advisers who have at least one flagged person, by name, "Unassigned" last. */
export function advisersIn(opportunities: readonly BookOpportunity[]): string[] {
  const names = new Set<string>();
  for (const opportunity of opportunities) {
    for (const client of opportunity.clients) names.add(client.adviser);
  }
  return [...names].sort((a, b) => {
    if (a === 'Unassigned') return 1;
    if (b === 'Unassigned') return -1;
    return a.localeCompare(b);
  });
}

/**
 * The same screens for one adviser's people. People who could not be checked
 * are not attributed to an adviser, so that count only shows for everyone.
 */
export function forAdviser(
  opportunities: readonly BookOpportunity[],
  adviser: string,
): BookOpportunity[] {
  if (adviser === ALL_ADVISERS) return [...opportunities];
  return opportunities.map((opportunity) => {
    const clients = opportunity.clients.filter((client) => client.adviser === adviser);
    return {
      ...opportunity,
      clients,
      people: clients.length,
      size: clients.reduce((sum, client) => sum + client.size, 0),
      notAssessed: 0,
    };
  });
}

/** Distinct people across every screen: one person can be on several lists. */
export function peopleFlagged(opportunities: readonly BookOpportunity[]): number {
  const ids = new Set<string>();
  for (const opportunity of opportunities) {
    for (const client of opportunity.clients) ids.add(client.clientId);
  }
  return ids.size;
}

/** A call list as CSV: one row per person, ready for a spreadsheet. */
export function callListCsv(
  opportunity: Pick<BookOpportunity, 'title' | 'sizeLabel'>,
  clients: readonly BookOpportunityPerson[],
): string {
  const header = ['Client', 'Adviser', 'What the record shows'];
  if (opportunity.sizeLabel) header.push(`${opportunity.sizeLabel} (R)`);
  const rows = clients.map((client) => {
    const row: Array<string | number> = [client.name, client.adviser, client.detail];
    if (opportunity.sizeLabel) row.push(Math.round(client.size));
    return row;
  });
  return toCsv([header, ...rows]);
}

export function callListFileName(title: string, date = new Date()): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `call-list-${slug}-${saToday(date)}.csv`;
}
