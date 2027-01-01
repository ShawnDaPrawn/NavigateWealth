/** What every route of this function reads from a request, and how it refuses one. */
import type { Context } from 'npm:hono';

export const userOf = (c: Context) => (c.get('userId' as never) as string | undefined) ?? '';
export const roleOf = (c: Context) => (c.get('userRole' as never) as string | undefined) ?? '';

export const bodyOf = async (c: Context): Promise<unknown> => {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
};

export const invalid = (c: Context, error: string) =>
  c.json({ error, code: 'VALIDATION_FAILED' }, 400);
