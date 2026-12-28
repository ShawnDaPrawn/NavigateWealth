/**
 * Whom a document can be sent to: people with a name and an email address.
 *
 * A draft may hold unfinished recipients. A template's places start empty, and
 * a name or an address can be half typed. Nothing checked that before a
 * document went out, so it could be "sent" to nobody.
 */
interface Recipient {
  name?: unknown;
  email?: unknown;
  role?: unknown;
}

const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export const isEmailAddress = (value: unknown) => ADDRESS.test(text(value));

/** What is still missing before a document can be sent, or null when nothing is. */
export function recipientsToFinish(recipients: readonly Recipient[]): string | null {
  const unfinished = recipients
    .filter(({ name, email }) => !text(name) || !isEmailAddress(email))
    .map(({ name, email, role }) => text(name) || text(email) || text(role) || 'every recipient');
  if (unfinished.length === 0) return null;
  return `Add a name and a valid email address for ${[...new Set(unfinished)].join(', ')}.`;
}
