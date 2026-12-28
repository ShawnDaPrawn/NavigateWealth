/**
 * The access code of a signer
 * ===========================
 * A question the signing page asks besides the emailed code. Staff type a code
 * and pass it on, or they choose a client, and the form fills in the number on
 * that client's file. Asked for "the access code", a client cannot know that
 * their own ID number is meant, so the page is told which number it is. Never
 * the number itself.
 */

import { constantTimeEqual } from './crypto-utils.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { readClientFile } from './repositories/client-file-repository.ts';

const log = createModuleLogger('esign-access-code');

export type AccessCodeHint = 'id_number' | 'passport_number';

/** People write an ID number in groups, and a code they heard as they like. */
const written = (code: string) => code.replace(/[\s-]/g, '').toUpperCase() || code;

export const sameAccessCode = (typed: string, set: string) =>
  constantTimeEqual(written(typed), written(set));

/** Which of the client's own numbers the code of this signer is, or null. */
export async function accessCodeHint(signer: {
  access_code?: string | null;
  client_id?: string | null;
}): Promise<AccessCodeHint | null> {
  const { access_code: code, client_id: clientId } = signer;
  if (!code || !clientId) return null;
  try {
    const file = await readClientFile(clientId);
    const isCode = (number: unknown) => Boolean(number) && sameAccessCode(String(number), code);
    if (isCode(file?.idNumber)) return 'id_number';
    if (isCode(file?.passportNumber)) return 'passport_number';
  } catch (error) {
    // The page then asks for "the access code", as it does for any other one.
    log.warn('Could not look up what the access code is', { error: getErrMsg(error) });
  }
  return null;
}

/** What the page says of a wrong code. */
export async function notTheAccessCode(signer: Parameters<typeof accessCodeHint>[0]) {
  const hint = await accessCodeHint(signer);
  if (hint === 'id_number')
    return 'This is not the ID number on your client file. Please check it.';
  if (hint === 'passport_number') {
    return 'This is not the passport number on your client file. Please check it.';
  }
  return 'This is not the code the sender set. Please check it.';
}
