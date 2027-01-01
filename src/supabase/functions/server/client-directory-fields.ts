/**
 * What the client directory (`GET /profile/all-users`) tells a colleague about a client.
 *
 * Every module that lets somebody pick a client asks it, so every admin may. The file
 * behind the name (identity number, income, health, family) goes only to those whose
 * module works with it. The others get what their list shows, and no more.
 */
import { PermissionsService } from './personnel-permissions-service.ts';

/** Their screens read the file: the client's record, a compliance report, a form filled in. */
const READ_THE_FILE = ['clients', 'compliance', 'resources'];

const ACCOUNT = ['id', 'email', 'name', 'created_at', 'application_status', 'account_status'];

const only = (names: string[], from: unknown) =>
  Object.fromEntries(
    Object.entries((from ?? {}) as object).filter(([name]) => names.includes(name)),
  );

/** How to show an entry of the directory to this colleague. */
export async function directoryEntryFor(
  userId: string,
  role: string,
): Promise<(entry: Record<string, unknown>) => Record<string, unknown>> {
  if (role === 'super_admin' || role === 'super-admin') return (entry) => entry;

  const modules = (await PermissionsService.getPermissions(userId))?.modules ?? {};
  const may = (module: string) => modules[module]?.access === true;
  if (READ_THE_FILE.some(may)) return (entry) => entry;

  // Birthdays in the calendar, and the number a signer is checked against.
  const birthday = may('calendar') ? ['dateOfBirth'] : [];
  const number = may('esign') ? ['idNumber', 'passportNumber'] : [];
  return (entry) => ({
    ...only([...ACCOUNT, 'deleted', 'suspended'], entry),
    user_metadata: only(['firstName', 'surname', ...birthday], entry.user_metadata),
    profile: only(['firstName', 'lastName', ...birthday, ...number], entry.profile),
  });
}
