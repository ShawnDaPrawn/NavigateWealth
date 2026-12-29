import type { User } from '@supabase/supabase-js';

/** Supabase lets an emailed link last a day at most. */
const LINK_LIFETIME_MS = 24 * 60 * 60 * 1000;

/**
 * Whether somebody who opened a password link has never had a password: a
 * colleague whose account was made for them, on the link that came with it.
 * `invited` alone does not say so. It marks an account of staff and stays for
 * good, so a colleague who had forgotten a password was welcomed aboard again.
 */
export function setsFirstPassword(user: Pick<User, 'created_at' | 'user_metadata'>): boolean {
  if (!user.user_metadata?.invited) return false;
  return Date.now() - Date.parse(user.created_at) < LINK_LIFETIME_MS;
}
