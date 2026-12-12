/**
 * The code printed on every page of an issued will, such as
 * `NW-7K3M-Q9TD-X2HP`.
 *
 * Whoever holds the paper can check the code and learn whose will it is,
 * when it was issued and how many pages it has: enough to compare with the
 * document in front of them. It is twelve characters from an alphabet of
 * thirty-two, drawn from the platform's random source, so it cannot be
 * guessed and one will's code says nothing about another's.
 *
 * The alphabet leaves out I, L, O and U. On paper I and L are read as 1 and O
 * as 0, and a code is typed in from paper.
 *
 * The same pattern is a check constraint on `wills.verification_code`.
 */
export const VERIFICATION_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const VERIFICATION_CODE =
  /^NW-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

/** Longer than any way of typing a code, spaces and all. */
const LONGEST_TYPED = 40;

/**
 * The code a person typed, written the way it is printed, or null when what
 * they typed cannot be a code.
 *
 * Typing from paper is forgiven what paper makes likely: capitals or not,
 * spaces and dashes anywhere or nowhere, I or L for 1, O for 0, and the
 * leading NW left off. Nothing else is guessed at: a code with a letter the
 * alphabet does not have, or of the wrong length, is not a code.
 */
export function readVerificationCode(typed: string): string | null {
  if (typed.length > LONGEST_TYPED) return null;
  const letters = typed.toUpperCase().replace(/[^0-9A-Z]/g, '');
  const body = letters.length === 14 && letters.startsWith('NW') ? letters.slice(2) : letters;
  if (body.length !== 12) return null;
  const read = body.replace(/[IL]/g, '1').replace(/O/g, '0');
  const code = `NW-${read.slice(0, 4)}-${read.slice(4, 8)}-${read.slice(8)}`;
  return VERIFICATION_CODE.test(code) ? code : null;
}
