/** What every route here reads from a request. */
import type { Context } from 'npm:hono';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The signed-in user's id, set by the guard. */
export function signedInUserId(c: Context): string {
  const user = (c as unknown as { get(key: string): unknown }).get('user') as
    { id?: unknown } | undefined;
  return typeof user?.id === 'string' ? user.id : '';
}

/** The JSON body, or null when it is not JSON. */
export async function readBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}
