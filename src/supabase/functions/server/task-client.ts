/**
 * Which client a member of staff may see on a task. The task page and board
 * (`task-client-routes.ts`) and an agent working a card that person gave it
 * (`vault-task-client.ts`) ask here, so both follow one rule.
 */
import { isOnTheBook } from './book-insights-core.ts';
import { canAccessClientAs, type ClientAccessCaller } from './client-access.ts';
import { ClientsService } from './client-management-service.ts';
import type { Client } from './client-management-types.ts';
import { normalizeEmail, splitEmail } from './client-email-identity.ts';
import { isRejectedClientStatus } from './client-management-visibility.ts';
import { ADMIN_EMAIL } from './constants.ts';
import { NotFoundError } from './error.middleware.ts';
import { PermissionsService } from './personnel-permissions-service.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';
import { profileText } from './vasco-client-record.ts';

const directory = new ClientsService();
const FIRM_DOMAIN = splitEmail(ADMIN_EMAIL)?.domain;

/** The Clients permission, which a super admin always has. */
export async function mayViewClients({ id, role }: ClientAccessCaller): Promise<boolean> {
  if (role === 'super-admin' || role === 'super_admin') return true;
  return !!id && (await PermissionsService.hasCapability(id, 'clients', 'view'));
}

/** Who a client is, in the few words a task shows. Null when nothing safe names them. */
export function label(
  { id, firstName, lastName }: Pick<Client, 'id' | 'firstName' | 'lastName'>,
  number: unknown,
) {
  const name = [firstName, lastName].filter(Boolean).join(' ').trim();
  if (!name || name.includes('@')) return null;
  const reference =
    typeof number === 'string' && /^NAV-[A-Z]{2}-\d{4,}$/.test(number) ? number : undefined;
  return { id, name, reference };
}

/**
 * Everyone on the client list, whether or not their application is approved
 * (the owner's choice, 2026-12-24), except those who are closed, suspended,
 * deleted or declined.
 */
function eligible(client: Client) {
  const { role, profile, accountStatus, applicationStatus } = client;
  return (
    !!profile &&
    role === 'client' &&
    isOnTheBook(client) &&
    !isRejectedClientStatus(accountStatus, applicationStatus, profile.applicationStatus)
  );
}

/** The client's record, when this person may open it and the client is on the book. */
export async function openClient(caller: ClientAccessCaller, id: string): Promise<Client | null> {
  if (!(await canAccessClientAs(caller, id)) || (await personnelProfiles.get(id))) return null;
  try {
    const client = await directory.getClientById(id);
    return client.id === id && eligible(client) ? client : null;
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

/**
 * The client an email address belongs to. A family can share a mailbox: the one
 * who signs in with it comes first, and when that settles nothing, neither do we.
 * The firm's own addresses are colleagues, who write about somebody else.
 */
export async function clientByEmail(address: string): Promise<Client | null> {
  const wanted = normalizeEmail(address);
  if (!wanted || splitEmail(wanted)?.domain === FIRM_DOMAIN) return null;
  const book = (await directory.getAllClients()).filter(eligible);
  const only = (clients: Client[]) => (clients.length === 1 ? clients[0] : null);
  return (
    only(book.filter(({ signInEmail }) => signInEmail === wanted)) ??
    only(
      book.filter(({ email, profile }) =>
        // Staff can change the profile's own email without changing the sign-in.
        [
          email,
          profileText({ ...profile }, 'email'),
          profileText({ ...profile }, 'secondaryEmail'),
        ].some((known) => normalizeEmail(known) === wanted),
      ),
    )
  );
}
