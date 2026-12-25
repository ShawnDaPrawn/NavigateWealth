/**
 * Which client someone is, from what they typed on a form: a name, an email
 * address, a phone number. Anyone can type anyone's details, so a match says
 * whose record this is about, never that the sender is that person.
 *
 * Pure: the caller reads the client list and decides who may see the answer.
 */
import type { Client } from './client-management-types.ts';
import { normalizeEmail, splitEmail } from './client-email-identity.ts';
import { ADMIN_EMAIL } from './constants.ts';
import { profileText } from './vasco-client-record.ts';

const FIRM_DOMAIN = splitEmail(ADMIN_EMAIL)?.domain;
const MAX_POSSIBLE = 5;

export interface Sender {
  name?: string;
  email?: string;
  phone?: string;
}

/** What the sender and the client's record have in common. */
export type Shared = 'email' | 'phone' | 'name';

export interface ClientMatch<T = Client> {
  /** The one client it is, or null when that is not certain. */
  client: T | null;
  shared: Shared[];
  /** Who it may be, for a person to choose from. Empty when `client` is set. */
  possible: { client: T; shared: Shared[] }[];
}

/** An address to look for. The firm's own are colleagues, who write about somebody else. */
export function clientAddressOf(raw: unknown): string {
  const address = normalizeEmail(raw);
  return splitEmail(address)?.domain === FIRM_DOMAIN ? '' : address;
}

/** Staff can change the profile's own email without changing the sign-in. */
function emailsOf(client: Client): string[] {
  const profile = { ...client.profile };
  return [
    client.signInEmail,
    client.email,
    profileText(profile, 'email'),
    profileText(profile, 'secondaryEmail'),
  ].map(normalizeEmail);
}

export const hasEmail = (client: Client, address: string) => emailsOf(client).includes(address);

/** 082 555 0187, +27 82 555 0187 and +27 (0)82 555 0187 are one number: its last nine digits. */
function phoneKey(raw: unknown): string {
  const digits = typeof raw === 'string' ? raw.replace(/\D/g, '') : '';
  return digits.length < 9 ? '' : digits.slice(-9);
}

function phonesOf(client: Client): string[] {
  const profile = { ...client.profile };
  return ['phoneNumber', 'alternativePhone', 'phone', 'cellphone'].map((field) =>
    phoneKey(profileText(profile, field)),
  );
}

const nameKey = (raw: unknown) =>
  typeof raw === 'string'
    ? raw
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}]+/gu, ' ')
        .trim()
    : '';

const firstOf = (name: string) => name.split(' ')[0];

/** The first of their first names and their whole last name: few people type a second name. */
function hasName(client: Client, name: string): boolean {
  const first = firstOf(nameKey(client.firstName));
  const last = nameKey(client.lastName);
  return !!first && !!last && firstOf(name) === first && name.endsWith(' ' + last);
}

/**
 * An address belongs to one client, or the name says which of a family sharing
 * it. A phone number is shared more freely, so it needs the name as well.
 */
export function matchClient(sender: Sender, book: Client[]): ClientMatch {
  const email = clientAddressOf(sender.email);
  const phone = phoneKey(sender.phone);
  const name = nameKey(sender.name);
  const found = book.flatMap((client) => {
    const shared: Shared[] = [
      ...(email && hasEmail(client, email) ? (['email'] as const) : []),
      ...(phone && phonesOf(client).includes(phone) ? (['phone'] as const) : []),
      ...(name && hasName(client, name) ? (['name'] as const) : []),
    ];
    return shared.length ? [{ client, shared }] : [];
  });
  const only = (list: typeof found) => (list.length === 1 ? list[0] : undefined);
  const named = (list: typeof found) => list.filter(({ shared }) => shared.includes('name'));

  const byEmail = found.filter(({ shared }) => shared.includes('email'));
  const byPhone = found.filter(({ shared }) => shared.includes('phone'));
  const sure = byEmail.length
    ? (only(byEmail) ??
      only(named(byEmail)) ??
      // With no name to go by, the mailbox is whoever signs in with it.
      (name ? undefined : only(byEmail.filter(({ client }) => client.signInEmail === email))))
    : only(named(byPhone));
  if (sure) return { ...sure, possible: [] };
  const possible = byEmail.length
    ? byEmail
    : [...byPhone, ...found.filter((f) => !byPhone.includes(f))];
  return { client: null, shared: [], possible: possible.slice(0, MAX_POSSIBLE) };
}

/**
 * `matchClient` for a whole inbox. Each sender is compared only with the clients
 * who share an address, a number or a first name, which are all it could match.
 */
export function clientFinder(book: Client[]): (sender: Sender) => ClientMatch {
  const shelf = new Map<string, Set<Client>>();
  const keys = (emails: string[], phones: string[], first: string) => [
    ...emails.filter(Boolean).map((email) => 'email:' + email),
    ...phones.filter(Boolean).map((phone) => 'phone:' + phone),
    ...(first ? ['name:' + first] : []),
  ];
  for (const client of book) {
    const first = firstOf(nameKey(client.firstName));
    for (const key of keys(emailsOf(client), phonesOf(client), first))
      shelf.set(key, (shelf.get(key) ?? new Set()).add(client));
  }
  return (sender) => {
    const first = firstOf(nameKey(sender.name));
    const own = keys([clientAddressOf(sender.email)], [phoneKey(sender.phone)], first);
    const near = new Set(own.flatMap((key) => [...(shelf.get(key) ?? [])]));
    return matchClient(
      sender,
      // In the list's own order, so a choice of clients reads the same everywhere.
      near.size ? book.filter((client) => near.has(client)) : [],
    );
  };
}
