/**
 * The status pills beside a client's name on the client page.
 *
 * The header used to show two pills for every client, account and
 * application, so the usual client read "Active · In application", which
 * looks like a contradiction. It now shows what is worth reading and nothing
 * is lost:
 *
 * - An account that is suspended or closed always says so.
 * - An application not yet approved always says "In application".
 * - Only a client with an active account and an approved application reads
 *   "Active".
 *
 * So "In application" alone means the account is active, and "Suspended" alone
 * means the application was approved.
 */

export type HeaderPillTone = 'green' | 'amber' | 'red' | 'gray';

export interface HeaderPill {
  label: string;
  tone: HeaderPillTone;
}

export function clientHeaderPills(
  account: 'active' | 'suspended' | 'closed',
  approved: boolean,
): HeaderPill[] {
  const pills: HeaderPill[] = [];
  if (account === 'suspended') pills.push({ label: 'Suspended', tone: 'amber' });
  if (account === 'closed') pills.push({ label: 'Closed', tone: 'red' });
  if (!approved) pills.push({ label: 'In application', tone: 'gray' });
  if (pills.length === 0) pills.push({ label: 'Active', tone: 'green' });
  return pills;
}
