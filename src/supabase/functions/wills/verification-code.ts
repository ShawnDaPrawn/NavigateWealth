/**
 * The code printed on every page of an issued will, such as
 * `NW-7K3M-Q9TD-X2HP`.
 *
 * Whoever holds the paper can check the code and learn that this will was
 * issued, when, and how many pages it has. It is twelve characters from an
 * alphabet of thirty-two, drawn from the platform's random source, so it
 * cannot be guessed and one will's code says nothing about another's.
 *
 * The alphabet leaves out I, L, O and U. On paper I and L are read as 1 and O
 * as 0, and a code is typed in from paper.
 *
 * The same pattern is a check constraint on `wills.verification_code`.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const VERIFICATION_CODE =
  /^NW-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

export function newVerificationCode(): string {
  // 256 is a multiple of 32, so the low five bits of a random byte pick each
  // character with the same chance.
  const letters = Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (byte) => ALPHABET[byte & 31],
  ).join('');
  return `NW-${letters.slice(0, 4)}-${letters.slice(4, 8)}-${letters.slice(8)}`;
}
