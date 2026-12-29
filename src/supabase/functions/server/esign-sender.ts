/**
 * Who sent a document for signature: their name, and the address to write to.
 *
 * A sign-in account always holds an email address and seldom a name: the name of
 * a colleague stands on their staff profile. The emails looked at the account
 * alone. So the practice read "Hello Sender" or "Hello there", the first signer
 * was asked to sign by an email address, and the next one by the firm.
 */
import { createClient } from './supabase-sdk.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';

const log = createModuleLogger('esign-sender');

export interface DocumentSender {
  /** Blank when the account could not be read. */
  email: string;
  /** "Thandi Nkosi", or blank when no name is on file. */
  name: string;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Null when there is no such account. That it could not be read is an error. */
export async function signInAccount(userId: string) {
  const { data, error } = await createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  ).auth.admin.getUserById(userId);
  if (error && error.status !== 404) throw error;
  return data?.user ?? null;
}

/** Never fails: what cannot be read is blank, and the document goes on its way without it. */
export async function documentSender(userId: string | undefined): Promise<DocumentSender> {
  if (!userId) return { email: '', name: '' };
  const orNothing = (what: string) => (error: unknown) => {
    log.warn(`The ${what} of a document's sender could not be read: ${getErrMsg(error)}`);
    return null;
  };
  const [profile, account] = await Promise.all([
    personnelProfiles.get(userId).catch(orNothing('staff profile')),
    signInAccount(userId).catch(orNothing('sign-in account')),
  ]);
  const said = account?.user_metadata ?? {};
  return {
    email: text(account?.email) || text(profile?.email),
    name:
      `${text(profile?.firstName)} ${text(profile?.lastName)}`.trim() ||
      text(said.full_name) ||
      text(said.name),
  };
}
