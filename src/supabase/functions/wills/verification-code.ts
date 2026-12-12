/**
 * A new verification code for a will that is being issued. What a code is,
 * and how a typed one is read, is in `src/shared/wills/verificationCode.ts`.
 */
import {
  VERIFICATION_CODE,
  VERIFICATION_CODE_ALPHABET,
} from '../../../shared/wills/verificationCode.ts';

export { VERIFICATION_CODE };

export function newVerificationCode(): string {
  // 256 is a multiple of 32, so the low five bits of a random byte pick each
  // character with the same chance.
  const letters = Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (byte) => VERIFICATION_CODE_ALPHABET[byte & 31],
  ).join('');
  return `NW-${letters.slice(0, 4)}-${letters.slice(4, 8)}-${letters.slice(8)}`;
}
