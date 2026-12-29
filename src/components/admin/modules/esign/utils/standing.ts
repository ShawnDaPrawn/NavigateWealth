/**
 * What may still be said of a document and its people once it is finished.
 *
 * A declined, recalled or expired document is over for everybody. The screens
 * went on as if it were not: "Not their turn yet" beside somebody who will
 * never be asked, a day on which it "expires", reminders that go to nobody.
 * And somebody who only gets a copy was counted as a signature still missing.
 */
import { getDaysUntilExpiry, isExpiringSoon, type EsignSigner, type SignerStatus } from '../types';

/** A document in one of these is out for signature. */
export const IN_FLIGHT_STATUSES: ReadonlySet<string> = new Set([
  'sent',
  'viewed',
  'partially_signed',
]);

/** Where somebody stands, for the words beside their name. */
export type SignerStanding = SignerStatus | 'not_signed' | 'copy';

/** Everybody the document waits for, so without those who only get a copy. */
export const whoSigns = <T extends { kind?: EsignSigner['kind'] | null }>(
  recipients: readonly T[],
): T[] => recipients.filter(({ kind }) => kind !== 'cc');

export function signerStanding(
  documentStatus: string,
  { status, kind }: Pick<EsignSigner, 'status' | 'kind'>,
): SignerStanding {
  if (kind === 'cc') return 'copy';
  const answered = status === 'signed' || status === 'declined' || status === 'rejected';
  const open = documentStatus === 'draft' || IN_FLIGHT_STATUSES.has(documentStatus);
  return open || answered ? status : 'not_signed';
}

/** Whether an expiry date means anything: a draft gets its own when it is sent. */
export const expiryMatters = (documentStatus: string) =>
  IN_FLIGHT_STATUSES.has(documentStatus) || documentStatus === 'expired';

/**
 * What the list shows in its Expires column. Only a document out for signature
 * can expire: the column used to show a red "Expired" on completed documents
 * and on drafts (whose upload-time expiry is replaced when they are sent).
 */
export function expiryCell(
  status: string,
  expiresAt: string | null | undefined,
): { label: string; tone: 'muted' | 'warning' | 'danger' } {
  if (!IN_FLIGHT_STATUSES.has(status) || !expiresAt) return { label: '--', tone: 'muted' };
  const days = getDaysUntilExpiry(expiresAt);
  if (days === null) return { label: '--', tone: 'muted' };
  if (days <= 0) return { label: 'Expired', tone: 'danger' };
  return { label: `${days}d`, tone: isExpiringSoon(expiresAt) ? 'warning' : 'muted' };
}
