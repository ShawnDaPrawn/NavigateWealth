/**
 * Who is asking, as the sign-in check left it on the request.
 */
import type { Context } from 'npm:hono';

export interface Caller {
  id: string;
  isAdmin: boolean;
}

const ADMIN_ROLES = new Set(['admin', 'super_admin', 'super-admin']);

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function caller(c: Context): Caller | null {
  const read = (key: string) => (c as unknown as { get(key: string): unknown }).get(key);
  const id = read('userId');
  if (typeof id !== 'string' || !id) return null;
  return { id, isAdmin: ADMIN_ROLES.has(String(read('userRole'))) };
}

export const notSignedIn = (c: Context) =>
  c.json({ error: 'Sign in to use the will builder', code: 'AUTH_REQUIRED' }, 401);

export const willNotFound = (c: Context) =>
  c.json({ error: 'No such will', code: 'WILL_NOT_FOUND' }, 404);
