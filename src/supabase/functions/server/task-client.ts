/**
 * Which client a member of staff may see on a task. The task page and board
 * (`task-client-routes.ts`) and an agent working a card that person gave it
 * (`vault-task-client.ts`) ask here, so both follow one rule.
 */
import { isOnTheBook } from './book-insights-core.ts';
import { canAccessClientAs, type ClientAccessCaller } from './client-access.ts';
import { ClientsService } from './client-management-service.ts';
import type { Client } from './client-management-types.ts';
import { clientAddressOf, hasEmail } from './client-match.ts';
import { isRejectedClientStatus } from './client-management-visibility.ts';
import { NotFoundError } from './error.middleware.ts';
import { PermissionsService } from './personnel-permissions-service.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';

const directory = new ClientsService();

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
 * deleted or declined. The database checks the same when it saves a link
 * (`set_task_client`), so a change here needs a migration too.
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

/** `openClient` for many at once, from a client list already read. */
export async function openFrom(
  book: Client[],
  ids: Iterable<string>,
  caller: ClientAccessCaller,
): Promise<Map<string, Client>> {
  const wanted = new Set(ids);
  const asked = book.filter(({ id }) => wanted.has(id));
  const open = new Map<string, Client>();
  for (let i = 0; i < asked.length; i += 25) {
    const batch = asked.slice(i, i + 25);
    const staff = await personnelProfiles.getMany(batch.map(({ id }) => id));
    const may = await Promise.all(batch.map(({ id }) => canAccessClientAs(caller, id)));
    batch.forEach((client, n) => may[n] && !staff[n] && open.set(client.id, client));
  }
  return open;
}

/** Everyone a task or a submission may be linked to. */
export async function clientBook(): Promise<Client[]> {
  return (await directory.getAllClients()).filter(eligible);
}

/**
 * The client an email address belongs to. A family can share a mailbox: the one
 * who signs in with it comes first, and when that settles nothing, neither do we.
 */
export async function clientByEmail(raw: string): Promise<Client | null> {
  const address = clientAddressOf(raw);
  if (!address) return null;
  const book = await clientBook();
  const only = (clients: Client[]) => (clients.length === 1 ? clients[0] : null);
  return (
    only(book.filter(({ signInEmail }) => signInEmail === address)) ??
    only(book.filter((client) => hasEmail(client, address)))
  );
}
