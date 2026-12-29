/**
 * One made-up page, locked by two other programs in every way the PDF standard
 * has: with qpdf 12, and with pypdf 6 where qpdf no longer writes the kind
 * ("of 2008"). "restricted" opens for everybody and may not be printed.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const PASSWORD = '8506155012089';
export const OWNERS_PASSWORD = 'owner-secret';

export const LOCKED = [
  'rc4-40',
  // Two trailers, and most objects packed inside a locked stream.
  'rc4-128-for-the-web',
  'aes-128-packed',
  'aes-256-of-2008',
  'aes-256-packed',
] as const;

// The length of each stream stands apart, and the locked data of one ends in a carriage return.
export const RESTRICTED = ['rc4-128-restricted', 'aes-128-restricted'] as const;

export function lockedFile(name: (typeof LOCKED | typeof RESTRICTED)[number] | 'not-locked') {
  return new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', `${name}.pdf`)));
}
