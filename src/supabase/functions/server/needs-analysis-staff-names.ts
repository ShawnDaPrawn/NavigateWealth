/**
 * Who started and who published an analysis or a will, by name.
 *
 * The record keeps the sign-in id of both. The practice's screens printed it: the
 * column "Created by" of every list of analyses held a code of 36 characters.
 * The screens cannot look the name up themselves, because an adviser's staff list
 * holds only the adviser.
 */
import { resolveAdminDisplayNames } from './communication-service-helpers.ts';

interface Signed {
  createdBy?: string;
  /** The author of the tax and estate analyses made until December 2026. */
  adviserId?: string;
  publishedBy?: string;
}

/** Those tax analyses hold the word "Adviser" as `createdBy`, and the estate ones nothing. */
const author = ({ adviserId, createdBy }: Signed): string => adviserId ?? createdBy ?? '';

/** The same records with `createdByName` and `publishedByName` beside the ids. */
export async function withStaffNames<T extends object>(
  records: readonly T[],
): Promise<(T & { createdByName?: string; publishedByName?: string })[]> {
  const signed = records as readonly (T & Signed)[];
  const names = await resolveAdminDisplayNames(
    signed.flatMap((record) => [author(record), record.publishedBy ?? '']),
  );
  return signed.map((record) => ({
    ...record,
    createdByName: names.get(author(record)),
    publishedByName: names.get(record.publishedBy ?? ''),
  }));
}
