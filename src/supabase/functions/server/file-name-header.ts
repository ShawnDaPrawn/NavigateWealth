/**
 * A file's own name in a header: of a download, or of an email's attachment.
 *
 * A header carries plain letters only. Word types a long dash and a curly
 * apostrophe by itself, and a document with one of those in its name could
 * never be downloaded: the whole answer failed. So `filename` holds the name
 * in plain letters, and `filename*` (RFC 6266 for downloads, RFC 2231 for
 * email) the name itself, for the programs that can read it.
 */

const PLAIN: ReadonlyArray<readonly [RegExp, string]> = [
  [/[\u2010-\u2015\u2212]/g, '-'],
  [/[\u2018-\u201f\u2032\u2033]/g, "'"],
  // An accent comes off its letter; what has no plain form becomes "_".
  [/\p{M}/gu, ''],
  [/\s/g, ' '],
  [/[^\x20-\x7e]/gu, '_'],
];

// Quotes and backslashes would end the value early, a line break the header.
const headerSafe = (fileName: string | null | undefined, fallback: string) =>
  String(fileName ?? '')
    .replace(/[\p{Cc}\p{Cs}"\\/]+/gu, ' ')
    .trim() || fallback;

/** The name in plain letters, for a place that cannot carry the exact one. */
export const plainFileName = (fileName: string | null | undefined, fallback = 'document') =>
  PLAIN.reduce(
    (text, [from, to]) => text.replace(from, to),
    headerSafe(fileName, fallback).normalize('NFKD'),
  );

/** `attachment; filename="…"`, also with the exact name where that is not plain. */
export function attachmentHeader(
  fileName: string | null | undefined,
  fallback = 'document',
): string {
  const name = headerSafe(fileName, fallback);
  const plain = plainFileName(name);
  if (plain === name) return `attachment; filename="${name}"`;
  const exact = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${plain}"; filename*=UTF-8''${exact}`;
}

/** The name the signed copy of a document is saved under. */
export const signedCopyName = (original: string | null | undefined): string =>
  original?.trim() ? original.trim().replace(/(\.pdf)?$/i, '_signed.pdf') : 'signed_document.pdf';
