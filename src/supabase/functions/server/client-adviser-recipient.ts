/**
 * Who hears about something a client did: their adviser, or the practice.
 *
 * A client's adviser is the one assigned to them, if that person is active
 * and has an address. Anyone else, and any client with nobody assigned, is
 * the practice mailbox. Ask Vasco's "ask my adviser" and the will builder's
 * held wills both send here.
 */
import { ADMIN_EMAIL } from './constants.ts';
import { resolveClientAdviserUserId } from './fna-intake-adviser-resolver.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface Recipient {
  /** The adviser's staff id; null when it is the practice. */
  id: string | null;
  name: string;
  email: string;
  /**
   * Whether this person can open the admin-only screens: the To-Do board,
   * AI Management. Admins can; the adviser role cannot.
   */
  isAdmin: boolean;
}

export const PRACTICE: Recipient = { id: null, name: '', email: ADMIN_EMAIL, isAdmin: true };

/** The client's adviser, when one is assigned, active and has an address. */
export async function recipientFor(clientId: string): Promise<Recipient> {
  const adviserId = await resolveClientAdviserUserId(clientId);
  if (!adviserId) return PRACTICE;
  const profile = await personnelProfiles.get(adviserId);
  const email = (profile?.email ?? '').trim().toLowerCase();
  if (!profile || profile.status !== 'active' || !EMAIL_RE.test(email)) return PRACTICE;
  const name = [profile.firstName, profile.lastName]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' ');
  return {
    id: profile.id || adviserId,
    name,
    email,
    isAdmin: profile.role === 'admin' || profile.role === 'super_admin',
  };
}
