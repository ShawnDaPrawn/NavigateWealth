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
export function hasEmail(client: Client, address: string): boolean {
  const profile = { ...client.profile };
  return [
    client.signInEmail,
    client.email,
    profileText(profile, 'email'),
    profileText(profile, 'secondaryEmail'),
  ].some((known) => normalizeEmail(known) === address);
}

/** 082 555 0187, +27 82 555 0187 and +27 (0)82 555 0187 are one number: its last nine digits. */
function phoneKey(raw: unknown): string {
  const digits = typeof raw === 'string' ? raw.replace(/\D/g, '') : '';
  return digits.length < 9 ? '' : digits.slice(-9);
}

function hasPhone(client: Client, number: string): boolean {
  const profile = { ...client.profile };
  return ['phoneNumber', 'alternativePhone', 'phone', 'cellphone'].some(
    (field) => phoneKey(profileText(profile, field)) === number,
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

/** The first of their first names and their whole last name: few people type a second name. */
function hasName(client: Client, name: string): boolean {
  const [first] = nameKey(client.firstName).split(' ');
  const last = nameKey(client.lastName);
  return !!first && !!last && name.split(' ')[0] === first && name.endsWith(' ' + last);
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
      ...(phone && hasPhone(client, phone) ? (['phone'] as const) : []),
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
